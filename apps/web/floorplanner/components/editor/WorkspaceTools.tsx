'use client'

import { useMemo, useState } from 'react'
import { planningColors } from '../../domain/registration-planning'
import { Download, Armchair, Grid2X2, Hand, Hash, Keyboard, Lock, LockOpen, MousePointer2, Pencil, Plus, Rows3, Ruler, Scan, X } from 'lucide-react'
import { useEditorStore, selectSelectedRowId, type ActiveTool, type WorkspacePanel, type WorkspaceTab } from '@floorplanner/store/index'
import { CATEGORY_MAP_KEY, isCategoryView } from '@floorplanner/lib/inventory-categories'
import { downloadStaffRoster, vendorReports } from '@floorplanner/domain/vendor-converter'
import { vendorDisplayName } from '@floorplanner/lib/vendor-resolution'
import { holdReasons, type TableHold, type VendorId } from '@floorplanner/domain/types'
import TableBuilderPanel from './TableBuilderPanel'
import RowBuilderPanel from './RowBuilderPanel'
import TablePropertiesPanel from './TablePropertiesPanel'
import BulkTableEditPanel from './BulkTableEditPanel'
import RowEditPanel from './RowEditPanel'
import MeasurementPanel from './MeasurementPanel'
import NumberingPanel from './NumberingPanel'
import RoomPanel from './RoomPanel'
import DoorsPanel from './DoorsPanel'
import SectionsPanel from './SectionsPanel'
import BackgroundImagePanel from './BackgroundImagePanel'
import CaseRentalsPanel from './CaseRentalsPanel'
import SettingsPanel from './SettingsPanel'
import ShowDesk from './ShowDesk'
import WarningsPanel from './WarningsPanel'
import VendorRosterPanel, { type VendorFilter } from './VendorRosterPanel'
import VendorQuickAdd from './VendorQuickAdd'

const tabs: Record<WorkspaceTab, string> = { venue: 'Venue', tables: 'Tables', vendors: 'Vendors', desk: 'Show desk', review: 'Review' }
const panels: Record<WorkspacePanel, string> = {
  room: 'Room', doors: 'Doors', zones: 'Zones', plan: 'Plan', settings: 'Settings',
  edit: 'Edit selection', numbering: 'Numbering', measure: 'Measure',
  roster: 'Vendor roster', cases: 'Case rentals', desk: 'Show desk', checks: 'Layout checks',
}
const control = 'inline-flex min-h-9 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-transparent px-2 text-xs sm:gap-1.5 sm:text-[13px] font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:border-blue-200 aria-pressed:bg-blue-50 aria-pressed:text-blue-700 aria-expanded:border-blue-200 aria-expanded:bg-blue-50 aria-expanded:text-blue-700 2xl:px-3'

