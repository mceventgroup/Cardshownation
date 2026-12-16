'use client'

// ─────────────────────────────────────────────────────────────────────────────
// SECTIONS PANEL
//
// Right-side panel for managing sections and assigning tables.
// When tables are selected, large colored assign buttons appear at the top.
// Click section name to bulk-select all its tables.
// Double-click section name to rename.
// ─────────────────────────────────────────────────────────────────────────────

import { useEffect, useState } from 'react'
import { useEditorStore, selectSections, selectSelectedIds } from '@floorplanner/store/index'
import { SECTION_COLORS } from '@floorplanner/lib/defaults'
import { createSectionId } from '@floorplanner/lib/id'
import { getNextSectionName, type TableNumberingDirection } from '@floorplanner/domain/room-numbering'
import NumberingPreview, { NUMBERING_DIRECTION_LABELS, numberingHint } from './NumberingPreview'
import type { Section, SectionId, TableId } from '@floorplanner/domain/types'

export default function SectionsPanel() {
  const fieldClassName =
    'bg-white text-slate-900 placeholder:text-slate-400'
  const sections     = useEditorStore(selectSections)
  const selectedIds  = useEditorStore(selectSelectedIds)
  const dispatch     = useEditorStore(s => s.dispatch)
  const selectBySec  = useEditorStore(s => s.selectBySection)
  const tables       = useEditorStore(s => s.tables)
  const numberingLocked = useEditorStore(s => s.settings.numberingLocked ?? false)
  const documentGeneration = useEditorStore(s => s.documentGeneration)
  const [preview, setPreview] = useState<{ sectionId: SectionId | null; direction: TableNumberingDirection } | null>(null)
  const savedDirection = useEditorStore(s => s.settings.numberingDirection ?? 'cw')

  const [editingId, setEditingId]    = useState<string | null>(null)
  const [editName, setEditName]      = useState('')
  const [numberingDirection, setNumberingDirection] = useState<TableNumberingDirection>(savedDirection)

  useEffect(() => { setNumberingDirection(savedDirection); setPreview(null) }, [documentGeneration, savedDirection])

  const sectionList = Object.values(sections).sort((a, b) => a.order - b.order)
  const hasSelection = selectedIds.size > 0

  function handleCreate() {
    const order = Math.max(-1, ...sectionList.map(section => section.order)) + 1
    const color = SECTION_COLORS[order % SECTION_COLORS.length]
    const section: Section = {
      id: createSectionId(),
      name: getNextSectionName(sections),
      color,
      order,
    }
    dispatch({ type: 'CREATE_SECTION', section, timestamp: Date.now() })
  }

  function handleDelete(section: Section) {
    const affectedTableIds: TableId[] = []
    for (const t of Object.values(tables)) {
      if (t.sectionId === section.id) affectedTableIds.push(t.id)
    }
    dispatch({
      type: 'DELETE_SECTION',
      section,
      affectedTableIds,
      timestamp: Date.now(),
    })
  }

  function handleRename(sectionId: SectionId) {
    if (!editName.trim()) return
    dispatch({
      type: 'UPDATE_SECTION',
      sectionId,
      prev: { name: sections[sectionId]?.name },
      next: { name: editName.trim() },
      timestamp: Date.now(),
    })
    setEditingId(null)
  }

  function handleColorChange(sectionId: SectionId, nextColor: string) {
    const current = sections[sectionId]
    if (!current || current.color === nextColor) return
    dispatch({
      type: 'UPDATE_SECTION',
      sectionId,
      prev: { color: current.color },
      next: { color: nextColor },
      timestamp: Date.now(),
    })
  }

  function handleAssign(sectionId: SectionId | null) {
    if (selectedIds.size === 0) return
    const tableIds = [...selectedIds] as TableId[]
    const prevSectionIds = tableIds.map(id => tables[id]?.sectionId ?? null)
    dispatch({
      type: 'ASSIGN_TO_SECTION',
      tableIds,
      prevSectionIds,
      nextSectionId: sectionId,
      timestamp: Date.now(),
    })
  }

  function countTablesInSection(sectionId: SectionId): number {
    let count = 0
    for (const t of Object.values(tables)) {
      if (t.sectionId === sectionId) count++
    }
    return count
  }

  function handleRenumberSection(sectionId: SectionId) {
    setPreview({ sectionId, direction: sections[sectionId]?.numberingDirection ?? savedDirection })
  }

  function handleRenumberAll() {
    setPreview({ sectionId: null, direction: numberingDirection })
  }

  return (
    <div className="text-sm">
      {preview && <NumberingPreview key={documentGeneration} sectionId={preview.sectionId} initialDirection={preview.direction} onClose={() => setPreview(null)} />}
      <div className="px-3 py-3 border-b border-gray-100 bg-white">
        <label className="mb-3 flex items-start gap-2 rounded-md border p-2">
          <input type="checkbox" checked={numberingLocked} onChange={event => dispatch({ type: 'UPDATE_SETTINGS', prev: { numberingLocked }, next: { numberingLocked: event.target.checked }, timestamp: Date.now() })} className="mt-0.5" />
          <span><span className="block text-xs font-semibold">Lock table numbers</span><span className="block text-xs text-gray-500">Keep existing IDs when moving tables or changing sections. New tables receive unused numbers.</span></span>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-gray-600">Numbering Direction</span>
          <select
            value={numberingDirection}
            onChange={e => setNumberingDirection(e.target.value as TableNumberingDirection)}
            className={`w-full rounded-md border border-gray-300 px-2 py-1.5 text-xs ${fieldClassName}`}
          >
            <option value="perimeter-snake">{NUMBERING_DIRECTION_LABELS['perimeter-snake']}</option>
            <option value="snake">{NUMBERING_DIRECTION_LABELS.snake}</option>
            <option value="ltr">Left to Right</option>
            <option value="rtl">Right to Left</option>
            <option value="ttb">Top to Bottom</option>
            <option value="btt">Bottom to Top</option>
            <option value="cw">Clockwise · Outside to Inside</option>
            <option value="ccw">Counter Clockwise · Outside to Inside</option>
          </select>
        </label>
        <p className="mt-2 text-xs text-gray-500">
          {numberingHint(numberingDirection)}{' '}
          Each section starts at 01.
        </p>
        <button
          onClick={handleRenumberAll}
          className="mt-2 w-full rounded-md border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200"
        >
          Preview All Sections
        </button>
      </div>

      {/* ── Assign buttons — shown when tables are selected ────────────── */}
      {hasSelection && sectionList.length > 0 && (
        <div className="px-3 py-3 border-b border-gray-100 bg-blue-50/50">
          <p className="text-xs text-gray-500 mb-2 font-medium">
            Assign {selectedIds.size} selected table{selectedIds.size !== 1 ? 's' : ''} to:
          </p>
          <div className="space-y-1.5">
            {sectionList.map(s => (
              <button
                key={s.id}
                onClick={() => handleAssign(s.id)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-white font-medium text-sm hover:opacity-90 active:opacity-80 transition-opacity shadow-sm"
                style={{ backgroundColor: s.color }}
              >
                <span className="truncate">{s.name}</span>
                <span className="ml-auto text-xs opacity-80">
                  ({countTablesInSection(s.id)})
                </span>
              </button>
            ))}
            <button
              onClick={() => handleAssign(null)}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-md font-medium text-sm border-2 border-dashed border-gray-300 text-gray-500 hover:bg-gray-100 active:bg-gray-200 transition-colors"
            >
              Unassign
            </button>
          </div>
        </div>
      )}

      {/* ── Section list ──────────────────────────────────────────────── */}
      <div className="px-3 py-2 max-h-60 overflow-y-auto">
        {sectionList.length === 0 && (
          <p className="text-xs text-gray-400 py-2 text-center">No sections yet</p>
        )}

        <div className="space-y-0.5">
          {sectionList.map(s => {
            const tableCount = countTablesInSection(s.id)
            return (
              <div
                key={s.id}
                className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-gray-50 group"
              >
                {/* Color swatch */}
                <label className="shrink-0 cursor-pointer" title={`Change color for ${s.name}`}>
                  <input
                    type="color"
                    value={s.color}
                    onChange={e => handleColorChange(s.id, e.target.value)}
                    className="sr-only"
                    aria-label={`Change color for ${s.name}`}
                  />
                  <span
                    className="block h-4 w-4 rounded border border-black/10"
                    style={{ backgroundColor: s.color }}
                  />
                </label>

                {/* Name (editable on double-click) */}
                {editingId === s.id ? (
                  <input
                    autoFocus
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleRename(s.id)
                      if (e.key === 'Escape') setEditingId(null)
                    }}
                    onBlur={() => handleRename(s.id)}
                    className={`flex-1 min-w-0 px-1.5 py-0.5 border border-blue-400 rounded text-xs focus:outline-none focus:ring-1 focus:ring-blue-300 ${fieldClassName}`}
                  />
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <div className="min-w-0 flex-1">
                    <button
                      className="min-w-0 flex-1 text-left text-xs text-gray-700 truncate hover:text-blue-600"
                      onClick={() => selectBySec(s.id)}
                      onDoubleClick={() => {
                        setEditingId(s.id)
                        setEditName(s.name)
                      }}
                      title="Click: select all · Double-click: rename"
                    >
                      {s.name}
                      <span className="text-gray-400 ml-1">({tableCount})</span>
                    </button>
                    <p className="text-[10px] text-slate-500" aria-label={`Saved numbering for ${s.name}`}>
                      {NUMBERING_DIRECTION_LABELS[s.numberingDirection ?? savedDirection]}
                      {s.numberingStartTableId && tables[s.numberingStartTableId]?.sectionId === s.id ? ` · Start: ${tables[s.numberingStartTableId].displayId}` : ' · Automatic start'}
                      {numberingLocked ? ' · Locked' : ''}
                    </p>
                    </div>
                    <button
                      onClick={() => handleRenumberSection(s.id)}
                      className="shrink-0 rounded border border-slate-300 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100"
                      title={`Preview numbering for ${s.name}`}
                    >
                      Preview
                    </button>
                  </div>
                )}

                {/* Delete */}
                <button
                  onClick={() => handleDelete(s)}
                  title={`Delete ${s.name}`}
                  className="text-gray-300 hover:text-red-500 text-base leading-none px-1 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  &times;
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── New section button ────────────────────────────────────────── */}
      <div className="px-3 pb-3 pt-1">
        <button
          onClick={handleCreate}
          className="w-full px-3 py-2 bg-gray-100 hover:bg-gray-200 active:bg-gray-300 rounded-md text-xs font-medium text-gray-700 transition-colors"
        >
          + New Section
        </button>
      </div>
    </div>
  )
}
