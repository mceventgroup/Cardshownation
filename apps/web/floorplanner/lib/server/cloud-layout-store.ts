import type { ShowDates } from '../../domain/inventory'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { publicMap, type PublicMapData } from '../../domain/public-map'
import { readStringArray } from '@/lib/db-json'
import { Prisma } from '@csn/db'
import { db } from '@/lib/db'
import type { DocumentSlice } from '@floorplanner/lib/persistence'
import { validateDocumentSlice } from '@floorplanner/lib/document-schema'
import { assertDocumentLimits } from '@floorplanner/lib/document-limits'

interface CloudLayoutOwner {
  userId: string
  role: 'ADMIN' | 'MODERATOR' | 'ORGANIZER' | 'FAN'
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
  constructor(message: string, public currentLayout: CloudLayoutRow | null) {
    super(message)
    this.name = 'CloudLayoutConflictError'
  }
}

export class CloudLayoutQuotaError extends Error {
  constructor(public limit: number) {
    super(`You have reached the cloud project limit (${limit}). Delete an old project before saving a new one.`)
    this.name = 'CloudLayoutQuotaError'
  }
}

const layoutSummarySelect = {
  id: true,
  name: true,
  savedAt: true,
  revision: true,
  tableCount: true,
  vendorCount: true,
} satisfies Prisma.PersonalFloorplanSelect

function summarize(layout: Prisma.PersonalFloorplanGetPayload<{ select: typeof layoutSummarySelect }>): CloudLayoutRow {
  return {
    id: layout.id,
    name: layout.name,
    saved_at: layout.savedAt.toISOString(),
    revision: layout.revision,
    table_count: layout.tableCount,
    vendor_count: layout.vendorCount,
  }
}

function ownedBy(owner: Principal) {
  return { ownerUserId: owner.userId, ownerRole: owner.role }
}

function managedBy(owner: CloudLayoutOwner): Prisma.PersonalFloorplanWhereInput {
  const ownerFilter = ownedBy(owner)
  if (owner.role === 'ADMIN' || owner.role === 'MODERATOR') {
    return { OR: [ownerFilter, { ownerUserId: null, ownerRole: null }] }
  }
  return ownerFilter
}

function visibleTo(owner: CloudLayoutOwner): Prisma.PersonalFloorplanWhereInput {
  return { OR: [managedBy(owner), { collaborators: { array_contains: owner.userId } }] }
}

export function isCloudSaveConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL)
}

export async function listCloudLayouts(owner: CloudLayoutOwner): Promise<CloudLayoutRow[]> {
  const rows = await db.personalFloorplan.findMany({
    select: layoutSummarySelect,
    where: visibleTo(owner),
    orderBy: [{ savedAt: 'desc' }, { name: 'asc' }],
  })
  return rows.map(summarize)
}

