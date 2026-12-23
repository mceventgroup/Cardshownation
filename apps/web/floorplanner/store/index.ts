import { checkpoint, versions } from '../lib/desk-storage'
import { syncImportedRooms } from '@floorplanner/lib/plan-editing'
import type { Measurement } from '@floorplanner/domain/types'
// ─────────────────────────────────────────────────────────────────────────────
// EDITOR STORE
//
// Single Zustand store with immer middleware.
// Sections and rows will be added as slices in later phases.
//
// State split:
//   canvas   — serializable document state (tables, settings)
//   history  — undo/redo stack (not serialized)
//   ui       — ephemeral view state (selection, tool, zoom, pan)
// ─────────────────────────────────────────────────────────────────────────────

import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { enableMapSet } from 'immer'

enableMapSet()
import type { TableObject, Row, Section, Vendor, VendorAssignment, Door, CompositeRoom, LayoutSettings, Point, SectionId, VendorId, RoomSegmentId, RowId, UserId, BackgroundImage, BackgroundImageId } from '@floorplanner/domain/types'
import type { LayoutCommand, CommandHistory } from '@floorplanner/domain/commands'
import { EMPTY_HISTORY } from '@floorplanner/domain/commands'
import type { ImportSession, FieldMapping, ConflictResolution } from '@floorplanner/domain/document'
import { DEFAULT_SETTINGS, DRAFT_LAYOUT_ID } from '@floorplanner/lib/defaults'
import {
  clearAllLayouts, loadFromLocalStorage, extractDocumentSlice, saveToLocalStorage, clearLocalStorage,
  readCloudSaveLink, writeCloudSaveLink, detachActiveLayout, saveLayoutAs, loadLayout, restoreBackgroundImagePayloads, saveToFile as saveToFileLib, parseFilePayload, getActiveLayoutEntry,
  type DocumentSlice,
} from '@floorplanner/lib/persistence'
import { planDraft } from '../lib/plan-draft'
import { getFloorplannerStorageNamespace } from '@floorplanner/lib/runtime'
import type { ParsedCSV } from '@floorplanner/domain/csv-import'
import { approvePlacement } from './placement'
import { csvImportModule, canCreateUnplaced } from '@floorplanner/domain/csv-import.impl'
import { getDefaultRoomId, getRoomZones, syncRoomFieldsForTables, numberNewTablesWhileLocked } from '@floorplanner/domain/room-numbering'
import { createImportSessionId, createAssignmentId, createVendorId } from '@floorplanner/lib/id'
import { applyCommand, reverseCommand } from './executor'

const DEFAULT_COLLAPSED_PANELS = new Set<string>([
  'tools',
  'room',
  'doors',
  'sections',
  'warnings',
  'settings-canvas',
  'settings-spacing',
  'settings-table-defaults',
])

// Load persisted document state (client-only — avoids SSR/client hydration mismatch)
function safeAssignDefined<T extends object>(target: T, updates: Partial<T>): void {
  const blocked = new Set(['__proto__', 'constructor', 'prototype'])
  for (const key of Object.keys(updates) as Array<keyof T>) {
    if (blocked.has(key as string)) continue
    const value = updates[key]
    if (value !== undefined) {
      target[key] = value
    }
  }
}

function applyDocumentSliceToState(state: EditorState, slice: DocumentSlice): void {
  state.importSession = null
  state.documentGeneration++
  state.cloudSaveStatus = 'idle'
  state.cloudSaveError = null
  state.tables = syncRoomFieldsForTables(slice.tables, slice.room, slice.sections, false)
  state.rows = slice.rows
  state.sections = slice.sections
  state.vendors = slice.vendors
  state.vendorAssignments = slice.vendorAssignments
  state.room = slice.room
  state.activeRoomId = getDefaultRoomId(slice.room)
  state.doors = slice.doors
  state.measurements = slice.measurements ?? {}
  state.backgroundImages = slice.backgroundImages
  state.settings = slice.settings
  state.selectedIds = new Set()
  resetWorkspace(state)
  state.showMode = false
  state.showCaseHighlights = false
  state.showSectionColors = false
  state.showInventoryKey = null
  state.planningMap = false
  state.reviewUnassignedTables = false
  state.history = { ...EMPTY_HISTORY, past: [], future: [] }
}

