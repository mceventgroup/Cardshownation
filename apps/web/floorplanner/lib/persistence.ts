import type {
  Measurement,
  TableObject,
  Row,
  Section,
  Vendor,
  VendorAssignment,
  CompositeRoom,
  Door,
  LayoutSettings,
  BackgroundImage,
} from '@floorplanner/domain/types'
import { deskStorage } from './desk-storage'
import { bookingTier } from '../domain/booking-identity'
import { validateDocumentSlice } from './document-schema'
import { compareSavedLayouts } from './saved-layout-date'
import {
  canPersistBackgroundImagesExternally,
  clearAllBackgroundImagesExternally,
  deleteBackgroundImagesExternally,
  loadBackgroundImagesExternally,
  saveBackgroundImagesExternally,
} from './background-image-storage'
import { getFloorplannerStorageNamespace } from './runtime'

const CURRENT_VERSION = 1
const FILE_APP_TAG = 'floorplanner-1'

export interface DocumentSlice {
  tables: Record<string, TableObject>
  rows: Record<string, Row>
  sections: Record<string, Section>
  vendors: Record<string, Vendor>
  vendorAssignments: Record<string, VendorAssignment>
  room: CompositeRoom | null
  doors: Record<string, Door>
  settings: LayoutSettings
  measurements?: Record<string, Measurement>
  backgroundImages: Record<string, BackgroundImage>
}

// Only an existing locally saved, account-scoped draft can refer to an old
// image. Uploaded files, show-only and role-only drafts never get this path.
const legacyAccountDrafts = new WeakSet<DocumentSlice>()
function trackLegacyImages(payload: PersistedPayload) {
  if (!payload.scopedAssets && getFloorplannerStorageNamespace().startsWith('account-')) {
    legacyAccountDrafts.add(payload.data)
  }
}

interface PersistedPayload {
  scopedAssets?: boolean
  version: number
  data: DocumentSlice
  savedAt: string
}

export interface LayoutEntry {
  id: string
  name: string
  savedAt: string
  tableCount: number
  vendorCount: number
}

interface LayoutManifest {
  activeLayoutId: string | null
  layouts: LayoutEntry[]
}

function getStorageKeys() {
  const namespace = getFloorplannerStorageNamespace().trim() || 'default'
  const prefix = `floorplanner:${namespace}`
  return {
    storageKey: `${prefix}:layout`,
    manifestKey: `${prefix}:manifest`,
    layoutPrefix: `${prefix}:layouts:`,
  }
}

function detachBackgroundImagePayloads(slice: DocumentSlice): DocumentSlice {
  if (!canPersistBackgroundImagesExternally()) return slice

  const backgroundImages: Record<string, BackgroundImage> = {}
  for (const image of Object.values(slice.backgroundImages)) {
    backgroundImages[image.id] = { ...image, dataUrl: '' }
  }

  return {
    ...slice,
    backgroundImages,
  }
}

export async function restoreBackgroundImagePayloads(slice: DocumentSlice): Promise<DocumentSlice> {
  if (!canPersistBackgroundImagesExternally()) return slice

  return {
    ...slice,
    backgroundImages: await loadBackgroundImagesExternally(slice.backgroundImages, legacyAccountDrafts.has(slice)),
  }
}

export function extractDocumentSlice(state: {
  tables: Record<string, TableObject>
  rows: Record<string, Row>
  sections: Record<string, Section>
  vendors: Record<string, Vendor>
  vendorAssignments: Record<string, VendorAssignment>
  room: CompositeRoom | null
  doors: Record<string, Door>
  settings: LayoutSettings
  measurements?: Record<string, Measurement>
  backgroundImages: Record<string, BackgroundImage>
}): DocumentSlice {
  return {
    tables: state.tables,
    rows: state.rows,
    sections: state.sections,
    vendors: state.vendors,
    vendorAssignments: state.vendorAssignments,
    room: state.room,
    doors: state.doors,
    settings: state.settings,
    backgroundImages: state.backgroundImages,
    measurements: state.measurements ?? {},
  }
}

export type SaveError = 'quota-exceeded' | 'unknown'

export function saveToLocalStorage(slice: DocumentSlice): SaveError | null {
  try {
    const { storageKey, layoutPrefix } = getStorageKeys()
    if (canPersistBackgroundImagesExternally()) {
      void saveBackgroundImagesExternally(slice.backgroundImages)
    }

    const payload: PersistedPayload = {
      scopedAssets: true,
      version: CURRENT_VERSION,
      data: detachBackgroundImagePayloads(slice),
      savedAt: new Date().toISOString(),
    }
    deskStorage().setItem(storageKey, JSON.stringify(payload))

    const manifest = loadManifest()
    if (manifest.activeLayoutId) {
      deskStorage().setItem(layoutPrefix + manifest.activeLayoutId, JSON.stringify(payload))
      const entry = manifest.layouts.find(l => l.id === manifest.activeLayoutId)
      if (entry) {
        entry.name = slice.settings.eventName.trim() || entry.name
        entry.savedAt = payload.savedAt
        entry.tableCount = Object.keys(slice.tables).length
        entry.vendorCount = Object.keys(slice.vendors).length
        saveManifest(manifest)
      }
    }

    return null
  } catch (e) {
    if (e instanceof DOMException && e.name === 'QuotaExceededError') return 'quota-exceeded'
    return 'unknown'
  }
}

