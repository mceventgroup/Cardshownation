const { isDeepStrictEqual } = require("node:util");
const { PrismaClient: SourceClient, Prisma: SourcePrisma } = require("../../generated/postgres-client");
const { PrismaClient: TargetClient, Prisma: TargetPrisma } = require("../../generated/prisma-client");

// Copy parents before the rows with foreign keys to them.
const modelOrder = [
  "User", "AuthIdentity", "EmailVerificationToken", "PasswordResetToken", "RateLimitBucket",
  "FloorplannerSubscription", "BillingWebhookEvent", "EmailSuppression", "Organizer",
  "OrganizerApproval", "Venue", "Show", "ShowFloorplan", "SavedShow", "ShowSubmission",
  "ModerationDigestDelivery", "ShowReport", "ShowTag", "ImportLog", "ImportCursor",
  "AutoImportSource", "UserStateSubscription", "UserFavoriteOrganizer", "AuditLog",
  "FacebookRoundupPost", "State", "PersonalFloorplan",
];

const sourceUrl = process.env.SOURCE_POSTGRES_URL;
const targetUrl = process.env.TARGET_MARIADB_URL;
const flags = process.argv.slice(2);
const apply = flags.length === 1 && flags[0] === "--apply";
const transactionOptions = { maxWait: 10_000, timeout: 900_000 };
const dryRunRollback = Symbol("successful dry run");

function delegate(client, model) {
  return client[model[0].toLowerCase() + model.slice(1)];
}

