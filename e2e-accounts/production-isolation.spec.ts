import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "../packages/db/generated/prisma-client";
import { createUserSessionToken } from "../apps/web/lib/user-session";
import { createPromoterSessionToken } from "../apps/web/lib/promoter-session";
import { createCloudSessionToken } from "../apps/web/floorplanner/lib/server/cloud-auth";
import { DEFAULT_SETTINGS } from "../apps/web/floorplanner/lib/defaults";
import { consumeRateLimit, resetRateLimit } from "../apps/web/lib/rate-limit";
import { processBillingWebhook } from "../apps/web/lib/billing-webhook";

const url = new URL(process.env.DATABASE_URL!);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.pathname !== "/csn_e2e") {
  throw new Error("Security tests require the guarded isolated database.");
}
const db = new PrismaClient();
test.afterAll(async () => { await db.$disconnect(); });

test("Postgres enforces rate limits and one webhook receipt under concurrent requests", async () => {
  const key = randomUUID();
  await resetRateLimit("audit-concurrency", key);
  const attempts = await Promise.all(Array.from({ length: 20 }, () => consumeRateLimit("audit-concurrency", key, { maxAttempts: 3, windowMs: 60_000, blockMs: 60_000 })));
  expect(attempts.filter((result) => result.allowed)).toHaveLength(3);
  const id = `evt_audit_${randomUUID()}`;
  let applied = 0;
  const results = await Promise.all(Array.from({ length: 8 }, () => processBillingWebhook({ id, type: "audit.test" }, async () => { applied += 1; return null; })));
  expect(applied).toBe(1);
  expect(results.filter((result) => result.duplicate)).toHaveLength(7);
  expect(await db.billingWebhookEvent.count({ where: { id } })).toBe(1);
});

test("members cannot view, overwrite, delete or administer another member's cloud data", async ({ browser }) => {
  const users = await Promise.all(["owner", "other"].map((name) => db.user.create({ data: {
    name, email: `${name}-${randomUUID()}@example.test`, role: "FAN", emailVerifiedAt: new Date(), floorplannerAccessGranted: true,
  } })));
  const contexts = await Promise.all(users.map(async (user) => {
    const context = await browser.newContext({ baseURL: "http://127.0.0.1:3101" });
    await context.addCookies([
      { name: "csn_user", value: await createUserSessionToken(user.id, user.sessionVersion, process.env.USER_SESSION_SECRET!), url: "http://127.0.0.1:3101" },
      { name: "floorplanner_cloud_session", value: createCloudSessionToken(), url: "http://127.0.0.1:3101" },
    ]);
    return context;
  }));
  const data = { tables: {}, rows: {}, sections: {}, vendors: {}, vendorAssignments: {}, doors: {}, backgroundImages: {}, room: null, settings: DEFAULT_SETTINGS };
  try {
    const owner = contexts[0].request;
    const other = contexts[1].request;
    const created = await owner.post("/api/floorplanner/cloud-layouts", { data: { name: "Owner's private layout", data } });
    expect(created.status()).toBe(200);
    const layout = (await created.json()).layout;
    expect((await owner.get(`/api/floorplanner/cloud-layouts/${layout.id}`)).status()).toBe(200);
    expect((await other.get(`/api/floorplanner/cloud-layouts/${layout.id}`)).status()).toBe(404);
    expect((await other.get("/api/floorplanner/cloud-layouts")).status()).toBe(200);
    expect((await (await other.get("/api/floorplanner/cloud-layouts")).json()).layouts).toHaveLength(0);
    const overwrite = await other.post("/api/floorplanner/cloud-layouts", { data: { id: layout.id, expectedRevision: 1, name: "Unauthorized change", data } });
    expect(overwrite.status()).toBe(409);
    expect((await overwrite.json()).currentLayout).toBeNull();
    await other.delete(`/api/floorplanner/cloud-layouts/${layout.id}`);
    expect((await (await owner.get(`/api/floorplanner/cloud-layouts/${layout.id}`)).json()).layout.name).toBe("Owner's private layout");
    const admin = await other.get("/admin/users", { maxRedirects: 0 });
    expect(admin.status()).toBe(307);
  } finally { await Promise.all(contexts.map((context) => context.close())); }
});

test("promoter show floorplans are restricted to their organizer", async ({ browser }) => {
  const organizers = await Promise.all(["owner", "other"].map((name) => db.user.create({ data: {
    name, email: `promoter-${name}-${randomUUID()}@example.test`, role: "ORGANIZER", emailVerifiedAt: new Date(),
    organizer: { create: { name, floorplanEnabled: true, verified: true } },
  }, include: { organizer: true } })));
  const owner = organizers[0];
  const other = organizers[1];
  const show = await db.show.create({ data: { title: "Private floorplan ownership test", slug: `audit-${randomUUID()}`, organizerId: owner.organizer!.id, city: "Wichita", state: "KS", startDate: new Date("2027-06-15"), endDate: new Date("2027-06-15"), status: "APPROVED" } });
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:3101" });
  try {
    await context.addCookies([{ name: "csn_promoter", value: await createPromoterSessionToken(other.id, other.sessionVersion, process.env.PROMOTER_SESSION_SECRET!), url: "http://127.0.0.1:3101" }]);
    expect((await context.request.get(`/api/floorplanner/shows/${show.id}/cloud-layouts`)).status()).toBe(401);
    expect((await context.request.post(`/api/floorplanner/shows/${show.id}/cloud-layouts`, { data: {} })).status()).toBe(401);
    await context.addCookies([{ name: "csn_promoter", value: await createPromoterSessionToken(owner.id, owner.sessionVersion, process.env.PROMOTER_SESSION_SECRET!), url: "http://127.0.0.1:3101" }]);
    expect((await context.request.get(`/api/floorplanner/shows/${show.id}/cloud-layouts`)).status()).toBe(200);
  } finally { await context.close(); }
});