export function loadFromLocalStorage(): DocumentSlice | null {
  try {
    const { storageKey } = getStorageKeys()
    const raw = deskStorage().getItem(storageKey)
    if (!raw) return null

    const payload: PersistedPayload = JSON.parse(raw)
    if (!payload || typeof payload.version !== 'number' || !payload.data) {
      return null
    }

    const migrated = migrate(payload)
    migrated.data = validateDocumentSlice(migrated.data)
    migrateToMultiLayout(migrated.data)
    trackLegacyImages(migrated)
    return migrated.data
  } catch {
    return null
  }
}

export function clearLocalStorage(): void {
  try {
    const { storageKey } = getStorageKeys()
    deskStorage().removeItem(storageKey)
  } catch {
    // Ignore
  }
}

function loadManifest(): LayoutManifest {
  try {
    const { manifestKey } = getStorageKeys()
    const raw = deskStorage().getItem(manifestKey)
    if (raw) return JSON.parse(raw)
  } catch {
    // Ignore malformed manifest
  }
  return { activeLayoutId: null, layouts: [] }
}

function saveManifest(manifest: LayoutManifest): void {
  const { manifestKey } = getStorageKeys()
  deskStorage().setItem(manifestKey, JSON.stringify(manifest))
}

export function listLayouts(): LayoutEntry[] {
  return loadManifest().layouts
}

/** Detach the canvas before loading a cloud/file plan or starting a new show. */
export function detachActiveLayout(): void {
  const manifest = loadManifest()
  manifest.activeLayoutId = null
  saveManifest(manifest)
}

export function getActiveLayoutId(): string | null {
  return loadManifest().activeLayoutId
}

export function getActiveLayoutEntry(): LayoutEntry | null {
  const manifest = loadManifest()
  if (!manifest.activeLayoutId) return null
  return manifest.layouts.find(layout => layout.id === manifest.activeLayoutId) ?? null
}

export function recoverLayoutsFromStorage(): number {
  const { layoutPrefix, storageKey } = getStorageKeys()
  const existingManifest = loadManifest()
  const recoveredLayouts: LayoutEntry[] = []
  const seenIds = new Set<string>()

  for (let i = 0; i < deskStorage().length; i += 1) {
    const key = deskStorage().key(i)
    if (!key || !key.startsWith(layoutPrefix)) continue

    const id = key.slice(layoutPrefix.length)
    if (!id || seenIds.has(id)) continue

    const raw = deskStorage().getItem(key)
    if (!raw) continue

    try {
      const payload = migrate(JSON.parse(raw) as PersistedPayload)
      payload.data = validateDocumentSlice(payload.data)
      if (!payload?.data) continue

      const existingEntry = existingManifest.layouts.find(layout => layout.id === id)
      recoveredLayouts.push({
        id,
        name: existingEntry?.name ?? `Recovered Layout ${recoveredLayouts.length + 1}`,
        savedAt: payload.savedAt,
        tableCount: Object.keys(payload.data.tables ?? {}).length,
        vendorCount: Object.keys(payload.data.vendors ?? {}).length,
      })
      seenIds.add(id)
    } catch {
      // Ignore malformed layout payloads during recovery.
    }
  }

  recoveredLayouts.sort(compareSavedLayouts)

  const activeLayoutId =
    existingManifest.activeLayoutId && seenIds.has(existingManifest.activeLayoutId)
      ? existingManifest.activeLayoutId
      : recoveredLayouts[0]?.id ?? null

  saveManifest({
    activeLayoutId,
    layouts: recoveredLayouts,
  })

  if (activeLayoutId) {
    const raw = deskStorage().getItem(layoutPrefix + activeLayoutId)
    if (raw) {
      try {
        const payload = migrate(JSON.parse(raw) as PersistedPayload)
        payload.data = validateDocumentSlice(payload.data)
        deskStorage().setItem(storageKey, JSON.stringify(payload))
      } catch {
        // Ignore malformed active payload during recovery.
      }
    }
  }

  return recoveredLayouts.length
}