function createDocumentHash(slice: DocumentSlice): string {
  try {
    return JSON.stringify(slice)
  } catch {
    return `unserializable:${Date.now()}`
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export type ActiveTool = 'select' | 'hand' | 'box-select-vendors' | 'place-table' | 'place-row' | 'draw-room' | 'draw-room-circle' | 'draw-room-freehand' | 'split-room' | 'place-door' | 'measure'
export type WorkspaceTab = 'venue' | 'tables' | 'vendors' | 'desk' | 'review'
export type WorkspacePanel = 'room' | 'doors' | 'zones' | 'plan' | 'settings' | 'edit' | 'numbering' | 'measure' | 'roster' | 'cases' | 'desk' | 'checks'

const initialPanels: Record<WorkspaceTab, WorkspacePanel | null> = {
  venue: 'room', tables: null, vendors: 'roster', desk: 'desk', review: 'checks',
}

// Interaction state is transient. Keep selections for editing or bulk assignment.
function stopInteraction(state: EditorState) {
  // Never carry a vendor-only selection into a physical table editing tool.
  if (state.activeTool === 'box-select-vendors') state.selectedIds = new Set()
  state.activeTool = 'select'
  state.repeatPlacement = false
  state.activeVendorId = null
  state.reviewingVendor = false
  state.placementWarning = null
  state.hoveredVendorId = null
  state.doorPlacementConfig = null
  state.selectedDoorId = null
  state.selectedSegmentId = null
  state.reviewUnassignedTables = false
}

function resetWorkspace(state: EditorState) {
  stopInteraction(state)
  state.workspaceTab = 'tables'
  state.workspacePanel = null
  state.rowBuilderConfig = null
  state.tableBuilderConfig = null
}

export type DocumentSource = 'browser' | 'cloud' | 'file'

type RowBuilderState = {
  tableCount: number
  tableWidth: number
  tableHeight: number
  spacing: number
  orientation: 'horizontal' | 'vertical' | 'curved'
  curveRadius: number
  curveDirection: 'clockwise' | 'counterclockwise'
  sectionId: SectionId | null
}

export interface EditorState {
  documentGeneration: number
  cloudSaveStatus: 'idle' | 'waiting' | 'saving' | 'saved' | 'error'
  cloudSaveError: string | null
  measurements: Record<string, Measurement>
  measurementLength: number | null
  setMeasurementLength: (length: number | null) => void
  // ── Canvas (document) state ─────────────────────────────────────────────
  tables: Record<string, TableObject>
  rows: Record<string, Row>
  sections: Record<string, Section>
  vendors: Record<string, Vendor>
  vendorAssignments: Record<string, VendorAssignment>
  room: CompositeRoom | null
  selectedSegmentId: RoomSegmentId | null
  activeRoomId: string | null
  doors: Record<string, Door>
  backgroundImages: Record<string, BackgroundImage>
  settings: LayoutSettings

  // ── History ─────────────────────────────────────────────────────────────
  history: CommandHistory

  // ── UI state (ephemeral) ────────────────────────────────────────────────
  selectedIds: Set<string>
  activeTool: ActiveTool
  workspaceTab: WorkspaceTab
  workspacePanel: WorkspacePanel | null
  repeatPlacement: boolean
  setWorkspaceTab: (tab: WorkspaceTab) => void
  setWorkspacePanel: (panel: WorkspacePanel | null) => void
  setRepeatPlacement: (repeat: boolean) => void
  finishPlacement: (ids: string[]) => void
  placementWarning: string | null
  reviewingVendor: boolean
  activeVendorId: VendorId | null   // vendor being assigned to tables
  hoveredVendorId: VendorId | null  // vendor hovered in roster for canvas emphasis
  selectedDoorId: string | null     // door selected for editing
  collapsedPanels: Set<string>      // sidebar sections that are collapsed
  gridVisible: boolean
  showMode: boolean
  showCaseHighlights: boolean
  showSectionColors: boolean
  showInventoryKey: string | null
  planningMap: boolean
  reviewUnassignedTables: boolean
  stageScale: number
  stagePosition: Point

  // ── Builder configs (read by canvas mouse handlers) ────────────────────
  tableBuilderConfig: { tableWidth: number; tableHeight: number; shape: 'round' | 'rectangle' } | null
  rowBuilderConfig: RowBuilderState | null
  doorPlacementConfig: { widthIn: number; kind: 'door' | 'entrance' } | null

  // ── Canvas actions ───────────────────────────────────────────────────────
  dispatch: (command: LayoutCommand) => boolean
  undo: () => void
  redo: () => void

  // ── Selection actions ────────────────────────────────────────────────────
  setSelected:    (ids: Iterable<string>) => void
  addSelected:    (id: string) => void
  toggleSelected: (id: string) => void
  clearSelected:  () => void

  // ── Tool actions ─────────────────────────────────────────────────────────
  setActiveTool: (tool: ActiveTool) => void

  // ── Panel actions ──────────────────────────────────────────────────────
  togglePanelCollapsed: (panelId: string) => void
  setGridVisible: (visible: boolean) => void
  toggleRoomLock: () => void
  setShowMode: (visible: boolean) => void
  setShowCaseHighlights: (visible: boolean) => void
  setShowSectionColors: (visible: boolean) => void
  setShowInventoryKey: (key: string | null) => void
  setReviewUnassignedTables: (visible: boolean) => void

  // ── Builder config actions ─────────────────────────────────────────────
  setTableBuilderConfig: (config: { tableWidth: number; tableHeight: number; shape: 'round' | 'rectangle' } | null) => void
  setRowBuilderConfig: (config: RowBuilderState | null) => void
  setDoorPlacementConfig: (config: { widthIn: number; kind: 'door' | 'entrance' } | null) => void

  // ── Stage transform actions ──────────────────────────────────────────────
  setStageTransform: (scale: number, position: Point) => void

  // ── Section helpers ─────────────────────────────────────────────────────
  selectBySection: (sectionId: SectionId) => void

  // ── Vendor roster actions (not undoable — roster is metadata, not layout) ─
  addVendor: (vendor: Vendor) => void
  updateVendor: (id: VendorId, updates: Partial<Omit<Vendor, 'id'>>) => void
  removeVendor: (id: VendorId) => void
  clearSelectedVendorAssignments: () => boolean
  setActiveVendor: (id: VendorId | null, mode?: 'auto' | 'assign' | 'review') => void
  setHoveredVendor: (id: VendorId | null) => void
  setSelectedDoor: (id: string | null) => void
  setSelectedSegmentId: (id: RoomSegmentId | null) => void
  setActiveRoomId: (id: string | null) => void
  clearVendors: () => void
  clearLayout: () => void
  saveCurrentLayout: () => void
  saveCurrentLayoutAs: (name: string) => string
  createNextShow: (name: string, date: string, roster: import('../domain/registration-planning').Roster) => void
  switchToLayout: (layoutId: string) => boolean
  saveLayoutToFile: () => void
  loadLayoutFromFile: (file: File) => Promise<string | null>
  loadDocumentSlice: (
    slice: DocumentSlice,
    options?: {
      source?: DocumentSource
      label?: string | null
      cloudLayout?: { id: string; name: string; revision?: number | null } | null
    },
  ) => void
  activeCloudLayoutId: string | null
  activeCloudLayoutName: string | null
  activeCloudLayoutRevision: number | null
  setActiveCloudLayout: (layout: { id: string; name: string; revision?: number | null } | null) => void
  markCloudSaved: (layout: { id: string; name: string; revision?: number | null; savedAt?: string | null; savedHash?: string }) => void

  // ── CSV Import actions ─────────────────────────────────────────────────
  importSession: ImportSession | null
  startImportSession: (source: string | ParsedCSV, mapping?: FieldMapping) => void
  updateImportMapping: (mapping: FieldMapping) => void
  resolveImportConflict: (rowIndex: number, resolution: ConflictResolution) => void
  changeBooking: (before:Vendor, after:Vendor) => boolean
  applyImport: (changes?: import('../domain/operations').BookingChange[]) => boolean
  cancelImport: () => void

  // ── Background image actions ────────────────────────────────────────────
  addBackgroundImage: (image: BackgroundImage) => void
  updateBackgroundImage: (id: BackgroundImageId, updates: Partial<Omit<BackgroundImage, 'id'>>) => void
  removeBackgroundImage: (id: BackgroundImageId) => void

  // ── Persistence status (autosave feedback) ─────────────────────────────
  saveStatus: 'idle' | 'saving' | 'saved' | 'error'
  saveError: 'quota-exceeded' | 'unknown' | null
  currentDocumentHash: string
  activeDocumentSource: DocumentSource
  activeDocumentLabel: string | null
  lastLocalSaveAt: string | null
  lastCloudSaveAt: string | null
  lastFileSaveAt: string | null
  lastCloudSyncHash: string | null
  lastFileSyncHash: string | null
  hasHydratedFromStorage: boolean
  hydrateFromStorage: () => void
}

// ─────────────────────────────────────────────────────────────────────────────
// STORE
// ─────────────────────────────────────────────────────────────────────────────

export const useEditorStore = create<EditorState>()(
  immer((set, get) => ({
    // ── Initial state (hydrated from localStorage if available) ────────────
    documentGeneration: 0,
    cloudSaveStatus: 'idle',
    cloudSaveError: null,
    measurements: {},
    measurementLength: null,
    setMeasurementLength: length => set(state => { state.measurementLength = length }),
    tables:        {},
    rows:          {},
    sections:      {},
    vendors:       {},
    vendorAssignments: {},
    room:          null,
    selectedSegmentId: null,
    activeRoomId: null,
    doors:         {},
    backgroundImages: {},
    settings:      DEFAULT_SETTINGS,
    history:       EMPTY_HISTORY,
    selectedIds:   new Set<string>(),
    activeTool:    'select',
    workspaceTab: 'tables',
    workspacePanel: null,
    repeatPlacement: false,
    placementWarning: null,
    reviewingVendor: false,
    activeVendorId: null,
    hoveredVendorId: null,
    selectedDoorId: null,
    collapsedPanels: new Set<string>(DEFAULT_COLLAPSED_PANELS),
    gridVisible: true,
    showMode: false,
    showCaseHighlights: false,
    showSectionColors: false,
    showInventoryKey: null,
    planningMap: false,
    reviewUnassignedTables: false,
    stageScale:    1,
    stagePosition: { x: 0, y: 0 },
    tableBuilderConfig: null,
    rowBuilderConfig: null,
    doorPlacementConfig: null,
    importSession: null,
    saveStatus: 'idle' as const,
    saveError: null,
    currentDocumentHash: createDocumentHash(extractDocumentSlice({
      tables: {},
      rows: {},
      sections: {},
      vendors: {},
      vendorAssignments: {},
      room: null,
      doors: {},
      settings: DEFAULT_SETTINGS,
      backgroundImages: {},
    })),
    activeDocumentSource: 'browser' as const,
    activeDocumentLabel: null,
    lastLocalSaveAt: null,
    lastCloudSaveAt: null,
    lastFileSaveAt: null,
    lastCloudSyncHash: null,
    lastFileSyncHash: null,
    hasHydratedFromStorage: false,
    activeCloudLayoutId: null,
    activeCloudLayoutName: null,
    activeCloudLayoutRevision: null,

    // ── Canvas actions ─────────────────────────────────────────────────────

    hydrateFromStorage() {
      if (get().hasHydratedFromStorage || typeof window === 'undefined') return

      const slice = loadFromLocalStorage()
      const activeLayout = getActiveLayoutEntry()
      const cloudLink = readCloudSaveLink()
      set(state => {
        state.hasHydratedFromStorage = true
        if (!slice) return
        applyDocumentSliceToState(state, slice)
        state.currentDocumentHash = createDocumentHash(slice)
        state.activeDocumentSource = 'browser'
        state.activeDocumentLabel = activeLayout?.name ?? null
        state.lastLocalSaveAt = activeLayout?.savedAt ?? new Date().toISOString()
        state.lastCloudSyncHash = null
        state.lastFileSyncHash = null
        if (cloudLink) {
          state.activeDocumentSource = 'cloud'
          state.activeCloudLayoutId = cloudLink.id
          state.activeCloudLayoutName = cloudLink.name
          state.activeCloudLayoutRevision = cloudLink.revision
          state.activeDocumentLabel = cloudLink.name
          state.lastCloudSyncHash = cloudLink.hash
        }
      })
      if (slice) {
        restoreImages(slice)
      }
    },

    dispatch(command) {
      if (get().settings.numberingLocked && (command.type === 'RENUMBER' || command.type === 'RELABEL_TABLE')) return false
      let warning: string | null = null
      if (!approvePlacement(get(), command, message => { warning = message })) return false
      if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined' &&
        ['SYNC_REGISTRATIONS','APPLY_IMPORT','REMOVE_VENDORS','BATCH_ASSIGN_VENDORS','CLEAR_VENDOR_ASSIGNMENTS','DELETE_TABLES','DELETE_ROW'].includes(command.type)
        && !(command.type === 'APPLY_IMPORT' && !command.createdVendors.length && command.changes?.length === 1 && !get().importSession)) {
        const slice = extractDocumentSlice(get())
        void checkpoint(slice, slice.settings.eventName + ' · before ' + command.type.toLowerCase().replaceAll('_',' '))
          .catch(()=>useEditorStore.setState({saveStatus:'error',saveError:'unknown'}))
      }
      set(state => {
        state.placementWarning = warning
        if (command.type === 'RENUMBER' && command.startTableId !== undefined) {
          const scope = command.scope
          const scopeId = command.scopeId
          command = { ...command, previousStarts: {
            layout: state.settings.numberingStartTableId,
            sections: Object.fromEntries(Object.values(state.sections)
              .filter(section => scope === 'layout' || scopeId === section.id)
              .map(section => [section.id, section.numberingStartTableId])),
          } }
        }
        if (command.type === 'RENUMBER' && command.direction) {
          command = { ...command, previousDirections: {
            layout: state.settings.numberingDirection,
            sections: Object.fromEntries(Object.values(state.sections)
              .filter(section => command.type === 'RENUMBER' && (command.scope === 'layout' || command.scopeId === section.id))
              .map(section => [section.id, section.numberingDirection])),
          } }
        }
        const numberingFields = (table: TableObject) => ({
          roomId: table.roomId, tableNumber: table.tableNumber, displayId: table.displayId,
          label: table.label, labelOverridden: table.labelOverridden,
        })
        const previousNumbers = new Map(Object.values(state.tables).map(table => [table.id, numberingFields(table)]))
        // Apply the command to document state
        applyCommand(state, command)
        if (command.type === 'REMOVE_VENDORS' || command.type === 'SYNC_REGISTRATIONS') {
          state.activeVendorId = null
          state.reviewingVendor = false
          state.hoveredVendorId = null
        }
        if (command.type === 'UPDATE_SETTINGS' && ('defaultTableWidth' in command.next || 'defaultTableHeight' in command.next || 'defaultTableShape' in command.next)) {
          state.tableBuilderConfig = null
          state.rowBuilderConfig = null
        }
        const appliedNumbers = new Map(Object.values(state.tables).map(table => [table.id, numberingFields(table)]))
        const renumber = [
          'PLACE_TABLE', 'PLACE_TABLES', 'MOVE_TABLES', 'RESIZE_TABLE', 'ROTATE_TABLES', 'DELETE_TABLES',
          'PLACE_ROW', 'DELETE_ROW', 'UPDATE_ROW', 'DELETE_SECTION', 'ASSIGN_TO_SECTION',
          'SET_ROOM', 'ADD_ROOM_SEGMENT', 'UPDATE_ROOM_SEGMENT', 'DELETE_ROOM_SEGMENT', 'SET_FREEHAND_ROOM',
        ].includes(command.type) || (command.type === 'UPDATE_SECTION' && command.next.name !== undefined)
        // Explicit renumbering, vendor edits and cosmetic changes must keep the chosen order.
        if (renumber) {
          state.tables = syncRoomFieldsForTables(state.tables, state.room, state.sections, !state.settings.numberingLocked,
            state.settings.numberingDirection, state.settings.numberingStartTableId)
          if (state.settings.numberingLocked) state.tables = numberNewTablesWhileLocked(state.tables, new Set(previousNumbers.keys()), state.sections)
        }
        const autoNumberingChanges = renumber ? Object.values(state.tables).flatMap(table => {
          const prev = previousNumbers.get(table.id) ?? appliedNumbers.get(table.id)!
          const next = numberingFields(table)
          if (Object.keys(next).every(key => prev[key as keyof typeof prev] === next[key as keyof typeof next])) return []
          return [{ tableId: table.id, prev, next }]
        }) : undefined
        if (!state.activeRoomId || !getRoomZones(state.room).some(zone => zone.id === state.activeRoomId)) {
          state.activeRoomId = getDefaultRoomId(state.room)
        }

        // Mutate history arrays directly — avoids WritableDraft<ReadonlyArray> conflict
        // that arises from immer trying to make readonly command properties writable.
        const past   = state.history.past   as unknown as LayoutCommand[]
        const future = state.history.future as unknown as LayoutCommand[]

        past.push(autoNumberingChanges ? { ...command, autoNumberingChanges } : command)
        if (past.length > state.history.maxSize) past.shift()
        future.length = 0  // always clear future on new action
      })
      return true
    },

    undo() {
      set(state => {
        const past   = state.history.past   as unknown as LayoutCommand[]
        const future = state.history.future as unknown as LayoutCommand[]

        if (past.length === 0) return
        const command = past[past.length - 1]

        state.placementWarning = null
        reverseCommand(state, command)
        if (command.type === 'APPLY_IMPORT' || command.type === 'SYNC_REGISTRATIONS') {
          state.activeVendorId = null
          state.reviewingVendor = false
          state.hoveredVendorId = null
        }
        for (const change of command.autoNumberingChanges ?? []) {
          const table = state.tables[change.tableId]
          if (table) Object.assign(table, change.prev)
        }

        past.pop()
        future.push(command)
      })
    },

    redo() {
      const next = get().history.future.at(-1)
      let warning: string | null = null
      if (!next || !approvePlacement(get(), next, message => { warning = message })) return
      set(state => {
        state.placementWarning = warning
        const past   = state.history.past   as unknown as LayoutCommand[]
        const future = state.history.future as unknown as LayoutCommand[]

        if (future.length === 0) return
        const command = future[future.length - 1]

        applyCommand(state, command)
        if (command.type === 'REMOVE_VENDORS' || command.type === 'SYNC_REGISTRATIONS') {
          state.activeVendorId = null
          state.reviewingVendor = false
          state.hoveredVendorId = null
        }
        for (const change of command.autoNumberingChanges ?? []) {
          const table = state.tables[change.tableId]
          if (table) Object.assign(table, change.next)
        }

        future.pop()
        past.push(command)
        if (past.length > state.history.maxSize) past.shift()
      })
    },

    // ── Selection actions ──────────────────────────────────────────────────

    setSelected(ids) {
      set(state => {
        state.selectedIds = new Set(ids)
      })
    },

    addSelected(id) {
      set(state => {
        state.selectedIds = new Set([...state.selectedIds, id])
      })
    },

    toggleSelected(id) {
      set(state => {
        const next = new Set(state.selectedIds)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        state.selectedIds = next
      })
    },

    clearSelected() {
      set(state => {
        state.selectedIds = new Set()
      })
    },

    setActiveRoomId(id) {
      set(state => {
        state.activeRoomId = id
        if (!id) return
        state.selectedIds = new Set(
          [...state.selectedIds].filter(selectedId => state.tables[selectedId]?.roomId === id),
        )
      })
    },

    // ── Tool actions ───────────────────────────────────────────────────────

    setWorkspaceTab(tab) {
      set(state => {
        stopInteraction(state)
        state.workspaceTab = tab
        state.workspacePanel = initialPanels[tab]
      })
    },

    setWorkspacePanel(panel) {
      set(state => {
        // Toggling the roster keeps the same vendor on the full-width map.
        const togglingRoster = (panel === 'roster' && state.activeVendorId) ||
          (panel === null && state.workspacePanel === 'roster')
        if (!togglingRoster) stopInteraction(state)
        state.hoveredVendorId = null
        state.workspacePanel = panel
      })
    },

    setActiveTool(tool) {
      set(state => {
        const doorConfig = state.doorPlacementConfig
        stopInteraction(state)
        state.activeTool = tool
        if (tool === 'box-select-vendors') {
          state.workspaceTab = 'vendors'
          state.workspacePanel = null
          state.selectedIds = new Set()
        } else if (tool === 'place-table' || tool === 'place-row' || tool === 'measure') {
          state.workspaceTab = 'tables'
          state.workspacePanel = tool === 'measure' ? 'measure' : null
        } else if (tool === 'place-door') {
          state.workspaceTab = 'venue'
          state.workspacePanel = 'doors'
          state.doorPlacementConfig = doorConfig
        } else if (tool === 'split-room' || tool.startsWith('draw-room')) {
          state.workspaceTab = 'venue'
          state.workspacePanel = 'room'
        } else if (state.workspacePanel === 'measure' || state.workspacePanel === 'edit') {
          state.workspacePanel = null
        }
      })
    },

    setRepeatPlacement(repeat) {
      set(state => { state.repeatPlacement = repeat })
    },

    finishPlacement(ids) {
      set(state => {
        state.selectedIds = new Set(ids)
        if (!state.repeatPlacement) state.activeTool = 'select'
      })
    },

    // ── Panel actions ─────────────────────────────────────────────────────

    togglePanelCollapsed(panelId) {
      set(state => {
        if (state.collapsedPanels.has(panelId)) {
          state.collapsedPanels.delete(panelId)
        } else {
          state.collapsedPanels.add(panelId)
        }
      })
    },

    toggleRoomLock() {
      const { settings, dispatch } = get()
      dispatch({
        type: 'UPDATE_SETTINGS',
        prev: { roomLocked: settings.roomLocked },
        next: { roomLocked: !settings.roomLocked },
        timestamp: Date.now(),
      })
    },

    setGridVisible(visible) {
      set(state => {
        state.gridVisible = visible
      })
    },

    setShowMode(visible) {
      set(state => {
        state.showMode = visible
        if (visible) {
          stopInteraction(state)
          state.workspacePanel = null
        } else {
          state.showCaseHighlights = false
          state.showSectionColors = false
          state.showInventoryKey = null
        }
      })
    },

    setShowCaseHighlights(visible) {
      set(state => {
        state.showCaseHighlights = visible
      })
    },

    setShowSectionColors(visible) {
      set(state => {
        state.showSectionColors = visible
      })
    },

    setShowInventoryKey(key) {
      set(state => {
        state.showInventoryKey = key
      })
    },

    setReviewUnassignedTables(visible) {
      set(state => {
        state.reviewUnassignedTables = visible
      })
    },

    // ── Builder config actions ────────────────────────────────────────────

    setTableBuilderConfig(config) {
      set(state => { state.tableBuilderConfig = config })
    },

    setRowBuilderConfig(config) {
      set(state => { state.rowBuilderConfig = config })
    },

    setDoorPlacementConfig(config) {
      set(state => { state.doorPlacementConfig = config })
    },

    // ── Stage transform ────────────────────────────────────────────────────

    setStageTransform(scale, position) {
      set(state => {
        state.stageScale    = scale
        state.stagePosition = position
      })
    },

    // ── Section helpers ──────────────────────────────────────────────────

    selectBySection(sectionId) {
      set(state => {
        const ids: string[] = []
        for (const t of Object.values(state.tables)) {
          if (t.sectionId === sectionId) ids.push(t.id)
        }
        state.selectedIds = new Set(ids)
      })
    },

    // ── Vendor roster actions ──────────────────────────────────────────────

    addVendor(vendor) {
      set(state => {
        if (state.vendors[vendor.id]) return
        state.vendors[vendor.id] = vendor
        state.history = { ...state.history, future: [] }
      })
    },

    updateVendor(id, updates) {
      const current = get()
      const vendor = current.vendors[id]
      if (!vendor) return
      if ((vendor.locked || vendor.premiumTables) && (updates.premium !== undefined || updates.tablesNeeded !== undefined)) return
      if (updates.cases !== undefined && updates.cases < (vendor.casesOut ?? 0)) return
      if (updates.premium !== undefined && updates.premium !== vendor.premium) {
        const mismatches = Object.values(current.vendorAssignments)
          .filter(a => a.vendorId === id && current.tables[a.tableId]?.premium !== updates.premium)
          .map(a => current.tables[a.tableId]?.label)
        if (mismatches.length && (typeof window === 'undefined' || !window.confirm(
          'Changing the tier for ' + vendor.name + ' will leave mismatched tables ' + mismatches.join(', ') + '. Continue?'))) return
        if (/^(standard|premium)$/i.test(vendor.category ?? '')) {
          updates = { ...updates, category: updates.premium ? 'Premium' : 'Standard' }
        }
      }
      set(state => {
        const v = state.vendors[id]
        if (v) {
          state.history = { ...state.history, future: [] }
          safeAssignDefined(v, updates)
          if (updates.category !== undefined || updates.paymentStatus !== undefined) {
            for (const a of Object.values(state.vendorAssignments)) if (a.vendorId === id) {
              a.vendorCategory = v.category
              a.paymentStatus = v.paymentStatus
            }
          }
        }
      })
    },

    clearSelectedVendorAssignments() {
      const state = get()
      if (state.activeTool !== 'box-select-vendors' || state.showMode) return false
      const assignments = Object.values(state.vendorAssignments).filter(a =>
        state.selectedIds.has(a.tableId) && state.tables[a.tableId] && !state.vendors[a.vendorId]?.locked)
      if (!assignments.length) return false
      const applied = state.dispatch({ type: 'CLEAR_VENDOR_ASSIGNMENTS', assignments, timestamp: Date.now() })
      if (applied) state.clearSelected()
      return applied
    },

    removeVendor(id) {
      const { vendors, vendorAssignments, dispatch } = get()
      if (!vendors[id]) return
      dispatch({
        type: 'REMOVE_VENDORS', vendors: [vendors[id]], timestamp: Date.now(),
        assignments: Object.values(vendorAssignments).filter(a => a.vendorId === id),
      })
    },

    setActiveVendor(id, mode = 'auto') {
      set(state => {
        if (id) {
          stopInteraction(state)
          state.workspaceTab = 'vendors'
          if (state.workspacePanel === 'desk') state.workspacePanel = 'roster'
        }
        state.placementWarning = null
        state.activeVendorId = id
        const vendor = id && state.vendors[id]
        const count = vendor ? Object.values(state.vendorAssignments).filter(a => a.vendorId === id && state.tables[a.tableId]).length : 0
        // Decide on roster selection, not on each placement. Keep an ongoing assignment session intact.
        state.reviewingVendor = !!vendor && (vendor.locked === true ||
          (count > 0 && (mode === 'review' || (mode === 'auto' && count >= vendor.tablesNeeded))))
      })
    },

    setHoveredVendor(id) {
      set(state => { state.hoveredVendorId = id })
    },

    setSelectedDoor(id) {
      set(state => { state.selectedDoorId = id })
    },

    setSelectedSegmentId(id) {
      set(state => { state.selectedSegmentId = id })
    },

    // ── Background image actions ─────────────────────────────────────────

    addBackgroundImage(image) {
      set(state => { state.backgroundImages[image.id] = image; state.room = syncImportedRooms(state.room, state.backgroundImages) })
    },

    updateBackgroundImage(id, updates) {
      set(state => {
        const img = state.backgroundImages[id]
        if (img) {
          safeAssignDefined(img, updates)
          state.room = syncImportedRooms(state.room, state.backgroundImages)
        }
      })
    },

    removeBackgroundImage(id) {
      set(state => { delete state.backgroundImages[id]; state.room = syncImportedRooms(state.room, state.backgroundImages) })
    },

    // ── CSV Import actions ────────────────────────────────────────────────

    startImportSession(source, mapping) {
      const state = get()
      const parsed = typeof source === 'string' ? csvImportModule.parseCSV(source) : source
      if (parsed.parseErrors.length || !parsed.rowCount) {
        state.cancelImport()
        return
      }
      const session = csvImportModule.buildSession(
        parsed, mapping ?? csvImportModule.detectColumns(parsed.headers).fieldMapping,
        Object.values(state.tables), Object.values(state.vendorAssignments),
        DRAFT_LAYOUT_ID, 'user' as UserId, createImportSessionId(), Object.values(state.vendors),
      )
      set(s => { s.importSession = session })
    },

    updateImportMapping(mapping) {
      const session = get().importSession
      if (!session) return
      const rows = session.rows.map(r => r.rawData)
      get().startImportSession({ headers: Object.keys(rows[0] ?? {}), rows, rowCount: rows.length, parseErrors: [],
        registrationTimes: session.rows.map(r => r.mapped.registeredAt),
          orderFingerprints: session.rows.map(r => r.mapped.orderFingerprint),
        additionalOrderFingerprints: session.rows.map(r => r.mapped.additionalOrderFingerprints) }, mapping)
    },

    resolveImportConflict(rowIndex, resolution) {
      set(s => {
        if (!s.importSession) return
        const row = s.importSession.rows[rowIndex]
        if (!row?.conflict || (resolution !== 'skip' && !canCreateUnplaced(row.conflict))) return
        row.conflict.resolution = resolution
        row.status = resolution === 'skip' ? 'skipped' : 'conflict'
        s.importSession.conflictSummary = csvImportModule.recomputeSummary(s.importSession.rows)
      })
    },

    changeBooking(before,after) {
      return get().dispatch({type:'APPLY_IMPORT',timestamp:Date.now(),importSessionId:createImportSessionId(),
        createdVendors:[],createdAssignments:[],changes:[{before,after}]})
    },

    applyImport(changes = []) {
      const state = get()
      const session = state.importSession
      if (!session || session.rows.every(row => row.status === 'skipped')) {
        if (!changes.length || !state.dispatch({type:'APPLY_IMPORT',timestamp:Date.now(),importSessionId:createImportSessionId(),
          createdVendors:[],createdAssignments:[],changes})) return false
        state.cancelImport()
        return true
      }
      if (!csvImportModule.isReadyToApply(session)) return false

      // Verify the entire preview again against the current document before any writes.
      const rows = session.rows.map(r => r.rawData)
      const fresh = csvImportModule.buildSession(
        { headers: Object.keys(rows[0]), rows, rowCount: rows.length, parseErrors: [],
          premiumCounts: session.rows.map(r=>r.mapped.premiumTables),
          registrationTimes: session.rows.map(r => r.mapped.registeredAt),
          orderFingerprints: session.rows.map(r => r.mapped.orderFingerprint),
          additionalOrderFingerprints: session.rows.map(r => r.mapped.additionalOrderFingerprints) },
        session.fieldMapping, Object.values(state.tables), Object.values(state.vendorAssignments),
        session.layoutId, session.createdBy, session.id, Object.values(state.vendors),
      )
      const createdVendors: Vendor[] = []
      const createdAssignments: VendorAssignment[] = []
      for (const row of session.rows) {
        if (row.status === 'skipped') continue
        const checked = fresh.rows[row.rowIndex]
        const unplaced = row.conflict?.resolution === 'create-unplaced'
        if (JSON.stringify(row.mapped) !== JSON.stringify(checked.mapped)
          || (unplaced ? checked.conflict && !canCreateUnplaced(checked.conflict)
            : checked.status !== 'valid' || JSON.stringify(checked.targetIds) !== JSON.stringify(row.targetIds))) {
          set(s => { s.importSession = fresh })
          return false
        }
        const v = checked.mapped
        const vendor: Vendor = {
          ...(v.premiumTables ? {premiumTables:v.premiumTables}:{}),
          ...(v.registeredAt == null ? {} : { registeredAt:v.registeredAt }),
          ...(v.orderFingerprint ? { orderFingerprint: v.orderFingerprint } : {}),
          ...(v.additionalOrderFingerprints ? { additionalOrderFingerprints: v.additionalOrderFingerprints } : {}),
          id: createVendorId(), name: v.vendorName, firstName: v.firstName || null, lastName: v.lastName || null,
          companyName: v.companyName, email: v.email, tablesNeeded: v.quantity, tableSize: v.tableSize,
          inventory: v.inventory, category: v.vendorCategory, paymentStatus: (v.paymentStatus ?? 'unknown') as Vendor['paymentStatus'],
          notes: v.notes, premium: v.vendorCategory?.toLowerCase() === 'premium', cases: 0,
        }
        createdVendors.push(vendor)
        if (unplaced) continue
        for (const tableId of checked.targetIds ?? []) {
          createdAssignments.push({
            id: createAssignmentId(), tableId, layoutId: DRAFT_LAYOUT_ID, vendorId: vendor.id,
            vendorName: vendor.name, vendorCategory: vendor.category, colorOverride: v.color,
            notes: vendor.notes, paymentStatus: vendor.paymentStatus, importSessionId: session.id,
          })
        }
      }
      if (!createdVendors.length) return false
      if (!state.dispatch({
        type: 'APPLY_IMPORT', timestamp: Date.now(), importSessionId: session.id,
        createdVendors, createdAssignments, changes,
      })) return false
      state.cancelImport()
      return true
    },

    cancelImport() {
      set(s => { s.importSession = null })
    },

    clearVendors() {
      const { vendors, vendorAssignments, dispatch } = get()
      dispatch({
        type: 'REMOVE_VENDORS', vendors: Object.values(vendors), timestamp: Date.now(),
        assignments: Object.values(vendorAssignments),
      })
    },

    clearLayout() {
      get().cancelImport()
      detachActiveLayout()
      const savedAt = new Date().toISOString()
      set(state => {
        state.documentGeneration++
        state.cloudSaveStatus = 'idle'
        state.cloudSaveError = null
        state.tables = {}
        state.rows = {}
        state.sections = {}
        state.vendors = {}
        state.vendorAssignments = {}
        state.room = null
        state.activeRoomId = null
        state.doors = {}
        state.measurements = {}
        state.backgroundImages = {}
        state.settings = { ...DEFAULT_SETTINGS, eventName: 'Untitled show' }
        state.selectedIds = new Set()
        resetWorkspace(state)
        state.showMode = false
        state.showCaseHighlights = false
        state.showSectionColors = false
        state.reviewUnassignedTables = false
        state.history = { ...EMPTY_HISTORY, past: [], future: [] }
        state.currentDocumentHash = createDocumentHash(extractDocumentSlice(state))
        state.activeDocumentSource = 'browser'
        state.activeDocumentLabel = null
        state.lastLocalSaveAt = savedAt
        state.lastCloudSyncHash = null
        state.lastFileSyncHash = null
        state.activeCloudLayoutId = null
        state.activeCloudLayoutName = null
        state.activeCloudLayoutRevision = null
      })
      clearLocalStorage()
    },

    saveCurrentLayout() {
      const state = get()
      if (!getActiveLayoutEntry()) {
        get().saveCurrentLayoutAs(state.settings.eventName.trim() || 'Untitled show')
        return
      }
      const error = saveToLocalStorage(extractDocumentSlice(state))
      if (error) {
        set(draft => { draft.saveStatus = 'error'; draft.saveError = error })
        throw new Error('Could not save on this device. Download a backup to keep your work.')
      }
      set(draft => {
        draft.saveStatus = 'saved'
        draft.saveError = null
        draft.lastLocalSaveAt = new Date().toISOString()
        draft.activeDocumentLabel = draft.settings.eventName.trim() || 'Untitled show'
      })
    },

    createNextShow(name, date, roster) {
      const previous = extractDocumentSlice(get())
      // Keep detached files and unnamed drafts accessible after the switch.
      if (getActiveLayoutEntry()) {
        if (saveToLocalStorage(previous)) throw new Error('Could not save the original show.')
      } else saveLayoutAs(previous.settings.eventName.trim() || 'Previous show', previous)
      const slice = { ...previous, ...roster, settings: { ...previous.settings, eventName:name, eventDate:date,
        upcomingShow1Date:'', upcomingShow1Location:'', upcomingShow2Date:'', upcomingShow2Location:'',
        upcomingShow3Date:'', upcomingShow3Location:'' } }
      saveLayoutAs(name, slice)
      set(state => {
        applyDocumentSliceToState(state, slice)
        state.activeDocumentSource = 'browser'
        state.activeDocumentLabel = name
        state.activeCloudLayoutId = null
        state.activeCloudLayoutName = null
        state.activeCloudLayoutRevision = null
        state.lastCloudSyncHash = null
        state.lastFileSyncHash = null
        state.lastCloudSaveAt = null
        state.lastFileSaveAt = null
      })
    },

    saveCurrentLayoutAs(name) {
      const state = get()
      const slice = { ...extractDocumentSlice(state), settings: { ...state.settings, eventName: name } }
      const id = saveLayoutAs(name, slice)
      const savedAt = new Date().toISOString()
      const hash = createDocumentHash(slice)
      set(draft => {
        draft.documentGeneration++
        draft.importSession = null
        draft.cloudSaveStatus = 'idle'
        draft.cloudSaveError = null
        draft.settings = slice.settings
        draft.saveStatus = 'saved'
        draft.saveError = null
        draft.activeDocumentSource = 'browser'
        draft.activeDocumentLabel = name
        draft.lastLocalSaveAt = savedAt
        draft.currentDocumentHash = hash
        draft.lastCloudSyncHash = null
        draft.lastFileSyncHash = null
        draft.activeCloudLayoutId = null
        draft.activeCloudLayoutName = null
        draft.activeCloudLayoutRevision = null
      })
      return id
    },

    saveLayoutToFile() {
      const state = get()
      const slice = extractDocumentSlice(state)
      const title = state.settings.eventName?.trim()
      const fallbackName = typeof window !== 'undefined'
        ? ((): string => {
            try {
              const raw = localStorage.getItem(`floorplanner:${getFloorplannerStorageNamespace()}:manifest`)
              if (raw) {
                const m = JSON.parse(raw)
                const active = m?.layouts?.find((l: { id: string; name: string }) => l.id === m.activeLayoutId)
                if (active?.name) return active.name
              }
            } catch { /* ignore */ }
            return 'floorplan'
          })()
        : 'floorplan'
      saveToFileLib(slice, title || fallbackName)
      set(draft => {
        draft.lastFileSaveAt = new Date().toISOString()
        draft.lastFileSyncHash = createDocumentHash(slice)

      })
    },

    async loadLayoutFromFile(file) {
      const generation = get().documentGeneration
      const text = await file.text()
      if (generation !== get().documentGeneration) return 'The active show changed. Reopen the backup.'
      let slice: ReturnType<typeof parseFilePayload>
      try {
        slice = parseFilePayload(text)
      } catch (err) {
        return err instanceof Error ? err.message : 'Failed to load file.'
      }
      detachActiveLayout()
      set(state => {
        applyDocumentSliceToState(state, slice)
        state.currentDocumentHash = createDocumentHash(slice)
        state.activeDocumentSource = 'file'
        state.activeDocumentLabel = file.name.replace(/\.json$/i, '')
        state.lastFileSaveAt = new Date().toISOString()
        state.lastFileSyncHash = state.currentDocumentHash
        state.lastCloudSyncHash = null
        state.activeCloudLayoutId = null
        state.activeCloudLayoutName = null
        state.activeCloudLayoutRevision = null
      })
      return null
    },

    loadDocumentSlice(slice, options) {
      detachActiveLayout()
      const hash = createDocumentHash(slice)
      set(state => {
        applyDocumentSliceToState(state, slice)
        state.currentDocumentHash = hash
        state.activeDocumentSource = options?.source ?? 'browser'
        state.activeDocumentLabel = options?.label ?? null
        state.lastCloudSyncHash = options?.source === 'cloud' ? hash : null
        state.lastFileSyncHash = options?.source === 'file' ? hash : null
        if (options?.source === 'cloud') {
          state.lastCloudSaveAt = new Date().toISOString()
        }
        if (options?.source === 'file') {
          state.lastFileSaveAt = new Date().toISOString()
        }
        state.activeCloudLayoutId = options?.cloudLayout?.id ?? null
        state.activeCloudLayoutName = options?.cloudLayout?.name ?? null
        state.activeCloudLayoutRevision = options?.cloudLayout?.revision ?? null
      })
    },

    setActiveCloudLayout(layout) {
      set(state => {
        state.activeCloudLayoutId = layout?.id ?? null
        state.activeCloudLayoutName = layout?.name ?? null
        state.activeCloudLayoutRevision = layout?.revision ?? null
      })
    },

    markCloudSaved(layout) {
      set(state => {
        state.activeCloudLayoutId = layout.id
        state.activeCloudLayoutName = layout.name
        state.activeCloudLayoutRevision = layout.revision ?? null
        state.activeDocumentSource = 'cloud'
        state.activeDocumentLabel = layout.name
        state.lastCloudSaveAt = layout.savedAt ?? new Date().toISOString()
        state.lastCloudSyncHash = layout.savedHash ?? state.currentDocumentHash
      })
    },

    switchToLayout(layoutId) {
      const slice = loadLayout(layoutId)
      if (!slice) return false
      const activeLayout = getActiveLayoutEntry()
      const hash = createDocumentHash(slice)
      set(state => {
        applyDocumentSliceToState(state, slice)
        state.currentDocumentHash = hash
        state.activeDocumentSource = 'browser'
        state.activeDocumentLabel = activeLayout?.name ?? null
        state.lastLocalSaveAt = activeLayout?.savedAt ?? new Date().toISOString()
        state.lastCloudSyncHash = null
        state.lastFileSyncHash = null
        state.activeCloudLayoutId = null
        state.activeCloudLayoutName = null
        state.activeCloudLayoutRevision = null
      })
      restoreImages(slice)
      return true
    },
  })),
)

// ─────────────────────────────────────────────────────────────────────────────
// AUTO-SAVE — debounced write to localStorage on every state change
// ─────────────────────────────────────────────────────────────────────────────

let _saveTimer: ReturnType<typeof setTimeout> | null = null
let _savedClearTimer: ReturnType<typeof setTimeout> | null = null

// React navigation can reuse this store. Flush the previous draft under its
// original owner and invalidate pending reads before changing runtime settings.
export function prepareDraftScope(namespace: string) {
  if (namespace === getFloorplannerStorageNamespace()) return
  const state = useEditorStore.getState()
  if (_saveTimer) {
    clearTimeout(_saveTimer)
    _saveTimer = null
    if (state.hasHydratedFromStorage) saveToLocalStorage(extractDocumentSlice(state))
  }
  if (_savedClearTimer) clearTimeout(_savedClearTimer)
  useEditorStore.setState({
    ...useEditorStore.getInitialState(), documentGeneration: state.documentGeneration + 1,
  }, true)
}

export async function forgetDeviceWorkspace() {
  const namespace = getFloorplannerStorageNamespace()
  if (_saveTimer) clearTimeout(_saveTimer)
  if (_savedClearTimer) clearTimeout(_savedClearTimer)
  _saveTimer = null
  _savedClearTimer = null
  const generation = useEditorStore.getState().documentGeneration
  const cleared = clearAllLayouts()
  useEditorStore.setState({
    ...useEditorStore.getInitialState(), documentGeneration: generation + 1,
    hasHydratedFromStorage: false,
  }, true)
  await Promise.all([
    cleared,
    versions('clear'),
    typeof indexedDB !== 'undefined' ? planDraft('clear-workspace', namespace) : undefined,
  ])
}

function restoreImages(slice: DocumentSlice) {
  const { documentGeneration, backgroundImages } = useEditorStore.getState()
  void restoreBackgroundImagePayloads(slice).then(restored => {
    const current = useEditorStore.getState()
    if (current.documentGeneration !== documentGeneration || current.backgroundImages !== backgroundImages) return
    useEditorStore.setState({ backgroundImages: restored.backgroundImages })
  })
}

useEditorStore.subscribe((state, prev) => {
  if (!state.hasHydratedFromStorage) return
  if (state.activeCloudLayoutId !== prev.activeCloudLayoutId || state.activeCloudLayoutRevision !== prev.activeCloudLayoutRevision || state.lastCloudSyncHash !== prev.lastCloudSyncHash) {
    writeCloudSaveLink(state.activeCloudLayoutId ? { id: state.activeCloudLayoutId, name: state.activeCloudLayoutName ?? state.settings.eventName, revision: state.activeCloudLayoutRevision, hash: state.lastCloudSyncHash } : null)
  }
  // Only react when document data changes — not when saveStatus/saveError update.
  // With immer, unchanged sub-trees keep their reference, so identity checks work.
  const docChanged =
    state.tables          !== prev.tables          ||
    state.rows            !== prev.rows            ||
    state.sections        !== prev.sections        ||
    state.vendors         !== prev.vendors         ||
    state.vendorAssignments !== prev.vendorAssignments ||
    state.room            !== prev.room            ||
    state.doors           !== prev.doors           ||
    state.measurements !== prev.measurements ||
    state.backgroundImages !== prev.backgroundImages ||
    state.settings        !== prev.settings
  if (!docChanged) return

  const nextHash = createDocumentHash(extractDocumentSlice(state))
  if (_saveTimer) clearTimeout(_saveTimer)
  useEditorStore.setState({ saveStatus: 'saving', saveError: null, currentDocumentHash: nextHash })
  _saveTimer = setTimeout(() => {
    _saveTimer = null
    const err = saveToLocalStorage(extractDocumentSlice(state))
    if (err) {
      useEditorStore.setState({ saveStatus: 'error', saveError: err })
    } else {
      useEditorStore.setState({
        saveStatus: 'saved',
        saveError: null,
        lastLocalSaveAt: new Date().toISOString(),
      })
      if (_savedClearTimer) clearTimeout(_savedClearTimer)
      _savedClearTimer = setTimeout(() => {
        useEditorStore.setState({ saveStatus: 'idle' })
      }, 2000)
    }
  }, 500)
})

// ─────────────────────────────────────────────────────────────────────────────
// SELECTORS
// Kept separate so components subscribe only to what they need.
// ─────────────────────────────────────────────────────────────────────────────

export const selectTables    = (s: EditorState) => s.tables
// CAUTION: this selector creates a new array on every call.
// Only use it with useShallow() or inside event/effect handlers — never as a
// bare useEditorStore(selectTableList) subscription, or you will get an
// infinite render loop via useSyncExternalStore snapshot tearing.
export const selectTableList = (s: EditorState) => Object.values(s.tables)
export const selectSettings  = (s: EditorState) => s.settings
export const selectHistory   = (s: EditorState) => s.history
export const selectSelectedIds = (s: EditorState) => s.selectedIds
export const selectActiveTool  = (s: EditorState) => s.activeTool
export const selectRows      = (s: EditorState) => s.rows
export const selectSections  = (s: EditorState) => s.sections
export const selectVendors  = (s: EditorState) => s.vendors
export const selectActiveVendorId = (s: EditorState) => s.activeVendorId
export const selectHoveredVendorId = (s: EditorState) => s.hoveredVendorId
export const selectVendorAssignments = (s: EditorState) => s.vendorAssignments
export const selectRoom      = (s: EditorState) => s.room
export const selectActiveRoomId = (s: EditorState) => s.activeRoomId
export const selectDoors     = (s: EditorState) => s.doors
export const selectSelectedDoorId = (s: EditorState) => s.selectedDoorId
export const selectSelectedSegmentId = (s: EditorState) => s.selectedSegmentId
// CAUTION: this selector creates a new array on every call.
// Only use it with useShallow() or inside event/effect handlers — never as a
// bare useEditorStore(selectDoorList) subscription, or you will get an
// infinite render loop via useSyncExternalStore snapshot tearing.
export const selectDoorList  = (s: EditorState) => Object.values(s.doors)
export const selectBackgroundImages = (s: EditorState) => s.backgroundImages
export const selectCanUndo = (s: EditorState) => s.history.past.length > 0
export const selectCanRedo = (s: EditorState) => s.history.future.length > 0
export const selectCollapsedPanels = (s: EditorState) => s.collapsedPanels
export const selectGridVisible = (s: EditorState) => s.gridVisible
export const selectShowMode = (s: EditorState) => s.showMode
export const selectShowCaseHighlights = (s: EditorState) => s.showCaseHighlights
export const selectShowSectionColors = (s: EditorState) => s.showSectionColors
export const selectShowInventoryKey = (s: EditorState) => s.showInventoryKey
export const selectReviewUnassignedTables = (s: EditorState) => s.reviewUnassignedTables

/** Derives the RowId when all selected tables share the same row, else null. */
export const selectSelectedRowId = (s: EditorState): RowId | null => {
  if (s.selectedIds.size === 0) return null
  let rowId: RowId | null = null
  for (const id of s.selectedIds) {
    const t = s.tables[id]
    if (!t || !t.rowId) return null
    if (rowId === null) rowId = t.rowId
    else if (t.rowId !== rowId) return null
  }
  return rowId
}

// Derived: reverse lookup from TableId → VendorAssignment
let _prevAssignmentsRef: Record<string, VendorAssignment> | null = null
let _cachedAssignmentMap: Map<string, VendorAssignment> = new Map()

export const selectAssignmentMap = (s: EditorState): Map<string, VendorAssignment> => {
  if (s.vendorAssignments === _prevAssignmentsRef) return _cachedAssignmentMap
  _prevAssignmentsRef = s.vendorAssignments
  const map = new Map<string, VendorAssignment>()
  for (const a of Object.values(s.vendorAssignments)) {
    map.set(a.tableId, a)
  }
  _cachedAssignmentMap = map
  return map
}

// Derived: set of table IDs that share a label with another table.
// Recomputed when tables record reference changes (every mutation).
// O(n) and table count target is 300-500, so no memoization needed.
let _prevTablesRef: Record<string, TableObject> | null = null
let _cachedDuplicateIds: Set<string> = new Set()

export const selectDuplicateTableIds = (s: EditorState): Set<string> => {
  if (s.tables === _prevTablesRef) return _cachedDuplicateIds
  _prevTablesRef = s.tables

  const labelMap = new Map<string, string[]>()
  for (const t of Object.values(s.tables)) {
    const existing = labelMap.get(t.label)
    if (existing) existing.push(t.id)
    else labelMap.set(t.label, [t.id])
  }

  const ids = new Set<string>()
  for (const group of labelMap.values()) {
    if (group.length >= 2) {
      for (const id of group) ids.add(id)
    }
  }
  _cachedDuplicateIds = ids
  return ids
}