async function copyModels(source, target, counts) {
  const columns = await source.$queryRaw`
    SELECT table_name AS "table", column_name AS "column"
    FROM information_schema.columns
    WHERE table_schema = current_schema()
  `;
  const sourceModels = SourcePrisma.dmmf.datamodel.models;
  // Asset bytes are checked independently against the public image manifest.
  const targetModels = TargetPrisma.dmmf.datamodel.models.filter(m => m.name !== "FlyerAsset");
  const cloudTable = "floorplanner_cloud_layouts";
  const knownTables = new Set(["_prisma_migrations", cloudTable, ...sourceModels.map((model) => model.dbName ?? model.name)]);
  if (columns.some(({ table }) => !knownTables.has(table))) {
    throw new Error("The PostgreSQL schema has tables outside the conversion. Review the source schema before copying.");
  }
  if (modelOrder.length !== targetModels.length || targetModels.some(({ name }) => !modelOrder.includes(name))) {
    throw new Error("The MariaDB schema has changed. Update the copy order.");
  }

  for (const model of sourceModels) {
    const fields = new Set(model.fields.filter((field) => field.kind !== "object").map((field) => field.dbName ?? field.name));
    const tableColumns = columns.filter(({ table }) => table === (model.dbName ?? model.name));
    if (tableColumns.length !== fields.size || tableColumns.some(({ column }) => !fields.has(column))) {
      throw new Error(`The PostgreSQL schema for ${model.name} differs from the source model.`);
    }
  }

  for (const model of modelOrder) {
    if (await delegate(target, model).count()) throw new Error(`MariaDB target table ${model} must be empty.`);
  }

  let readCloudPage;
  const cloudColumns = new Set(columns.filter(({ table }) => table === cloudTable).map(({ column }) => column));
  if (cloudColumns.size) {
    const required = ["id", "name", "data", "table_count", "vendor_count", "created_at", "saved_at"];
    const optional = ["revision", "owner_user_id", "owner_role", "collaborators", "public_key", "published_map", "published_revision"];
    if (required.some((column) => !cloudColumns.has(column)) || [...cloudColumns].some((column) => ![...required, ...optional].includes(column))) {
      throw new Error("The PostgreSQL cloud layout table has an unrecognized shape.");
    }
    readCloudPage = (after, take) => source.$queryRaw`
      SELECT id, name, data::text AS data, table_count AS "tableCount", vendor_count AS "vendorCount",
        to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS "createdExact",
        to_char(saved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') AS "savedExact",
        ${cloudColumns.has("revision") ? SourcePrisma.sql`revision` : SourcePrisma.sql`1`} AS revision,
        ${cloudColumns.has("owner_user_id") ? SourcePrisma.sql`owner_user_id` : SourcePrisma.sql`NULL::text`} AS "ownerUserId",
        ${cloudColumns.has("owner_role") ? SourcePrisma.sql`owner_role` : SourcePrisma.sql`NULL::text`} AS "ownerRole",
        ${cloudColumns.has("collaborators") ? SourcePrisma.sql`to_jsonb(collaborators)` : SourcePrisma.sql`'[]'::jsonb`} AS collaborators,
        ${cloudColumns.has("public_key") ? SourcePrisma.sql`public_key` : SourcePrisma.sql`NULL::text`} AS "publicKey",
        ${cloudColumns.has("published_map") ? SourcePrisma.sql`published_map::text` : SourcePrisma.sql`NULL::jsonb`} AS "publishedMap",
        ${cloudColumns.has("published_revision") ? SourcePrisma.sql`published_revision` : SourcePrisma.sql`NULL::integer`} AS "publishedRevision"
      FROM floorplanner_cloud_layouts
      ${after === undefined ? SourcePrisma.empty : SourcePrisma.sql`WHERE id > ${after}`}
      ORDER BY id
      LIMIT ${take}
    `;
  }

  for (const model of modelOrder) {
    const dest = delegate(target, model);
    const take = ["ShowFloorplan", "PersonalFloorplan"].includes(model) ? 1 : 50;
    let after;
    let total = 0;
    for (;;) {
      const rows = model === "PersonalFloorplan"
        ? await readCloudPage?.(after, take) ?? []
        : await delegate(source, model).findMany({
            where: after === undefined ? undefined : { id: { gt: after } },
            orderBy: { id: "asc" },
            take,
          });
      if (!rows.length) break;

      // JS Dates truncate fractional seconds past milliseconds. Capture UTC strings separately.
      const exactDates = new Map();
      if (model === "PersonalFloorplan") {
        for (const row of rows) {
          const { createdExact, savedExact } = row;
          for (const value of [createdExact, savedExact]) {
            if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/.test(value)) {
              throw new Error("Unexpected floorplan timestamp.");
            }
          }
          // Never pass the layout through an ORM JSON encoder. Coordinates can lose
          // precision when JSON numbers are parsed and reserialized as floats.
          if (typeof row.data !== "string" || (row.publishedMap !== null && typeof row.publishedMap !== "string")) {
            throw new Error("Expected original layout JSON text.");
          }
          exactDates.set(row.id, { createdExact, savedExact, data: row.data, publishedMap: row.publishedMap });
          row.createdAt = new Date(createdExact.replace(" ", "T") + "Z");
          row.savedAt = new Date(savedExact.replace(" ", "T") + "Z");
          delete row.createdExact;
          delete row.savedExact;
        }
      }
      const ids = rows.map(({ id }) => id);
      let jsonNullIds = new Set();
      if (model === "AuditLog" && rows.some((row) => row.details === null)) {
        const result = await source.$queryRaw`
          SELECT id FROM "AuditLog"
          WHERE id IN (${SourcePrisma.join(ids)}) AND details = 'null'::jsonb
        `;
        jsonNullIds = new Set(result.map(({ id }) => id));
      }
      try {
        await dest.createMany({
          data: model === "AuditLog"
            ? rows.map((row) => ({
                ...row,
                details: row.details ?? (jsonNullIds.has(row.id) ? TargetPrisma.JsonNull : TargetPrisma.DbNull),
              }))
            : model === "PersonalFloorplan"
              ? rows.map((row) => ({ ...row, data: {}, publishedMap: TargetPrisma.DbNull }))
              : rows,
        });
      } catch (error) {
        const code = /^P\d{4}$/.test(error?.code ?? "") ? error.code : "unknown code";
        throw new Error(`Could not copy ${model} at offset ${total} (${code}). MariaDB writes will roll back.`);
      }
      for (const [id, stamps] of exactDates) {
        await target.$executeRaw`
          UPDATE floorplanner_cloud_layouts
          SET created_at = ${stamps.createdExact}, saved_at = ${stamps.savedExact},
              data = ${stamps.data}, published_map = ${stamps.publishedMap}
          WHERE id = ${id}
        `;
        const [verified] = await target.$queryRaw`
          SELECT DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s.%f') AS createdExact,
                 DATE_FORMAT(saved_at, '%Y-%m-%d %H:%i:%s.%f') AS savedExact,
                 CAST(data AS CHAR CHARACTER SET utf8mb4) AS data,
                 CAST(published_map AS CHAR CHARACTER SET utf8mb4) AS publishedMap
          FROM floorplanner_cloud_layouts WHERE id = ${id}
        `;
        if (!isDeepStrictEqual(verified, stamps)) throw new Error("Floorplan timestamp or JSON text mismatch.");
      }
      // Read the other columns separately. Compare all original JSON bytes above
      // instead of comparing two lossy JS representations of the same document.
      const select = model === "PersonalFloorplan"
        ? Object.fromEntries(Object.keys(rows[0]).filter(k => !["data", "publishedMap"].includes(k)).map(k => [k, true]))
        : undefined;
      const copied = new Map((await dest.findMany({ where: { id: { in: ids } }, select })).map((row) => [row.id, row]));
      for (const row of rows) {
        const saved = copied.get(row.id);
        const fields = Object.keys(select ?? row);
        const mismatch = fields.find(k => !saved || !isDeepStrictEqual(row[k], saved[k]));
        if (mismatch) throw new Error(`MariaDB values differ from PostgreSQL for ${model} at offset ${total}. Field: ${mismatch}`);
      }
      total += rows.length;
      after = rows.at(-1).id;
    }

    if (await dest.count() !== total) throw new Error(`MariaDB row count differs for ${model}.`);
    const sourceCount = model === "PersonalFloorplan"
      ? (readCloudPage ? Number((await source.$queryRaw`SELECT COUNT(*) AS count FROM floorplanner_cloud_layouts`)[0].count) : 0)
      : await delegate(source, model).count();
    if (sourceCount !== total) throw new Error(`PostgreSQL row count differs for ${model}.`);
    counts[model] = total;
  }
}

