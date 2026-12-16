import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { getNearbyShows, getUpcomingShows } from '../apps/web/lib/shows'
import { db } from '../apps/web/lib/db'
import { getShowFloorplan, saveShowFloorplan, ShowFloorplanRevisionConflictError } from '../apps/web/lib/floorplans'
import * as store from '../apps/web/floorplanner/lib/server/cloud-layout-store'
import { DEFAULT_SETTINGS } from '../apps/web/floorplanner/lib/defaults'
import { validateDocumentSlice } from '../apps/web/floorplanner/lib/document-schema'

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? '')
  assert.equal(url.protocol, 'mysql:')
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.pathname, '/csn_rehearsal')
  const id = randomUUID()
  const owner = { userId: randomUUID(), role: 'ORGANIZER' as const, maxCloudProjects: 1 }
  const staff = { ...owner, userId: randomUUID() }
  const data = validateDocumentSlice({
    settings: { ...DEFAULT_SETTINGS, eventName: 'Test Expo' },
    tables: { t: { id: 't', x: 0, y: 0, width: 80, height: 30, premium: true, roomId: 'one',
      tableNumber: 1, displayId: '1', label: '1', labelOverridden: false, rotation: 0,
      shape: 'rectangle', rowId: null, sectionId: null, order: 0 } },
    rows: {}, sections: {}, vendors: {}, vendorAssignments: {}, room: null, doors: {}, backgroundImages: {},
  })
  const input = { id, name: 'Test Expo', data, expectedRevision: null, owner }
  try {
    const date = new Date(Date.now() + 7 * 86400000)
    await db.venue.create({ data: {
      id, name: 'Rehearsal '+id, city: 'Wichita', state: 'KS', address1: 'Test', latitude: 37.69, longitude: -97.34,
    } })
    await db.show.create({ data: {
      id, venueId: id, title: 'Expo '+id, slug: id, status: 'APPROVED', state: 'KS', city: 'Wichita',
      isFree: true, categories: ['Sports', 'Pokémon'], startDate: date, endDate: date,
    } })
    const results = await getUpcomingShows({ state: 'KS', q: id, category: 'Pokémon', isFree: true })
    assert.equal(results.total, 1)
    assert.deepEqual(results.shows[0].categories, ['Sports', 'Pokémon'])
    assert.equal((await getUpcomingShows({ q: id, category: 'Other' })).total, 0)
    const nearby = await getNearbyShows({ lat: 37.69, lng: -97.34, radiusMiles: 1 })
    assert.ok(nearby.some(row => row.id === id && row.distanceMiles === 0))
    console.log('PASS: nearby, public directory, category, text, admission and state filters')
    await db.user.create({ data: { id: owner.userId, email: owner.userId+'@example.invalid', role: owner.role } })
    const showInput = { showId: id, venueId: id, name: 'Main hall', data, actorUserId: owner.userId }
    const layout = await saveShowFloorplan(showInput)
    assert.equal((await getShowFloorplan(id, layout.id))?.tableCount, 1)
    await assert.rejects(saveShowFloorplan(showInput), ShowFloorplanRevisionConflictError)
    const revision = await saveShowFloorplan({ ...showInput, id: layout.id, expectedRevision: layout.revision })
    assert.equal(revision.revision, layout.revision + 1)
    console.log('PASS: show layout creation, reload, duplicate protection and revision check')
    const saved = await store.upsertCloudLayout(input)
    assert.equal(saved.revision, 1)
    await assert.rejects(store.upsertCloudLayout({ ...input, id: randomUUID() }), store.CloudLayoutQuotaError)
    assert.equal(await store.getCloudLayout(id, staff), null)
    assert.equal(await store.setCollaborator(id, staff, staff.userId, true), false)
    const grants = await Promise.all([1, 2].map(() => store.setCollaborator(id, owner, staff.userId, true)))
    assert.equal(grants.filter(Boolean).length, 1)
    assert.equal((await store.listCloudLayouts(staff)).length, 1)
    assert.equal(await store.sharing(id, staff), undefined)
    assert.equal(await store.publishLayout(id, staff, 1, null), false)
    const edit = await store.upsertCloudLayout({ ...input, expectedRevision: 1, owner: staff })
    assert.equal(edit.revision, 2)
    await assert.rejects(store.upsertCloudLayout({ ...input, expectedRevision: 1 }), store.CloudLayoutConflictError)
    await store.deleteCloudLayout(id, staff)
    assert.equal(await store.publishLayout(id, owner, 1, null), false)
    assert.equal(await store.publishLayout(id, owner, 2, null), true)
    const key = (await store.sharing(id, owner))?.public_key
    assert.ok(key)
    const map = await store.publishedMap(key)
    assert.deepEqual(Object.keys(map!).sort(), ['tables', 'title'])
    assert.equal(map?.tables.length, 1)
    await store.unpublishLayout(id, staff)
    assert.ok(await store.publishedMap(key))
    await store.unpublishLayout(id, owner)
    assert.equal(await store.publishedMap(key), null)
    assert.equal(await store.setCollaborator(id, owner, staff.userId, false), true)
    assert.equal(await store.getCloudLayout(id, staff), null)
    await assert.rejects(store.upsertCloudLayout({ ...input, expectedRevision: 2, owner: staff }), store.CloudLayoutConflictError)
    await store.setCollaborator(id, owner, staff.userId, true)
    await store.deleteCloudLayoutsForUser(staff.userId)
    assert.deepEqual((await store.sharing(id, owner))?.collaborators, [])
    console.log('PASS: quota, owner and staff access, concurrent grants, edits, conflicts, maps, revocation, account removal')
  } finally {
    await db.personalFloorplan.deleteMany({ where: { ownerUserId: owner.userId } })
    await db.showFloorplan.deleteMany({ where: { showId: id } })
    await db.show.deleteMany({ where: { id } })
    await db.venue.deleteMany({ where: { id } })
    await db.user.deleteMany({ where: { id: owner.userId } })
  }
}

main().catch(err => { console.error(err); process.exitCode = 1 }).finally(() => db.$disconnect())
