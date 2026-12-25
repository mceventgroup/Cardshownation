import { neon } from '@neondatabase/serverless'
import { db } from '@/lib/db'
import type { DocumentSlice } from '@floorplanner/lib/persistence'
import { validateDocumentSlice } from '@floorplanner/lib/document-schema'
import { assertDocumentLimits } from '@floorplanner/lib/document-limits'

export type CloudLayoutOwnerRole = 'ADMIN' | 'MODERATOR' | 'ORGANIZER' | 'FAN'

export interface CloudLayoutOwner {
  userId: string
  role: CloudLayoutOwnerRole
  maxCloudProjects: number
}

export interface CloudLayoutRow {
  id: string
  name: string
  saved_at: string
  revision: number
  table_count: number
  vendor_count: number
  data?: DocumentSlice
}

export class CloudLayoutConflictError extends Error {
  currentLayout: CloudLayoutRow | null

  constructor(message: string, currentLayout: CloudLayoutRow | null) {
    super(message)
    this.name = 'CloudLayoutConflictError'
    this.currentLayout = currentLayout
  }
}

export class CloudLayoutQuotaError extends Error {
  limit: number

  constructor(limit: number) {
    super(`You have reached the cloud project limit (${limit}). Delete an old project before saving a new one.`)
    this.name = 'CloudLayoutQuotaError'
    this.limit = limit
  }
}

function getDatabaseUrl(): string {
  const value = process.env.DATABASE_URL
  if (!value) {
    throw new Error('DATABASE_URL is not configured.')
  }
  return value
}

type SqlQuery = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<any[]>
type SqlClient = SqlQuery & { transaction: (callback: (sql: SqlQuery) => Promise<any[]>[]) => Promise<any[][]> }

function getSql(): SqlClient {
  if (process.env.DATABASE_TRANSPORT === 'postgres') {
    const query = (strings: TemplateStringsArray, ...values: unknown[]) => db.$queryRaw<any[]>(strings, ...values)
    return Object.assign(query, {
      transaction: (callback: (sql: SqlQuery) => Promise<any[]>[]) => db.$transaction(async tx =>
        Promise.all(callback((strings, ...values) => tx.$queryRaw<any[]>(strings, ...values)))),
    })
  }
  return neon(getDatabaseUrl()) as unknown as SqlClient
}

export function isCloudSaveConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL)
}

export async function ensureCloudLayoutsTable(): Promise<void> {
  const sql = getSql()
  await sql`
    create table if not exists floorplanner_cloud_layouts (
      id text primary key,
      name text not null,
      data jsonb not null,
      revision integer not null default 1,
      table_count integer not null default 0,
      vendor_count integer not null default 0,
      owner_user_id text,
      owner_role text,
      created_at timestamptz not null default now(),
      saved_at timestamptz not null default now()
    )
  `
  await sql`
    alter table floorplanner_cloud_layouts
    add column if not exists revision integer not null default 1
  `
  await sql`
    alter table floorplanner_cloud_layouts
    add column if not exists owner_user_id text
  `
  await sql`
    alter table floorplanner_cloud_layouts
    add column if not exists owner_role text
  `
  await sql`
    create index if not exists floorplanner_cloud_layouts_owner_idx
    on floorplanner_cloud_layouts (owner_user_id, owner_role, saved_at desc)
  `
}

async function countOwnedCloudLayouts(owner: CloudLayoutOwner): Promise<number> {
  const sql = getSql()
  const rows = await sql`
    select count(*)::int as count
    from floorplanner_cloud_layouts
    where owner_user_id = ${owner.userId}
      and owner_role = ${owner.role}
  `
  return Number((rows as Array<{ count: number }>)[0]?.count ?? 0)
}

export async function listCloudLayouts(owner: CloudLayoutOwner): Promise<CloudLayoutRow[]> {
  const sql = getSql()
  const canAccessLegacyLayouts = owner.role === 'ADMIN' || owner.role === 'MODERATOR'
  const rows = await sql`
    select id, name, saved_at, revision, table_count, vendor_count
    from floorplanner_cloud_layouts
    where (owner_user_id = ${owner.userId} and owner_role = ${owner.role})
       or (${canAccessLegacyLayouts} and owner_user_id is null and owner_role is null)
    order by saved_at desc, name asc
  `
  return rows as CloudLayoutRow[]
}

