'use client'

import { useMemo, useState } from 'react'
import { Armchair, Grid2X2, Hand, Hash, MousePointer2, Pencil, Plus, Rows3, Ruler, X } from 'lucide-react'
import { useEditorStore, selectSelectedRowId, type ActiveTool, type WorkspacePanel, type WorkspaceTab } from '@floorplanner/store/index'
import { vendorDisplayName } from '@floorplanner/lib/vendor-resolution'
import type { VendorId } from '@floorplanner/domain/types'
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
import WarningsPanel from './WarningsPanel'
import VendorRosterPanel, { type VendorFilter } from './VendorRosterPanel'
import VendorQuickAdd from './VendorQuickAdd'

const tabs: Record<WorkspaceTab, string> = { venue: 'Venue', tables: 'Tables', vendors: 'Vendors', review: 'Review' }
const panels: Record<WorkspacePanel, string> = {
  room: 'Room', doors: 'Doors', zones: 'Zones', plan: 'Plan', settings: 'Settings',
  edit: 'Edit selection', numbering: 'Numbering', measure: 'Measure',
  roster: 'Vendor roster', cases: 'Case rentals', checks: 'Layout checks',
}
const control = 'inline-flex min-h-9 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-transparent px-2 text-xs sm:gap-1.5 sm:text-[13px] font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:border-blue-200 aria-pressed:bg-blue-50 aria-pressed:text-blue-700 aria-expanded:border-blue-200 aria-expanded:bg-blue-50 aria-expanded:text-blue-700 sm:px-3'

export function WorkspaceTabs() {
  const tab = useEditorStore(s => s.workspaceTab)
  const change = useEditorStore(s => s.setWorkspaceTab)
  return (
    <nav aria-label="Floor planner tasks" className="order-last flex w-full self-stretch md:order-none md:w-auto">
      {(Object.keys(tabs) as WorkspaceTab[]).map(key => (
        <button key={key} aria-current={key === tab ? 'page' : undefined} onClick={() => change(key)}
          className={`min-h-10 flex-1 border-b-[3px] px-2 pt-0.5 text-[13px] font-semibold lg:px-4 ${key === tab ? 'border-cyan-300 bg-slate-800 text-white' : 'border-transparent text-slate-300 hover:bg-slate-800 hover:text-white'}`}>
          {tabs[key]}
        </button>
      ))}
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

function AssignmentTools() {
  const visible = useEditorStore(s => s.workspacePanel === 'roster')
  const active = useEditorStore(s => s.activeVendorId)
  const setActive = useEditorStore(s => s.setActiveVendor)
  const vendors = useEditorStore(s => s.vendors)
  const list = useMemo(() => Object.values(vendors).sort((a, b) => vendorDisplayName(a).localeCompare(vendorDisplayName(b))), [vendors])
  return <>
    <PanelButton name="roster">{visible ? 'Focus map' : 'Show vendor filters'}</PanelButton>
    {!visible && list.length > 0 && (
      <select aria-label="Vendor to assign" value={active ?? ''} onChange={e => setActive((e.target.value || null) as VendorId | null)}
        className="h-9 max-w-48 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-800">
        <option value="">Choose a vendor</option>
        {list.map(vendor => <option key={vendor.id} value={vendor.id}>{vendorDisplayName(vendor)}</option>)}
      </select>
    )}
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
  const selected = useEditorStore(s => [...s.selectedIds].filter(id => s.tables[id]).length)
  const placing = tool === 'place-table' || tool === 'place-row'
  return (
    <div className="shrink-0 border-b border-slate-200 bg-white shadow-sm">
      <div role="toolbar" aria-label="Canvas navigation" className="flex flex-wrap items-center gap-0.5 px-1.5 py-1 sm:gap-1 sm:px-3 sm:py-1.5">
        <Tool tool="select" label="Select" shortcut="S" icon={MousePointer2} />
        <Tool tool="hand" label="Hand" shortcut="H" icon={Hand} />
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
        {tab === 'vendors' && <AssignmentTools />}
        {tab === 'review' && <PanelButton name="checks"><Grid2X2 size={16} aria-hidden />Layout checks</PanelButton>}
        {historyActions}
      </div>
      {placing && <PlacementOptions key={tool} />}
    </div>
  )
}

function SelectionPanel() {
  const count = useEditorStore(s => [...s.selectedIds].filter(id => s.tables[id]).length)
  const rowId = useEditorStore(selectSelectedRowId)
  if (!count) return <p className="p-3 text-sm text-slate-600">Select a table on the map to edit it.</p>
  return (
    <div className="space-y-3 p-3">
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
      <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-700">Add or import vendors</summary>
      <VendorQuickAdd />
      <div className="space-y-3 p-3">
        <button onClick={() => window.dispatchEvent(new Event('floorplanner:open-vendor-import'))}
          className="w-full rounded-xl bg-slate-900 px-3 py-2.5 text-sm font-semibold text-white">Import vendor list</button>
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
  return (
    <aside id="workspace-panel" aria-label={panel ? panels[panel] : undefined}
      className={panel ? `absolute bottom-0 right-0 z-20 flex shrink-0 flex-col border-l border-slate-200 bg-white shadow-xl md:static md:z-auto md:h-full md:w-[310px] md:shadow-none lg:w-[340px] ${usingMap ? 'h-1/3 w-full' : 'top-0 w-[min(100%,340px)]'}` : 'hidden'}>
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1">
        <h2 className="text-sm font-semibold text-slate-900">{panel === 'roster' ? 'Assignments' : panel && panels[panel]}</h2>
        <button aria-label="Close panel" className={control} onClick={() => setPanel(null)}><X size={17} aria-hidden /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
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