export function saveLayoutAs(name: string, slice: DocumentSlice): string {
  const { layoutPrefix, storageKey } = getStorageKeys()
  const id = 'layout-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  const now = new Date().toISOString()
  if (canPersistBackgroundImagesExternally()) {
    void saveBackgroundImagesExternally(slice.backgroundImages)
  }
  const payload: PersistedPayload = {
    scopedAssets: true,
    version: CURRENT_VERSION,
    data: detachBackgroundImagePayloads(slice),
    savedAt: now,
  }

  deskStorage().setItem(layoutPrefix + id, JSON.stringify(payload))

  const manifest = loadManifest()
  manifest.layouts.push({
    id,
    name,
    savedAt: now,
    tableCount: Object.keys(slice.tables).length,
    vendorCount: Object.keys(slice.vendors).length,
  })
  manifest.activeLayoutId = id
  saveManifest(manifest)

  deskStorage().setItem(storageKey, JSON.stringify(payload))
  return id
}

export function loadLayout(id: string): DocumentSlice | null {
  try {
    const { layoutPrefix, storageKey } = getStorageKeys()
    const raw = deskStorage().getItem(layoutPrefix + id)
    if (!raw) return null

    const payload: PersistedPayload = JSON.parse(raw)
    if (!payload?.data) return null

    const migrated = migrate(payload)
    migrated.data = validateDocumentSlice(migrated.data)
    const manifest = loadManifest()
    manifest.activeLayoutId = id
    saveManifest(manifest)
    deskStorage().setItem(storageKey, JSON.stringify(migrated))
    trackLegacyImages(migrated)
    return migrated.data
  } catch {
    return null
  }
}

export function renameLayout(id: string, newName: string): void {
  const manifest = loadManifest()
  const entry = manifest.layouts.find(l => l.id === id)
  if (entry) {
    entry.name = newName
    saveManifest(manifest)
  }
}

export function clearAllLayouts(): Promise<void> {
  const { layoutPrefix, manifestKey, storageKey } = getStorageKeys()
  // Include recoverable device copies missing from a damaged manifest.
  for (let i = deskStorage().length - 1; i >= 0; i--) {
    const key = deskStorage().key(i)
    if (key?.startsWith(layoutPrefix)) deskStorage().removeItem(key)
  }
  deskStorage().removeItem(manifestKey)
  writeCloudSaveLink(null)
  deskStorage().removeItem(storageKey)
  return clearAllBackgroundImagesExternally()
}

export function duplicateLayout(id: string, newName?: string): string | null {
  const slice = loadLayout(id)
  if (!slice) return null

  const source = loadManifest().layouts.find(layout => layout.id === id)
  const copyName = newName?.trim() || `${source?.name ?? 'Floor Plan'} Copy`
  return saveLayoutAs(copyName, slice)
}

export function deleteLayout(id: string): void {
  const wasActive = getActiveLayoutId() === id
  const { layoutPrefix, storageKey } = getStorageKeys()
  try {
    const raw = deskStorage().getItem(layoutPrefix + id)
    if (raw) {
      const payload: PersistedPayload = JSON.parse(raw)
      const imageIds = Object.keys(payload?.data?.backgroundImages ?? {})
      const stillUsed = new Set<string>()
      for (const other of listLayouts().filter(layout => layout.id !== id)) {
        try {
          const saved = JSON.parse(deskStorage().getItem(layoutPrefix + other.id) || '{}')
          for (const imageId of Object.keys(saved.data?.backgroundImages ?? {})) stillUsed.add(imageId)
        } catch { /* A damaged save must not block deleting another show. */ }
      }
      void deleteBackgroundImagesExternally(imageIds.filter(imageId => !stillUsed.has(imageId)))
    }
  } catch {
    // Ignore malformed layout payload during asset cleanup.
  }

  deskStorage().removeItem(layoutPrefix + id)
  const manifest = loadManifest()
  manifest.layouts = manifest.layouts.filter(l => l.id !== id)
  if (manifest.activeLayoutId === id) {
    manifest.activeLayoutId = manifest.layouts[0]?.id ?? null
  }
  saveManifest(manifest)

  if (!wasActive) return
  if (manifest.activeLayoutId) {
    const nextLayoutRaw = deskStorage().getItem(layoutPrefix + manifest.activeLayoutId)
    if (nextLayoutRaw) {
      try {
        const payload = migrate(JSON.parse(nextLayoutRaw) as PersistedPayload)
        deskStorage().setItem(storageKey, JSON.stringify(payload))
        return
      } catch {
        // Fall through and clear stale active storage.
      }
    }
  }

  deskStorage().removeItem(storageKey)
}

export function migrateToMultiLayout(legacySlice?: DocumentSlice | null): void {
  const manifest = loadManifest()
  if (manifest.layouts.length > 0) return

  const slice = legacySlice
  if (!slice) return

  const hasContent = Object.keys(slice.tables).length > 0 || slice.room !== null
  if (!hasContent) return

  saveLayoutAs('Default Layout', slice)
}