export async function getCloudLayout(id: string, owner: CloudLayoutOwner): Promise<CloudLayoutRow | null> {
  // Read permissions, revision and raw JSON in the same snapshot. A JSON round trip
  // through the Prisma engine can change the last significant digit of coordinates.
  const result = await db.$transaction(async tx => {
    const row = await tx.personalFloorplan.findFirst({
      select: layoutSummarySelect, where: { id, ...visibleTo(owner) },
    })
    if (!row) return null
    const [doc] = await tx.$queryRaw<Array<{ jsonText: string }>>`
      SELECT CAST(data AS CHAR CHARACTER SET utf8mb4) AS jsonText
      FROM floorplanner_cloud_layouts WHERE id = ${row.id}
    `
    return { row, jsonText: doc.jsonText }
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
  if (!result) return null
  const { row, jsonText } = result
  const data = validateDocumentSlice(JSON.parse(jsonText))
  assertDocumentLimits(data)
  return { ...summarize(row), data }
}

export async function upsertCloudLayout(input: {
  id: string
  name: string
  data: DocumentSlice
  expectedRevision: number | null
  owner: CloudLayoutOwner
}): Promise<CloudLayoutRow> {
  const { id, expectedRevision, owner } = input
  const writeData = {
    name: input.name,
    tableCount: Object.keys(input.data.tables).length,
    vendorCount: Object.keys(input.data.vendors).length,
    savedAt: new Date(),
  }

  // Only call after the owner/quota check or an authorized revision update.
  // The surrounding transaction prevents a partial document from becoming visible.
  const writeDocument = (tx: Prisma.TransactionClient) => tx.$executeRaw`
    UPDATE floorplanner_cloud_layouts SET data = ${JSON.stringify(input.data)} WHERE id = ${id}
  `

  if (expectedRevision === null) {
    try {
      return await db.$transaction(async (tx) => {
        // Lock the owner row so concurrent inserts share the same quota check.
        const owners = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM User WHERE id = ${owner.userId} FOR UPDATE`
        if (!owners.length) throw new Error('The cloud layout owner no longer exists.')
        const count = await tx.personalFloorplan.count({ where: ownedBy(owner) })
        if (count >= owner.maxCloudProjects) throw new CloudLayoutQuotaError(owner.maxCloudProjects)

        const created = await tx.personalFloorplan.create({
          data: { id, ...ownedBy(owner), ...writeData, data: {} },
          select: layoutSummarySelect,
        })
        await writeDocument(tx)
        return summarize(created)
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted })
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error
      throw new CloudLayoutConflictError(
        'This cloud layout already exists. Reload it before saving again.',
        await getCloudLayout(id, owner),
      )
    }
  }

  const saved = await db.$transaction(async (tx) => {
    // Saving as a collaborator must never transfer ownership.
    const updated = await tx.personalFloorplan.updateMany({
      where: { id, ...visibleTo(owner), revision: expectedRevision },
      data: { ...writeData, revision: { increment: 1 } },
    })
    if (!updated.count) return null
    await writeDocument(tx)
    if (owner.role === 'ADMIN' || owner.role === 'MODERATOR') {
      await tx.personalFloorplan.updateMany({
        where: { id, ownerUserId: null, ownerRole: null }, data: ownedBy(owner),
      })
    }
    return tx.personalFloorplan.findUniqueOrThrow({ where: { id }, select: layoutSummarySelect })
  })
  if (saved) return summarize(saved)

  const current = await getCloudLayout(id, owner)
  throw new CloudLayoutConflictError(
    current
      ? 'This cloud layout changed since you loaded it. Reload it before saving again.'
      : 'This cloud layout no longer exists on the server. Reload your cloud layouts list.',
    current,
  )
}

export async function deleteCloudLayout(id: string, owner: CloudLayoutOwner): Promise<void> {
  await db.personalFloorplan.deleteMany({ where: { id, ...managedBy(owner) } })
}

export async function deleteCloudLayoutsForUser(userId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await tx.personalFloorplan.deleteMany({ where: { ownerUserId: userId } })
    const layouts = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM floorplanner_cloud_layouts
      WHERE JSON_CONTAINS(collaborators, JSON_QUOTE(${userId})) FOR UPDATE`
    for (const { id } of layouts) {
      const row = await tx.personalFloorplan.findUniqueOrThrow({ where: { id }, select: { collaborators: true } })
      await tx.personalFloorplan.update({
        where: { id }, data: { collaborators: readStringArray(row.collaborators).filter(x => x !== userId) },
      })
    }
  })
}

type Principal = Pick<CloudLayoutOwner, 'userId' | 'role'>

export async function sharing(id: string, owner: Principal) {
  const row = await db.personalFloorplan.findFirst({
    where: { id, ...ownedBy(owner) },
    select: { collaborators: true, publicKey: true, publishedMap: true, publishedRevision: true, revision: true },
  })
  if (!row) return undefined
  return {
    collaborators: readStringArray(row.collaborators),
    public_key: row.publicKey,
    published_map: row.publishedMap as PublicMapData | null,
    published_revision: row.publishedRevision,
    revision: row.revision,
  }
}

export async function setCollaborator(id: string, owner: Principal, staff: string, add: boolean) {
  if (staff === owner.userId) return false
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM floorplanner_cloud_layouts WHERE id = ${id}
      AND owner_user_id = ${owner.userId} AND owner_role = ${owner.role} FOR UPDATE`
    if (!locked.length) return false
    const row = await tx.personalFloorplan.findUniqueOrThrow({ where: { id }, select: { collaborators: true } })
    const ids = readStringArray(row.collaborators)
    if (ids.includes(staff) === add || (add && ids.length >= 25)) return false
    await tx.personalFloorplan.update({
      where: { id }, data: { collaborators: add ? [...ids, staff] : ids.filter(x => x !== staff) },
    })
    return true
  })
}

export async function publishLayout(id: string, owner: CloudLayoutOwner, revision: number, previousKey: string | null, inventory?: ShowDates) {
  const row = await getCloudLayout(id, owner)
  if (!row?.data || row.revision !== revision) return false
  const key = previousKey ?? randomUUID()
  const tokenFor = (v:string) => createHmac('sha256', key).update(v).digest('hex').slice(0, 20)
  const map:PublicMapData = publicMap(row.data, tokenFor)
  const slots:Prisma.MapListingCreateManyInput[] = []
  if (inventory) {
    map.inventory = inventory
    const published = new Set(map.tables.map(t=>t.key))
    for (const v of Object.values(row.data.vendors)) {
      const email = v.email?.trim().toLowerCase()
      const vendorKey = tokenFor(v.id)
      if (!published.has(vendorKey) || !email || email.length>320 || !/^[^@\s]+@[^@\s]+$/.test(email)) continue
      // Reuse feedback across table moves, but never transfer it to another show or email.
      const slot = createHash('sha256').update(JSON.stringify([id,key,inventory.start,vendorKey,email])).digest('hex')
      slots.push({id:slot,layoutId:id,vendorKey,email})
    }
  }
  if (!map.tables.length) return false
  return db.$transaction(async tx => {
    const result = await tx.personalFloorplan.updateMany({
      where: { id, ...ownedBy(owner), revision, publicKey: previousKey },
      data: { publicKey: key, publishedRevision: revision },
    })
    if (result.count !== 1) return false
    await tx.mapListing.updateMany({where:{layoutId:id,active:true},data:{active:false}})
    if (slots.length) {
      await tx.mapListing.createMany({data:slots,skipDuplicates:true})
      await tx.mapListing.updateMany({where:{layoutId:id,id:{in:slots.map(s=>s.id)}},data:{active:true}})
    }
    await tx.$executeRaw`
      UPDATE floorplanner_cloud_layouts SET published_map = ${JSON.stringify(map)} WHERE id = ${id}
    `
    return true
  })
}

export async function unpublishLayout(id: string, owner: Principal) {
  await db.personalFloorplan.updateMany({
    where: { id, ...ownedBy(owner) },
    data: { publicKey: null, publishedMap: Prisma.DbNull, publishedRevision: null },
  })
}

export async function publishedMap(key: string) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key) || !isCloudSaveConfigured()) return null
  const [row] = await db.$queryRaw<Array<{ jsonText: string | null }>>`
    SELECT CAST(published_map AS CHAR CHARACTER SET utf8mb4) AS jsonText
    FROM floorplanner_cloud_layouts WHERE public_key = ${key}
  `
  return row?.jsonText ? JSON.parse(row.jsonText) as PublicMapData : null
}