export function WorkspaceTabs({ onShortcuts }: { onShortcuts: () => void }) {
  const tab = useEditorStore(s => s.workspaceTab)
  const change = useEditorStore(s => s.setWorkspaceTab)
  return (
    <nav aria-label="Floor planner tasks" className="order-last flex w-full self-stretch md:order-none md:w-auto">
      {(Object.keys(tabs) as WorkspaceTab[]).map(key => (
        <button key={key} aria-label={tabs[key]} aria-current={key === tab ? 'page' : undefined} onClick={() => change(key)}
          className={`min-h-10 flex-1 whitespace-nowrap border-b-[3px] px-1 pt-0.5 text-xs font-semibold sm:px-2 sm:text-[13px] xl:px-3 ${key === tab ? 'border-cyan-300 bg-slate-800 text-white' : 'border-transparent text-slate-300 hover:bg-slate-800 hover:text-white'}`}>
          {key === 'desk' ? <><span className="hidden sm:inline">Show </span>Desk</> : tabs[key]}
        </button>
      ))}
      <button type="button" onClick={onShortcuts} aria-label="Keyboard shortcuts" aria-haspopup="dialog"
        aria-keyshortcuts="Shift+/" title="Keyboard shortcuts (?)"
        className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 px-2 text-[13px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white lg:px-3">
        <Keyboard size={18} aria-hidden />
        <span className="hidden lg:inline">Shortcuts</span>
      </button>
    </nav>
  )
}

function Tool({ tool, label, shortcut, icon: Icon }: { tool: ActiveTool; label: string; shortcut: string; icon: typeof Hand }) {
  const active = useEditorStore(s => s.activeTool === tool && !s.activeVendorId)
  const setTool = useEditorStore(s => s.setActiveTool)
  const placing = tool === 'place-table' || tool === 'place-row'
  return (
    <button type="button" aria-label={label} title={label + ' (' + shortcut + ')'} aria-pressed={active}
      onClick={() => setTool(active ? 'select' : tool)}
      className={control + (placing ? ' shadow-sm ring-1 ring-inset ring-slate-200' : '')}>
      <Icon size={16} aria-hidden />
      <span className={tool === 'select' || tool === 'hand' ? 'hidden sm:inline' : ''}>{label}</span>
    </button>
  )
}

function PanelButton({ name, children }: { name: WorkspacePanel; children?: React.ReactNode }) {
  const expanded = useEditorStore(s => s.workspacePanel === name)
  const change = useEditorStore(s => s.setWorkspacePanel)
  return (
    <button type="button" className={control} aria-controls="workspace-panel" aria-expanded={expanded}
      onClick={() => change(expanded ? null : name)}>
      {children ?? panels[name]}
    </button>
  )
}

function ClearAssignmentTools() {
  const active = useEditorStore(s => s.activeTool === 'box-select-vendors')
  const setTool = useEditorStore(s => s.setActiveTool)
  const clearAssignments = useEditorStore(s => s.clearSelectedVendorAssignments)
  const count = useEditorStore(s => Object.values(s.vendorAssignments).filter(a =>
    s.selectedIds.has(a.tableId) && s.tables[a.tableId] && !s.vendors[a.vendorId]?.locked).length)
  const lockedCount = useEditorStore(s => Object.values(s.vendorAssignments).filter(a =>
    s.selectedIds.has(a.tableId) && s.tables[a.tableId] && s.vendors[a.vendorId]?.locked).length)
  return <>
    <button type="button" className={control} aria-pressed={active}
      onClick={() => setTool(active ? 'select' : 'box-select-vendors')}>
      <Scan size={16} aria-hidden />{active ? 'Exit vendor box select' : 'Box select vendors'}
    </button>
    {active && <>
      <button type="button" onClick={clearAssignments} disabled={count === 0}
        title="Clear assignments only (Delete); keep tables and vendor bookings"
        className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50">
        Clear selected assignments ({count})
      </button>
      {lockedCount > 0 && <span role="status" className="text-xs font-medium text-slate-600">{lockedCount} locked — kept</span>}
    </>}
  </>
}

function VendorCsvButton() {
  const empty = useEditorStore(s => Object.keys(s.vendors).length === 0)
  return (
    <button type="button" className={control + ' disabled:opacity-50'} disabled={empty}
      title="All vendors, including unassigned bookings, private contact details and payments"
      onClick={() => {
        const { tables, vendors, vendorAssignments } = useEditorStore.getState()
        downloadStaffRoster(vendorReports(tables, vendors, vendorAssignments))
      }}>
      <Download size={16} aria-hidden />Export vendor CSV
    </button>
  )
}

function AssignmentTools() {
  const visible = useEditorStore(s => s.workspacePanel === 'roster')
  const active = useEditorStore(s => s.activeVendorId)
  const reviewingVendor = useEditorStore(s => s.reviewingVendor)
  const setActive = useEditorStore(s => s.setActiveVendor)
  const vendors = useEditorStore(s => s.vendors)
  const list = useMemo(() => Object.values(vendors).sort((a, b) => vendorDisplayName(a).localeCompare(vendorDisplayName(b))), [vendors])
  return <>
    <button type="button" className={control} onClick={() => window.dispatchEvent(new Event('floorplanner:open-vendor-import'))}>
      <Plus size={16} aria-hidden />Import vendors
    </button>
    <VendorCsvButton />
    <PanelButton name="roster">{visible ? 'Focus map' : 'Show vendor filters'}</PanelButton>
    {!visible && list.length > 0 && (
      <select aria-label="Vendor to assign" value={active ?? ''} onChange={e => setActive((e.target.value || null) as VendorId | null)}
        className="h-9 max-w-48 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800">
        <option value="">Choose a vendor</option>
        {list.map(vendor => <option key={vendor.id} value={vendor.id}>{vendorDisplayName(vendor)}</option>)}
      </select>
    )}
    {active && !visible && reviewingVendor && !vendors[active]?.locked &&
      <button className={control} onClick={() => setActive(active, 'assign')}>Edit assignments</button>}
    {active && !visible && <button className={control} onClick={() => setActive(null)}>Done</button>}
    <PanelButton name="cases"><Armchair size={16} aria-hidden />Case rentals</PanelButton>
  </>
}

function PlacementOptions() {
  const row = useEditorStore(s => s.activeTool === 'place-row')
  const repeat = useEditorStore(s => s.repeatPlacement)
  const setRepeat = useEditorStore(s => s.setRepeatPlacement)
  const setTool = useEditorStore(s => s.setActiveTool)
  const [expanded, setExpanded] = useState(true)
  return (
    <div className="fp-options flex max-h-[32dvh] flex-wrap items-center gap-x-4 gap-y-2 overflow-y-auto border-t border-blue-100 bg-blue-50 px-3 py-1.5 text-xs text-slate-800">
      <div className="flex w-full items-center justify-between gap-2 sm:w-auto">
        <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="min-h-9 font-semibold text-blue-800">
          {row ? 'Row' : 'Table'} options {expanded ? '▴' : '▾'}
        </button>
        <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 font-semibold">
          <input type="checkbox" checked={repeat} onChange={e => setRepeat(e.target.checked)} className="h-4 w-4 accent-blue-600" />
          Repeat
        </label>
        <button className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold hover:bg-blue-100" onClick={() => setTool('select')}>
          <X size={15} aria-hidden />{repeat ? 'Done' : 'Cancel'}
        </button>
      </div>
      <div className={expanded ? 'contents' : 'hidden'}>{row ? <RowBuilderPanel /> : <TableBuilderPanel />}</div>
    </div>
  )
}

export function WorkspaceTools({ selectionActions, historyActions }: { selectionActions: React.ReactNode; historyActions: React.ReactNode }) {
  const tab = useEditorStore(s => s.workspaceTab)
  const tool = useEditorStore(s => s.activeTool)
  const planning = useEditorStore(s=>s.planningMap)
  const deskOpen = useEditorStore(s => s.workspacePanel === 'desk')
  const categoryMap = useEditorStore(s => isCategoryView(s.showInventoryKey))
  const setInventory = useEditorStore(s => s.setShowInventoryKey)
  const roomLocked = useEditorStore(s => s.settings.roomLocked)
  const toggleRoomLock = useEditorStore(s => s.toggleRoomLock)
  const selected = useEditorStore(s => [...s.selectedIds].filter(id => s.tables[id]).length)
  const placing = tool === 'place-table' || tool === 'place-row'
  return (
    <div className="shrink-0 border-b border-slate-200 bg-white shadow-sm">
      <div role="toolbar" aria-label="Canvas navigation" className="flex flex-wrap items-center gap-0.5 px-1.5 py-1 sm:gap-1 sm:px-3 sm:py-1.5">
        <Tool tool="select" label="Select" shortcut="S" icon={MousePointer2} />
        <Tool tool="hand" label="Hand" shortcut="H" icon={Hand} />
        <button type="button" aria-pressed={roomLocked} aria-label="Lock room" aria-keyshortcuts="L"
          title={roomLocked ? 'Unlock room dragging (L)' : 'Keep rooms in place while moving tables (L)'}
          onClick={toggleRoomLock}
          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:border-blue-700 aria-pressed:bg-blue-700 aria-pressed:text-white sm:px-3 sm:text-[13px]">
          {roomLocked ? <Lock size={15} aria-hidden /> : <LockOpen size={15} aria-hidden />}
          {roomLocked ? 'Room locked' : 'Lock room'}
        </button>
        <span className="mx-1 h-5 border-l border-slate-200" />
        {tab === 'venue' && <>
          <PanelButton name="room" /><PanelButton name="doors" /><PanelButton name="zones" />
          <PanelButton name="plan" /><PanelButton name="settings" />
        </>}
        {tab === 'tables' && <>
          <Tool tool="place-table" label="Add table" shortcut="T" icon={Plus} />
          <Tool tool="place-row" label="Add row" shortcut="R" icon={Rows3} />
          <Tool tool="measure" label="Measure" shortcut="M" icon={Ruler} />
          <PanelButton name="numbering"><Hash size={16} aria-hidden />Numbering</PanelButton>
          {selected > 0 && !placing && <>
            <PanelButton name="edit"><Pencil size={15} aria-hidden />Edit {selected > 1 ? selected + ' tables' : 'table'}</PanelButton>
            {selectionActions}
          </>}
        </>}
        {tab === 'vendors' && <>
          <ClearAssignmentTools />
          {tool !== 'box-select-vendors' && <AssignmentTools />}
        </>}
        {tab === 'review' && <PanelButton name="checks"><Grid2X2 size={16} aria-hidden />Layout checks</PanelButton>}
        {(tab === 'vendors' || tab === 'review' || tab === 'desk' || planning) && <button className={control} aria-pressed={planning}
          onClick={()=>{
            if (categoryMap) setInventory(null)
            useEditorStore.setState({planningMap:!planning})
          }}>Planning map</button>}
        {tab === 'desk' && <>
          <PanelButton name="desk">{deskOpen ? 'Focus map' : 'Open desk'}</PanelButton>
          <VendorCsvButton />
        </>}
        {(categoryMap || tab === 'vendors' || tab === 'review' || tab === 'desk') &&
          <button type="button" className={control} aria-pressed={categoryMap}
            onClick={() => {
              useEditorStore.setState({planningMap:false})
              setInventory(categoryMap ? null : CATEGORY_MAP_KEY)
            }}>Category map</button>}
        {historyActions}
      </div>
      {planning && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t bg-slate-50 px-3 py-1.5 text-xs">
        <strong>Staff view</strong>
        {Object.entries(planningColors).map(([key,color])=><span className="inline-flex items-center gap-1.5" key={key}>
          <span className="size-3 rounded-sm border border-slate-400" style={{backgroundColor:color}}/>
          {{returning:'Returning',move:'Move requested',changed:'Booking changed',open:'Available',new:'New'}[key]}
        </span>)}
        <button className="ml-auto underline" onClick={()=>useEditorStore.setState({planningMap:false})}>Hide colors</button>
      </div>}
      {placing && <PlacementOptions key={tool} />}
    </div>
  )
}

function TableHolds() {
  const tables = useEditorStore(s => s.tables)
  const selected = useEditorStore(s => s.selectedIds)
  const assignments = useEditorStore(s => s.vendorAssignments)
  const dispatch = useEditorStore(s => s.dispatch)
  const occupied = new Set(Object.values(assignments).map(a => a.tableId))
  const free = [...selected].map(id => tables[id]).filter(t => t && !occupied.has(t.id))
  const count = free.filter(t => t.hold).length
  const [reason, setReason] = useState<TableHold>('Sponsor')
  if (!free.length) return null
  function change(after?: TableHold) {
    const changes = free.filter(t => after ? !t.hold : !!t.hold).map(t => ({id:t.id,before:t.hold,after}))
    if (changes.length) dispatch({type:'SET_TABLE_HOLD',changes,timestamp:Date.now()})
  }
  return <section aria-label="Table holds" className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950">
    <h3 className="font-semibold">Reserved tables</h3>
    {count > 0 && <p>{free.filter(t => t.hold).map(t => t.label + ' · ' + t.hold).join(', ')}</p>}
    {free.length > count && <div className="flex gap-2">
      <select aria-label="Reserve for" className="min-w-0 flex-1 rounded-lg border bg-white p-2" value={reason} onChange={e => setReason(e.target.value as TableHold)}>
        {holdReasons.map(r => <option key={r}>{r}</option>)}
      </select>
      <button className="rounded-lg bg-indigo-700 px-3 py-2 font-semibold text-white" onClick={() => change(reason)}>Hold {free.length-count} open</button>
    </div>}
    {count > 0 && <button className="rounded-lg border border-indigo-300 bg-white px-3 py-2 font-semibold" onClick={() => change()}>Release {count} held</button>}
    <p>Held tables stay off the available list until released. Assigned tables stay unchanged.</p>
  </section>
}

function SelectionPanel() {
  const count = useEditorStore(s => [...s.selectedIds].filter(id => s.tables[id]).length)
  const rowId = useEditorStore(selectSelectedRowId)
  if (!count) return <p className="p-3 text-sm text-slate-600">Select a table on the map to edit it.</p>
  return (
    <div className="space-y-3 p-3">
      <TableHolds />
      {count > 1 ? <BulkTableEditPanel /> : <TablePropertiesPanel />}
      {rowId && <RowEditPanel rowId={rowId} />}
    </div>
  )
}

function Roster() {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<VendorFilter>('all')
  const clearVendors = useEditorStore(s => s.clearVendors)
  return <>
    <VendorRosterPanel compact search={search} onSearchChange={setSearch} filter={filter} onFilterChange={setFilter} />
    <details className="shrink-0 border-t border-slate-200 bg-white">
      <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-700">Add vendor</summary>
      <VendorQuickAdd />
      <div className="space-y-3 p-3">
        <button onClick={() => { if (window.confirm('Remove all vendors and clear all vendor-to-table assignments?')) clearVendors() }}
          className="w-full rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700">Clear all vendors</button>
      </div>
    </details>
  </>
}

export function WorkspaceInspector() {
  const panel = useEditorStore(s => s.workspacePanel)
  const setPanel = useEditorStore(s => s.setWorkspacePanel)
  const tool = useEditorStore(s => s.activeTool)
  const usingMap = tool !== 'select' && tool !== 'hand'
  const generation = useEditorStore(s => s.documentGeneration)
  const desk = panel === 'desk'
  const width = desk ? 'md:w-[min(46vw,560px)]' : 'md:w-[310px] lg:w-[340px]'
  return (
    <aside id="workspace-panel" aria-label={panel ? panels[panel] : undefined}
      className={panel ? `absolute bottom-0 left-0 z-30 flex shrink-0 flex-col border-r border-slate-200 bg-white shadow-xl md:static md:z-auto md:h-full md:shadow-none ${width} ${usingMap ? 'h-1/3 w-full' : desk ? 'top-0 w-full' : 'top-0 w-[min(100%,340px)]'}` : 'hidden'}>
      {!desk && <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1">
        <h2 className="text-sm font-semibold text-slate-900">{panel === 'roster' ? 'Assignments' : panel && panels[panel]}</h2>
        <button aria-label="Close panel" className={control} onClick={() => setPanel(null)}><X size={17} aria-hidden /></button>
      </div>}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        {desk && <ShowDesk key={generation} close={() => setPanel(null)} />}
        <div className={panel === 'roster' ? 'flex h-full flex-col' : 'hidden'}><Roster key={generation} /></div>
        {panel === 'edit' && <SelectionPanel />}
        {panel === 'measure' && <MeasurementPanel />}
        {panel === 'numbering' && <div className="p-3"><NumberingPanel /></div>}
        {panel === 'room' && <RoomPanel />}
        {panel === 'doors' && <DoorsPanel />}
        {panel === 'zones' && <SectionsPanel />}
        {panel === 'plan' && <div className="p-3"><BackgroundImagePanel /></div>}
        {panel === 'settings' && <SettingsPanel />}
        {panel === 'cases' && <CaseRentalsPanel />}
        {panel === 'checks' && <WarningsPanel />}
      </div>
    </aside>
  )
}