export function saveToFile(slice: DocumentSlice, layoutName: string): void {
  const payload = {
    appVersion: FILE_APP_TAG,
    version: CURRENT_VERSION,
    savedAt: new Date().toISOString(),
    data: slice,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${(layoutName || 'floorplan').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export function parseFilePayload(jsonText: string): DocumentSlice {
  let payload: Record<string, unknown>
  try {
    payload = JSON.parse(jsonText)
  } catch {
    throw new Error('File is not valid JSON.')
  }

  if (!payload || typeof payload.version !== 'number' || !payload.data) {
    throw new Error('File does not look like a Floorplanner layout.')
  }

  const migrated = migrate(payload as unknown as PersistedPayload)
  migrated.data = validateDocumentSlice(migrated.data)
  return migrated.data
}

function migrate(payload: PersistedPayload): PersistedPayload {
  if (payload.version > CURRENT_VERSION) {
    throw new Error(`Unsupported layout version: ${payload.version}`)
  }
  if (!payload.data.backgroundImages) {
    payload.data.backgroundImages = {}
  }
  // Backfill premium flag on existing tables and vendors
  for (const t of Object.values(payload.data.tables)) {
    if ((t as { premium?: boolean }).premium === undefined) {
      (t as { premium: boolean }).premium = false
    }
  }
  for (const v of Object.values(payload.data.vendors)) {
    if ((v as { premium?: boolean }).premium === undefined) {
      (v as { premium: boolean }).premium = bookingTier(v.category ?? '') === 'Premium'
    }
    if ((v as { inventory?: string | null }).inventory === undefined) {
      ;(v as { inventory: string | null }).inventory = null
    }
    const vendorWithCases = v as { cases?: boolean | number }
    if (vendorWithCases.cases === undefined) {
      ;(v as { cases: number }).cases = 0
    } else if (typeof vendorWithCases.cases === 'boolean') {
      ;(v as { cases: number }).cases = vendorWithCases.cases ? 1 : 0
    }
  }
  if ((payload.data.settings as { roomLocked?: boolean }).roomLocked === undefined) {
    (payload.data.settings as { roomLocked: boolean }).roomLocked = false
  }
  if ((payload.data.settings as { vendorColorCoding?: boolean }).vendorColorCoding === undefined) {
    (payload.data.settings as { vendorColorCoding: boolean }).vendorColorCoding = true
  }
  if ((payload.data.settings as { wallThickness?: number }).wallThickness === undefined) {
    (payload.data.settings as { wallThickness: number }).wallThickness = 6
  }
  const settingsWithShowFields = payload.data.settings as {
    eventName?: string
    eventDate?: string
    upcomingShow1Date?: string
    upcomingShow1Location?: string
    upcomingShow2Date?: string
    upcomingShow2Location?: string
    upcomingShow3Date?: string
    upcomingShow3Location?: string
  }
  if (settingsWithShowFields.eventName === undefined) settingsWithShowFields.eventName = 'Kansas Card Show'
  if (settingsWithShowFields.eventDate === undefined) settingsWithShowFields.eventDate = ''
  if (settingsWithShowFields.upcomingShow1Date === undefined) settingsWithShowFields.upcomingShow1Date = ''
  if (settingsWithShowFields.upcomingShow1Location === undefined) settingsWithShowFields.upcomingShow1Location = ''
  if (settingsWithShowFields.upcomingShow2Date === undefined) settingsWithShowFields.upcomingShow2Date = ''
  if (settingsWithShowFields.upcomingShow2Location === undefined) settingsWithShowFields.upcomingShow2Location = ''
  if (settingsWithShowFields.upcomingShow3Date === undefined) settingsWithShowFields.upcomingShow3Date = ''
  if (settingsWithShowFields.upcomingShow3Location === undefined) settingsWithShowFields.upcomingShow3Location = ''
  if (payload.data.room && !Array.isArray((payload.data.room as { circles?: unknown }).circles)) {
    ;(payload.data.room as CompositeRoom).circles = []
  }

  payload.version = CURRENT_VERSION
  return payload
}

export interface CloudSaveLink { id: string; name: string; revision: number | null; hash: string | null }
export function readCloudSaveLink(): CloudSaveLink | null {
  try {
    const raw = deskStorage().getItem(getStorageKeys().storageKey + ':account')
    if (!raw) return null
    const value = JSON.parse(raw)
    return typeof value.id === 'string' && typeof value.name === 'string' ? value : null
  } catch { return null }
}
export function writeCloudSaveLink(link: CloudSaveLink | null): void {
  try {
    const key = getStorageKeys().storageKey + ':account'
    if (link) deskStorage().setItem(key, JSON.stringify(link))
    else deskStorage().removeItem(key)
  } catch { /* Device storage may be disabled; account saving still works. */ }
}