async function main() {
  if (!/^postgres(?:ql)?:\/\//.test(sourceUrl ?? "") || !targetUrl?.startsWith("mysql://") || (flags.length && !apply)) {
    throw new Error("Set SOURCE_POSTGRES_URL and TARGET_MARIADB_URL. Add --apply to commit a verified copy.");
  }
  const source = new SourceClient({ datasources: { db: { url: sourceUrl } } });
  const target = new TargetClient({ datasources: { db: { url: targetUrl } } });
  const counts = {};
  try {
    await source.$transaction(async (sourceTx) => {
      await sourceTx.$executeRaw`SET TRANSACTION READ ONLY`;
      await target.$transaction(async (targetTx) => {
        await copyModels(sourceTx, targetTx, counts);
        if (!apply) throw dryRunRollback;
      }, transactionOptions);
    }, { ...transactionOptions, isolationLevel: SourcePrisma.TransactionIsolationLevel.RepeatableRead });
  } catch (error) {
    if (error !== dryRunRollback) throw error;
  } finally {
    await Promise.allSettled([source.$disconnect(), target.$disconnect()]);
  }
  console.log(JSON.stringify({ status: apply ? "verified and committed" : "verified and rolled back", rows: counts }, null, 2));
}

module.exports = { copyModels };

if (require.main === module) main().catch((error) => {
  const expected = error?.constructor === Error;
  console.error(expected ? error.message : "Database copy failed. Check connectivity, schema, and permissions.");
  process.exitCode = 1;
});