export async function getCloudLayout(id: string, owner: CloudLayoutOwner): Promise<CloudLayoutRow | null> {
  const sql = getSql()
  const canAccessLegacyLayouts = owner.role === 'ADMIN' || owner.role === 'MODERATOR'
  const rows = await sql`
    select id, name, saved_at, revision, table_count, vendor_count, data
    from floorplanner_cloud_layouts
    where id = ${id}
      and (
        (owner_user_id = ${owner.userId} and owner_role = ${owner.role})
        or (${canAccessLegacyLayouts} and owner_user_id is null and owner_role is null)
      )
    limit 1
  `
  const row = (rows as CloudLayoutRow[])[0] ?? null
  if (!row?.data) return row

  row.data = validateDocumentSlice(row.data)
  assertDocumentLimits(row.data)
  return row
}

export async function upsertCloudLayout(input: {
  id: string
  name: string
  data: DocumentSlice
  expectedRevision: number | null
  owner: CloudLayoutOwner
}): Promise<CloudLayoutRow> {
  const sql = getSql()
  const tableCount = Object.keys(input.data.tables).length
  const vendorCount = Object.keys(input.data.vendors).length

  if (input.expectedRevision === null) {
    const maxLayouts = input.owner.maxCloudProjects
    const lockKey = `floorplanner-owner:${input.owner.userId}:${input.owner.role}`
    const [, inserted] = await sql.transaction(tx => [
      tx`select pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`,
      tx`
        insert into floorplanner_cloud_layouts (
          id,
          name,
          data,
          revision,
          table_count,
          vendor_count,
          owner_user_id,
          owner_role,
          saved_at
        )
        select
          ${input.id},
          ${input.name},
          ${JSON.stringify(input.data)},
          1,
          ${tableCount},
          ${vendorCount},
          ${input.owner.userId},
          ${input.owner.role},
          now()
        where (
          select count(*)
          from floorplanner_cloud_layouts
          where owner_user_id = ${input.owner.userId}
            and owner_role = ${input.owner.role}
        ) < ${maxLayouts}
        on conflict (id) do nothing
        returning id, name, saved_at, revision, table_count, vendor_count
      `,
    ])

    const row = (inserted as CloudLayoutRow[])[0]
    if (row) return row

    if (await countOwnedCloudLayouts(input.owner) >= maxLayouts) {
      throw new CloudLayoutQuotaError(maxLayouts)
    }

    const current = await getCloudLayout(input.id, input.owner)
    throw new CloudLayoutConflictError(
      'This cloud layout already exists. Reload it before saving again.',
      current,
    )
  }

  const canAccessLegacyLayouts =
    input.owner.role === 'ADMIN' || input.owner.role === 'MODERATOR'
  const rows = await sql`
    update floorplanner_cloud_layouts
    set name = ${input.name},
        data = ${JSON.stringify(input.data)},
        revision = revision + 1,
        table_count = ${tableCount},
        vendor_count = ${vendorCount},
        owner_user_id = ${input.owner.userId},
        owner_role = ${input.owner.role},
        saved_at = now()
    where id = ${input.id}
      and revision = ${input.expectedRevision}
      and (
        (owner_user_id = ${input.owner.userId} and owner_role = ${input.owner.role})
        or (${canAccessLegacyLayouts} and owner_user_id is null and owner_role is null)
      )
    returning id, name, saved_at, revision, table_count, vendor_count
  `

  const row = (rows as CloudLayoutRow[])[0]
  if (row) return row

  const current = await getCloudLayout(input.id, input.owner)
  if (current) {
    throw new CloudLayoutConflictError(
      'This cloud layout changed since you loaded it. Reload it before saving again.',
      current,
    )
  }

  throw new CloudLayoutConflictError(
    'This cloud layout no longer exists on the server. Reload your cloud layouts list.',
    null,
  )
}

export async function deleteCloudLayout(id: string, owner: CloudLayoutOwner): Promise<void> {
  const sql = getSql()
  const canAccessLegacyLayouts = owner.role === 'ADMIN' || owner.role === 'MODERATOR'
  await sql`
    delete from floorplanner_cloud_layouts
    where id = ${id}
      and (
        (owner_user_id = ${owner.userId} and owner_role = ${owner.role})
        or (${canAccessLegacyLayouts} and owner_user_id is null and owner_role is null)
      )
  `
}

export async function deleteCloudLayoutsForUser(userId: string): Promise<void> {
  await ensureCloudLayoutsTable()
  const sql = getSql()
  await sql`
    delete from floorplanner_cloud_layouts
    where owner_user_id = ${userId}
  `
}
