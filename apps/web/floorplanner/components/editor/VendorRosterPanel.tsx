'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  useEditorStore,
  selectActiveVendorId,
  selectAssignmentMap,
  selectSelectedIds,
  selectSettings,
  selectTables,
  selectVendorAssignments,
  selectVendors,
} from '@floorplanner/store/index'
import type { TableId, Vendor, VendorAssignment } from '@floorplanner/domain/types'
import { resolveVendorBuckets, vendorDisplayName } from '@floorplanner/lib/vendor-resolution'
import { inventoryGroups, rosterInventory, type InventoryFilter } from '@floorplanner/lib/show-inventory'
import { downloadCSV, vendorReports } from '@floorplanner/domain/vendor-converter'
import { autoAssignVendors } from '@floorplanner/domain/auto-assign'
import { createAssignmentId } from '@floorplanner/lib/id'
import { DRAFT_LAYOUT_ID } from '@floorplanner/lib/defaults'

export type VendorFilter = 'all' | 'open' | 'partial' | 'complete' | 'premium' | 'moves' | 'changed'
type VendorSortKey =
  | 'registered'
  | 'company'
  | 'email'
  | 'category'
  | 'paymentStatus'
  | 'notes'
  | 'premium'
  | 'cases'
  | 'need'
  | 'assigned'
  | 'open'
  | 'tables'
  | 'tableSize'
  | 'inventory'
type SortDirection = 'asc' | 'desc'
type ColumnKey = 'select' | Exclude<VendorSortKey, 'registered'> | 'delete'

interface VendorSummary {
  key: string
  vendor: Vendor | null
  company: string
  email: string
  category: string
  paymentStatus: string
  notes: string
  cases: number
  need: number
  assigned: number
  open: number
  tables: string[]
  tableSize: string
  inventory: string
  isPremium: boolean
}

interface VendorRosterPanelProps {
  search: string
  onSearchChange: (value: string) => void
  filter: VendorFilter
  onFilterChange: (value: VendorFilter) => void
  compact?: boolean
}

const DEFAULT_COLUMN_WIDTHS: Record<ColumnKey, number> = {
  select: 52,
  company: 220,
  email: 220,
  category: 160,
  paymentStatus: 140,
  notes: 240,
  premium: 72,
  cases: 72,
  need: 64,
  assigned: 72,
  open: 64,
  tables: 180,
  tableSize: 120,
  inventory: 180,
  delete: 72,
}

const MIN_COLUMN_WIDTHS: Record<ColumnKey, number> = {
  select: 44,
  company: 120,
  email: 140,
  category: 120,
  paymentStatus: 120,
  notes: 160,
  premium: 60,
  cases: 60,
  need: 44,
  assigned: 52,
  open: 44,
  tables: 90,
  tableSize: 84,
  inventory: 120,
  delete: 64,
}

const COLUMN_DEFS: Array<{ key: ColumnKey; label: string; align: 'text-left' | 'text-right'; sortable?: boolean }> = [
  { key: 'select', label: 'Select', align: 'text-left', sortable: false },
  { key: 'company', label: 'Company', align: 'text-left' },
  { key: 'email', label: 'Email', align: 'text-left' },
  { key: 'category', label: 'Category', align: 'text-left' },
  { key: 'paymentStatus', label: 'Payment', align: 'text-left' },
  { key: 'notes', label: 'Notes', align: 'text-left' },
  { key: 'premium', label: 'Premium', align: 'text-left' },
  { key: 'cases', label: 'Cases', align: 'text-left' },
  { key: 'need', label: 'Need', align: 'text-right' },
  { key: 'assigned', label: 'Assigned', align: 'text-right' },
  { key: 'open', label: 'Open', align: 'text-right' },
  { key: 'tables', label: 'Assigned Tables', align: 'text-left' },
  { key: 'tableSize', label: 'Table Size', align: 'text-left' },
  { key: 'inventory', label: 'Inventory', align: 'text-left' },
  { key: 'delete', label: 'Delete', align: 'text-left', sortable: false },
]

export const VENDOR_FILTERS: Array<{ id: VendorFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'partial', label: 'Partial' },
  { id: 'complete', label: 'Assigned' },
  { id: 'moves', label: 'Move requests' },
  { id: 'changed', label: 'Changed' },
  { id: 'premium', label: 'Premium' },
]

function compareText(a: string | null | undefined, b: string | null | undefined): number {
  return (a ?? '').localeCompare(b ?? '', undefined, { sensitivity: 'base' })
}

function compareVendors(a: Vendor, b: Vendor): number {
  const companyResult = compareText(a.companyName, b.companyName)
  if (companyResult !== 0) return companyResult

  const displayResult = vendorDisplayName(a).localeCompare(vendorDisplayName(b), undefined, { sensitivity: 'base' })
  if (displayResult !== 0) return displayResult

  return b.tablesNeeded - a.tablesNeeded
}

function abbreviateTablePrefix(value: string): string {
  return value
    .replace(/Main Room-/gi, 'MR-')
    .replace(/Main Room /gi, 'MR-')
    .replace(/Room /gi, 'R-')
}

function summarizeTableSizes(values: string[]): string {
  if (values.length === 0) return ''

  const unique = Array.from(new Set(values))
  if (unique.length === 1) return unique[0]
  if (unique.length === 2) return `${unique[0]} / ${unique[1]}`
  return `${unique[0]} +${unique.length - 1}`
}

export function compressTableLabels(labels: string[]): string {
  if (labels.length === 0) return ''

  const normalized = [...new Set(labels.map(label => label.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))

  const grouped = new Map<string, string[]>()
  const passthrough: string[] = []

  for (const label of normalized) {
    const match = label.match(/^(.*?)(\d+)$/)
    if (!match) {
      passthrough.push(abbreviateTablePrefix(label))
      continue
    }

    const prefix = abbreviateTablePrefix(match[1])
    const number = match[2]
    const existing = grouped.get(prefix)
    if (existing) existing.push(number)
    else grouped.set(prefix, [number])
  }

  const groupedLabels = Array.from(grouped.entries())
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map(([prefix, numbers]) => `${prefix}${numbers.join(',')}`)

  return [...groupedLabels, ...passthrough].join(', ')
}

function matchesFilter(summary: VendorSummary, filter: VendorFilter): boolean {
  switch (filter) {
    case 'moves':
      return !!summary.vendor?.moveRequested
    case 'changed':
      return summary.vendor?.planningStatus === 'changed'
    case 'open':
      return summary.open > 0
    case 'complete':
      return summary.open <= 0
    case 'partial':
      return summary.assigned > 0 && summary.open > 0
    case 'premium':
      return summary.isPremium
    default:
      return true
  }
}

function compareSummaries(a: VendorSummary, b: VendorSummary, sortKey: VendorSortKey, direction: SortDirection): number {
  const multiplier = direction === 'asc' ? 1 : -1

  let result = 0
  switch (sortKey) {
    case 'registered':
      return ((a.vendor?.registeredAt ?? Number.MAX_SAFE_INTEGER) - (b.vendor?.registeredAt ?? Number.MAX_SAFE_INTEGER)) * multiplier
    case 'company':
      result = a.company.localeCompare(b.company, undefined, { sensitivity: 'base' })
      break
    case 'email':
      result = a.email.localeCompare(b.email, undefined, { sensitivity: 'base' })
      break
    case 'category':
      result = a.category.localeCompare(b.category, undefined, { sensitivity: 'base' })
      break
    case 'paymentStatus':
      result = a.paymentStatus.localeCompare(b.paymentStatus, undefined, { sensitivity: 'base' })
      break
    case 'notes':
      result = a.notes.localeCompare(b.notes, undefined, { sensitivity: 'base' })
      break
    case 'premium':
      result = Number(a.isPremium) - Number(b.isPremium)
      break
    case 'cases':
      result = a.cases - b.cases
      break
    case 'need':
      result = a.need - b.need
      break
    case 'assigned':
      result = a.assigned - b.assigned
      break
    case 'open':
      result = a.open - b.open
      break
    case 'tables':
      result = compressTableLabels(a.tables).localeCompare(
        compressTableLabels(b.tables),
        undefined,
        { numeric: true, sensitivity: 'base' },
      )
      break
    case 'tableSize':
      result = a.tableSize.localeCompare(b.tableSize, undefined, { numeric: true, sensitivity: 'base' })
      break
    case 'inventory':
      result = a.inventory.localeCompare(b.inventory, undefined, { sensitivity: 'base' })
      break
  }

  if (result !== 0) return result * multiplier
  if (a.isPremium !== b.isPremium) return (Number(b.isPremium) - Number(a.isPremium)) * multiplier
  if (a.vendor && b.vendor) return compareVendors(a.vendor, b.vendor)
  return a.company.localeCompare(b.company, undefined, { sensitivity: 'base' })
}

export function useVendorGridData(
  search: string,
  filter: VendorFilter,
  sortKey: VendorSortKey = 'open',
  sortDirection: SortDirection = 'desc',
  premiumOnly = false,
  inventoryFilters: InventoryFilter[] = [],
) {
  const vendors = useEditorStore(selectVendors)
  const assignments = useEditorStore(selectVendorAssignments)
  const tables = useEditorStore(selectTables)

  const vendorSummaries = useMemo(() => {
    return resolveVendorBuckets(vendors, assignments).map(bucket => {
      const assignedTableObjects = bucket.assignments
        .map(assignment => tables[assignment.tableId])
        .filter((table): table is NonNullable<typeof table> => Boolean(table))

      const assignedLabels = assignedTableObjects
        .map(table => table.displayId ?? table.label ?? table.id)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))

      const need = bucket.vendor?.tablesNeeded ?? assignedLabels.length
      const assigned = assignedLabels.length

      return {
        key: bucket.key,
        vendor: bucket.vendor,
        company: bucket.vendor?.companyName?.trim() || bucket.displayName,
        email: bucket.vendor?.email?.trim() ?? '',
        category: bucket.vendor?.category?.trim() ?? '',
        paymentStatus: bucket.vendor?.paymentStatus?.trim() ?? '',
        notes: bucket.vendor?.notes?.trim() ?? '',
        cases: bucket.vendor?.cases ?? 0,
        need,
        assigned,
        open: Math.max(0, need - assigned),
        tables: assignedLabels,
        tableSize: summarizeTableSizes(
          [bucket.vendor?.tableSize?.trim() ?? ''].filter(Boolean),
        ),
        inventory: rosterInventory(bucket.vendor),
        isPremium: !!(bucket.vendor?.premium || bucket.vendor?.premiumTables),
      } satisfies VendorSummary
    })
  }, [assignments, tables, vendors])

  const searchedSummaries = useMemo(() => {
    const q = search.trim().toLowerCase()

    return vendorSummaries
      .filter(summary => {
        if (premiumOnly && !summary.isPremium) return false
        if (inventoryFilters.length && !inventoryGroups(summary.inventory).some(group => inventoryFilters.includes(group))) return false
        if (!q) return true

        return [
          summary.company,
          summary.vendor?.name ?? '',
          summary.email,
          summary.category,
          summary.paymentStatus,
          summary.notes,
          summary.vendor?.moveReason ?? '',
          summary.tables.join(' '),
          summary.tableSize,
          summary.inventory,
        ].some(value => value.toLowerCase().includes(q))
      })
  }, [premiumOnly, inventoryFilters, search, vendorSummaries])

  const filteredSummaries = useMemo(() => searchedSummaries
    .filter(summary => matchesFilter(summary, filter))
    .sort((a, b) => compareSummaries(a, b, sortKey, sortDirection)),
  [filter, searchedSummaries, sortDirection, sortKey])

  const totals = useMemo(() => {
    const vendorsCount = vendorSummaries.length
    const assignedCount = vendorSummaries.reduce((sum, summary) => sum + summary.assigned, 0)
    const openCount = vendorSummaries.reduce((sum, summary) => sum + summary.open, 0)
    const needCount = vendorSummaries.reduce((sum, summary) => sum + summary.need, 0)
    const completion = needCount === 0 ? 100 : Math.round((assignedCount / needCount) * 100)

    return { vendorsCount, assignedCount, openCount, completion }
  }, [vendorSummaries])

  const filterCounts = Object.fromEntries(VENDOR_FILTERS.map(item => [
    item.id, searchedSummaries.filter(summary => matchesFilter(summary, item.id)).length,
  ])) as Record<VendorFilter, number>

  return { filteredSummaries, totals, filterCounts, vendorSummaries }
}

export default function VendorRosterPanel({ search, onSearchChange, filter, onFilterChange, compact = false }: VendorRosterPanelProps) {
  const fieldClassName =
    'border border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
  const activeVendorId = useEditorStore(selectActiveVendorId)
  const reviewingVendor = useEditorStore(s => s.reviewingVendor)
  const settings = useEditorStore(selectSettings)
  const tables = useEditorStore(selectTables)
  const vendors = useEditorStore(selectVendors)
  const assignments = useEditorStore(selectVendorAssignments)
  const assignmentMap = useEditorStore(selectAssignmentMap)
  const selectedIds = useEditorStore(selectSelectedIds)
  const dispatch = useEditorStore(s => s.dispatch)
  const setActiveVendor = useEditorStore(s => s.setActiveVendor)
  const setHoveredVendor = useEditorStore(s => s.setHoveredVendor)
  const updateVendor = useEditorStore(s => s.updateVendor)
  const removeVendor = useEditorStore(s => s.removeVendor)
  const [sortKey, setSortKey] = useState<VendorSortKey>('open')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [columnWidths, setColumnWidths] = useState(DEFAULT_COLUMN_WIDTHS)
  const [selectedVendorIds, setSelectedVendorIds] = useState<Set<string>>(new Set())
  const [assignmentMessage, setAssignmentMessage] = useState<string | null>(null)
  const [inventoryFilters, setInventoryFilters] = useState<InventoryFilter[]>([])
  const placementWarning = useEditorStore(s => s.placementWarning)
  const [premiumOnly, setPremiumOnly] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const { filteredSummaries, filterCounts, vendorSummaries } = useVendorGridData(search, filter, sortKey, sortDirection, premiumOnly, inventoryFilters)

  useEffect(() => {
    if (expanded) dialogRef.current?.showModal()
  }, [expanded])

  const [keyboardIndex, setKeyboardIndex] = useState(0)
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const resizeStateRef = useRef<{ key: ColumnKey; startX: number; startWidth: number } | null>(null)

  useEffect(() => () => setHoveredVendor(null), [setHoveredVendor])

  useEffect(() => {
    const existingVendorIds = new Set(Object.keys(vendors))
    setSelectedVendorIds(current => {
      const next = new Set([...current].filter(id => existingVendorIds.has(id)))
      return next.size === current.size ? current : next
    })
  }, [vendors])

  useEffect(() => {
    setKeyboardIndex(prev => {
      if (filteredSummaries.length === 0) return 0
      return Math.min(prev, filteredSummaries.length - 1)
    })
  }, [filteredSummaries])

  function focusVendor(summary: VendorSummary | null) {
    if (!summary?.vendor) return
    setActiveVendor(summary.vendor.id)
    rowRefs.current[summary.key]?.scrollIntoView({ block: 'nearest' })
  }

  function toggleSort(nextKey: VendorSortKey) {
    if (sortKey === nextKey) {
      setSortDirection(current => current === 'asc' ? 'desc' : 'asc')
      return
    }
    setSortKey(nextKey)
    setSortDirection(
      nextKey === 'company'
      || nextKey === 'email'
      || nextKey === 'category'
      || nextKey === 'paymentStatus'
      || nextKey === 'notes'
      || nextKey === 'tables'
      || nextKey === 'tableSize'
      || nextKey === 'inventory'
        ? 'asc'
        : 'desc',
    )
  }

  function handleNeedChange(vendorId: Vendor['id'], rawValue: string) {
    const parsed = Number.parseInt(rawValue, 10)
    if (!Number.isFinite(parsed)) return
    updateVendor(vendorId, { tablesNeeded: Math.max(0, parsed) })
  }

  function handleVendorFlagChange(vendorId: Vendor['id'], checked: boolean) {
    updateVendor(vendorId, { premium: checked })
  }

  function handleCasesChange(vendorId: Vendor['id'], rawValue: string) {
    const parsed = Number.parseInt(rawValue, 10)
    if (!Number.isFinite(parsed)) return
    updateVendor(vendorId, { cases: Math.max(0, parsed) })
  }

  function handleDeleteVendor(vendor: Vendor) {
    const confirmed = window.confirm(`Delete vendor "${vendorDisplayName(vendor)}"? This also clears any assigned tables.`)
    if (!confirmed) return
    removeVendor(vendor.id)
    setSelectedVendorIds(current => {
      if (!current.has(vendor.id)) return current
      const next = new Set(current)
      next.delete(vendor.id)
      return next
    })
  }

  function buildAssignment(vendor: Vendor, tableId: TableId): VendorAssignment {
    return {
      id: createAssignmentId(),
      tableId,
      layoutId: DRAFT_LAYOUT_ID,
      vendorId: vendor.id,
      vendorName: vendor.companyName || vendor.name,
      vendorCategory: vendor.category,
      colorOverride: null,
      notes: null,
      paymentStatus: vendor.paymentStatus,
      importSessionId: null,
    }
  }

  function assignActiveVendorToSelection() {
    const vendor = activeVendorId ? vendors[activeVendorId] : null
    if (!vendor || reviewingVendor) return
    const tableIds = [...selectedIds].filter(id => tables[id] && assignmentMap.get(id as TableId)?.vendorId !== vendor.id) as TableId[]
    if (tableIds.length === 0) return

    const replacedAssignments = tableIds.flatMap(id => {
      const assignment = assignmentMap.get(id)
      return assignment ? [assignment] : []
    })
    const applied = dispatch({
      type: 'BATCH_ASSIGN_VENDORS', manualPlacement: true,
      createdAssignments: tableIds.map(id => buildAssignment(vendor, id)),
      replacedAssignments,
      timestamp: Date.now(),
    })
    if (!applied) return setAssignmentMessage('No assignments changed.')
    setAssignmentMessage(`Assigned ${tableIds.length} table${tableIds.length === 1 ? '' : 's'} to ${vendorDisplayName(vendor)}.`)
  }

  function exportRoster(publicOnly: boolean) {
    const {staff, directory, personalNames} = vendorReports(tables, vendors, assignments)
    if (!publicOnly) {
      if (window.confirm('Download all vendors, including emails, payments and notes? Keep this staff file private.')) downloadCSV('Private-vendor-roster.csv', staff)
    } else if (!directory) {
      setAssignmentMessage('The directory needs assigned vendors with unique table labels. Check for missing tables or unmatched assignments.')
    } else if (window.confirm(`Export ${directory.length - 1} public names and their tables? ${personalNames} use a contact name. Confirm you have reviewed the names for sharing.`)) {
      downloadCSV('Public-vendor-directory.csv', directory)
    }
  }

  function handleAutoAssign() {
    const result = autoAssignVendors(tables, vendors, assignments)
    if (result.assignments.length === 0) {
      setAssignmentMessage('No matching block of open tables. Check premium status and adjacent space in each room.')
      return
    }
    if (!window.confirm(`Assign ${result.assignments.length} open table${result.assignments.length === 1 ? '' : 's'} in registration order by tier and adjacent space? Undated bookings follow in roster order. ${result.unassignedVendors.length} bookings will still need placement. You can undo this in one step.`)) return

    const createdAssignments = result.assignments.map(item => {
      const vendor = vendors[item.vendorId]
      return buildAssignment(vendor, item.tableId)
    })
    const applied = dispatch({
      type: 'BATCH_ASSIGN_VENDORS',
      createdAssignments,
      replacedAssignments: [],
      timestamp: Date.now(),
    })
    if (!applied) return setAssignmentMessage('The roster or map changed. Check the selected tables and try again.')
    setAssignmentMessage(
      result.unassignedVendors.length > 0
        ? `Assigned ${createdAssignments.length} tables. ${result.unassignedVendors.length} vendor${result.unassignedVendors.length === 1 ? '' : 's'} still need space.`
        : `Assigned ${createdAssignments.length} tables. All current vendor needs are covered.`,
    )
  }

  function toggleVendorSelection(vendorId: string) {
    setSelectedVendorIds(current => {
      const next = new Set(current)
      if (next.has(vendorId)) next.delete(vendorId)
      else next.add(vendorId)
      return next
    })
  }

  function toggleSelectAllVisible() {
    const visibleVendorIds = filteredSummaries.flatMap(summary => (
      summary.vendor ? [summary.vendor.id] : []
    ))

    if (visibleVendorIds.length === 0) return

    setSelectedVendorIds(current => {
      const allSelected = visibleVendorIds.every(id => current.has(id))
      const next = new Set(current)
      if (allSelected) {
        for (const id of visibleVendorIds) next.delete(id)
      } else {
        for (const id of visibleVendorIds) next.add(id)
      }
      return next
    })
  }

  function deleteSelectedVendors() {
    if (selectedVendorIds.size === 0) return
    const selectedVendors = [...selectedVendorIds]
      .map(id => vendors[id])
      .filter((vendor): vendor is Vendor => Boolean(vendor))

    if (selectedVendors.length === 0) return

    const confirmed = window.confirm(
      `Delete ${selectedVendors.length} selected vendor${selectedVendors.length === 1 ? '' : 's'}? This also clears their assigned tables.`,
    )
    if (!confirmed) return

    for (const vendor of selectedVendors) {
      removeVendor(vendor.id)
    }
    setSelectedVendorIds(new Set())
  }

  function handleKeyboard(e: React.KeyboardEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('input, select, textarea, button')) return
    if (filteredSummaries.length === 0) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setKeyboardIndex(index => Math.min(index + 1, filteredSummaries.length - 1))
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setKeyboardIndex(index => Math.max(index - 1, 0))
      return
    }

    if (e.key === 'Enter') {
      e.preventDefault()
      focusVendor(filteredSummaries[keyboardIndex] ?? null)
      return
    }

    if (e.key === 'Escape') {
      e.preventDefault()
      setActiveVendor(null)
      setHoveredVendor(null)
    }
  }

  function updateColumnWidth(key: ColumnKey, width: number) {
    setColumnWidths(current => ({
      ...current,
      [key]: Math.max(MIN_COLUMN_WIDTHS[key], Math.round(width)),
    }))
  }

  function handleResizeStart(key: ColumnKey, e: React.PointerEvent<HTMLDivElement>) {
    resizeStateRef.current = {
      key,
      startX: e.clientX,
      startWidth: columnWidths[key],
    }
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function handleResizeMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!resizeStateRef.current) return
    const delta = e.clientX - resizeStateRef.current.startX
    updateColumnWidth(resizeStateRef.current.key, resizeStateRef.current.startWidth + delta)
  }

  function handleResizeEnd(e: React.PointerEvent<HTMLDivElement>) {
    if (!resizeStateRef.current) return
    resizeStateRef.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  function cellClass(align: 'text-left' | 'text-right', isLast = false) {
    return `${align} min-w-0 px-2 ${isLast ? '' : 'border-r border-slate-200'}`
  }

  const keyboardVendor = filteredSummaries[keyboardIndex] ?? null
  const keyboardVendorKey = keyboardVendor?.key ?? null
  const gridTemplateColumns = [
    `${columnWidths.select}px`,
    `${columnWidths.company}px`,
    `${columnWidths.email}px`,
    `${columnWidths.category}px`,
    `${columnWidths.paymentStatus}px`,
    `${columnWidths.notes}px`,
    `${columnWidths.premium}px`,
    `${columnWidths.cases}px`,
    `${columnWidths.need}px`,
    `${columnWidths.assigned}px`,
    `${columnWidths.open}px`,
    `${columnWidths.tables}px`,
    `${columnWidths.tableSize}px`,
    `${columnWidths.inventory}px`,
    `${columnWidths.delete}px`,
  ].join(' ')
  const minGridWidth = Object.values(columnWidths).reduce((sum, width) => sum + width, 0) + 32
  const visibleVendorIds = filteredSummaries.flatMap(summary => (
    summary.vendor ? [summary.vendor.id] : []
  ))
  const visibleSelectedCount = visibleVendorIds.filter(id => selectedVendorIds.has(id)).length
  const allVisibleSelected = visibleVendorIds.length > 0 && visibleSelectedCount === visibleVendorIds.length
  const activeVendor = activeVendorId ? vendors[activeVendorId] : null
  const selectedTableCount = [...selectedIds].filter(id => Boolean(tables[id])).length

  useEffect(() => {
    if (!keyboardVendorKey) return
    rowRefs.current[keyboardVendorKey]?.scrollIntoView({ block: 'nearest' })
  }, [keyboardIndex, keyboardVendorKey])

  const bookingFilters = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-700" role="group" aria-label="Booking filters">
      <label className="flex items-center gap-1">
        <input type="checkbox" checked={premiumOnly || filter === 'premium'} onChange={e => {
          setPremiumOnly(e.target.checked)
          if (filter === 'premium') onFilterChange('all')
        }} />Premium only
      </label>
      {(['pokemon', 'sports'] as const).map(group => (
        <label key={group} className="flex items-center gap-1">
          <input type="checkbox" className="accent-teal-700" checked={inventoryFilters.includes(group)}
            onChange={() => setInventoryFilters(current => current.includes(group)
              ? current.filter(key => key !== group) : [...current, group])} />
          {group === 'pokemon' ? 'Pokémon' : 'Sports'}
        </label>
      ))}
    </div>
  )

  const roster = (
    <div
      tabIndex={0}
      onKeyDown={handleKeyboard}
      className="flex h-full min-h-0 flex-col bg-white outline-none"
    >
      <div className="border-b border-slate-300 bg-slate-50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {activeVendor ? (
            <>
              <span className="rounded-lg bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
                {reviewingVendor ? 'Viewing' : 'Assigning:'} {vendorDisplayName(activeVendor)}
              </span>
              <button
                onClick={assignActiveVendorToSelection}
                disabled={reviewingVendor || selectedTableCount === 0}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                Assign to {selectedTableCount || 0} selected
              </button>
              <button onClick={() => setActiveVendor(null)} className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100">
                Done
              </button>
            </>
          ) : (
            <span className="text-xs text-slate-600">Choose a vendor below, then click open tables on the map or assign the current selection.</span>
          )}
          <button disabled={!Object.keys(vendors).length} onClick={() => exportRoster(false)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium disabled:opacity-50">Private roster CSV</button>
          <button disabled={!Object.keys(assignments).length} onClick={() => exportRoster(true)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium disabled:opacity-50">Public directory CSV</button>
          <button onClick={handleAutoAssign} className="ml-auto rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100">
            Auto-assign open booths
          </button>
        </div>
        {placementWarning && <p role="status" className="mt-1 text-xs text-amber-900">{placementWarning}</p>}
        {assignmentMessage && (
          <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-white px-2.5 py-1.5 text-xs text-slate-600 ring-1 ring-slate-200">
            <span>{assignmentMessage}</span>
            <button onClick={() => setAssignmentMessage(null)} aria-label="Dismiss assignment message" className="text-slate-400 hover:text-slate-700">&times;</button>
          </div>
        )}
      </div>
      <div className="border-b border-slate-300 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            value={search}
            aria-label="Search vendors"
            onChange={e => onSearchChange(e.target.value)}
            placeholder="Search company, email, category, notes, or tables"
            className={`min-w-[220px] flex-1 px-2 py-1 text-xs ${fieldClassName}`}
          />
          <div className="flex shrink-0 items-center gap-1">
            {VENDOR_FILTERS.filter(item => item.id !== 'premium').map(item => (
              <button
                key={item.id}
                onClick={() => onFilterChange(item.id)}
                aria-pressed={filter === item.id}
                className={`border px-2 py-1 text-[11px] font-medium ${
                  filter === item.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.label} {filterCounts[item.id]}
              </button>
            ))}
          </div>
          {bookingFilters}
          <button
            onClick={deleteSelectedVendors}
            disabled={selectedVendorIds.size === 0}
            className="shrink-0 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
            title={selectedVendorIds.size > 0
              ? `${selectedVendorIds.size} vendor${selectedVendorIds.size === 1 ? '' : 's'} selected`
              : 'Select vendors to delete them in bulk.'}
          >
            Delete Selected
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {filteredSummaries.length === 0 ? (
          <div className="px-4 py-8 text-sm text-slate-500">
            No vendors found.
          </div>
        ) : (
          <div style={{ minWidth: `${minGridWidth}px` }}>
            <div
              className="sticky top-0 z-10 grid border-b border-slate-300 bg-slate-100 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600"
              style={{ gridTemplateColumns }}
            >
              {COLUMN_DEFS.map(({ key, label, align, sortable = true }, index) => {
                const isLast = index === COLUMN_DEFS.length - 1
                return (
                  <div key={key} className={`${cellClass(align, isLast)} relative py-2`}>
                    {key === 'select' ? (
                      <label className="flex items-center justify-center">
                        <input
                          type="checkbox"
                          checked={allVisibleSelected}
                          onChange={toggleSelectAllVisible}
                          className="h-4 w-4 rounded border-slate-300"
                          aria-label="Select all visible vendors"
                        />
                      </label>
                    ) : sortable ? (
                    <button
                      onClick={() => toggleSort(key as VendorSortKey)}
                      className={`${align} w-full truncate pr-3 hover:text-slate-900`}
                    >
                      {label}
                      {sortKey === key ? (sortDirection === 'asc' ? ' ↑' : ' ↓') : ''}
                    </button>
                    ) : (
                      <div className={`${align} w-full truncate pr-3`}>{label}</div>
                    )}
                    <div
                      role="separator"
                      aria-label={`Resize ${label} column`}
                      onPointerDown={e => handleResizeStart(key, e)}
                      onPointerMove={handleResizeMove}
                      onPointerUp={handleResizeEnd}
                      onPointerCancel={handleResizeEnd}
                      className="absolute inset-y-0 right-0 z-20 flex w-3 translate-x-1/2 cursor-col-resize touch-none items-stretch justify-center"
                    >
                      <span className="w-px bg-slate-400" />
                    </div>
                  </div>
                )
              })}
            </div>

            {filteredSummaries.map(summary => {
              const isActive = summary.vendor?.id === activeVendorId
              const isKeyboardTarget = keyboardVendor?.key === summary.key
              const compressedTables = compressTableLabels(summary.tables)
              const openColorClass = !settings.vendorColorCoding
                ? 'text-slate-700'
                : summary.assigned > summary.need
                  ? 'text-amber-700'
                  : summary.open > 0
                    ? 'text-red-700'
                    : 'text-emerald-700'

              return (
                <div
                  key={summary.key}
                  ref={node => {
                    rowRefs.current[summary.key] = node
                  }}
                  onClick={() => focusVendor(summary)}
                  onMouseEnter={() => {
                    if (summary.vendor) setHoveredVendor(summary.vendor.id)
                  }}
                  onMouseLeave={() => setHoveredVendor(null)}
                  className={`grid border-b border-slate-200 text-sm ${
                    isActive
                      ? 'bg-blue-50'
                      : isKeyboardTarget
                        ? 'bg-slate-50'
                        : 'bg-white hover:bg-slate-50'
                  }`}
                  style={{
                    gridTemplateColumns,
                    contentVisibility: 'auto',
                    containIntrinsicSize: '34px',
                  }}
                >
                  <div className={`${cellClass('text-left')} flex items-center justify-center py-1`}>
                    {summary.vendor ? (
                      <input
                        type="checkbox"
                        checked={selectedVendorIds.has(summary.vendor.id)}
                        onChange={() => toggleVendorSelection(summary.vendor!.id)}
                        onClick={e => e.stopPropagation()}
                        className="h-4 w-4 rounded border-slate-300"
                        aria-label={`Select vendor ${summary.company}`}
                      />
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </div>
                  <div className={`${cellClass('text-left')} flex min-w-0 items-center gap-2 py-1`}>
                    {settings.vendorColorCoding && summary.isPremium && <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />}
                    {summary.vendor && summary.assigned > 0 ? (
                      <button type="button" className="truncate font-medium text-teal-800 hover:underline"
                        aria-label={'Show tables for ' + summary.company}
                        onClick={e => {
                          e.stopPropagation()
                          setActiveVendor(summary.vendor!.id, 'review')
                          setExpanded(false)
                          if (window.matchMedia('(max-width: 767px)').matches) useEditorStore.getState().setWorkspacePanel(null)
                        }}>{summary.company}</button>
                    ) : <div className="truncate font-medium text-slate-900">{summary.company}</div>}
                  </div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-600`}>{summary.email || '-'}</div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-600`}>{summary.category || '-'}</div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-600`}>{summary.paymentStatus || '-'}</div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-600`}>
                    {summary.vendor && <label className="flex items-center gap-1 text-xs text-purple-900">
                      <input type="checkbox" checked={!!summary.vendor.moveRequested} onChange={e=>updateVendor(summary.vendor!.id,{moveRequested:e.target.checked})}/>Move requested
                    </label>}
                    {summary.vendor?.moveRequested && <input aria-label={'Move reason for '+summary.company}
                      className="w-full rounded border px-1" placeholder="Preferred location or reason" maxLength={300}
                      value={summary.vendor.moveReason ?? ''} onChange={e=>updateVendor(summary.vendor!.id,{moveReason:e.target.value})}/>}
                    {summary.notes || ''}
                  </div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-700`}>
                    {summary.vendor ? (
                      <label className="flex items-center justify-center">
                        <input
                          type="checkbox"
                          checked={summary.isPremium}
                          disabled={!!summary.vendor.locked || !!summary.vendor.premiumTables}
                          title={summary.vendor.locked || summary.vendor.premiumTables ? 'Manage this booking in Show desk' : 'Premium booking'}
                          onChange={e => handleVendorFlagChange(summary.vendor!.id, e.target.checked)}
                          onClick={e => e.stopPropagation()}
                          className="h-4 w-4 rounded border-slate-300"
                          aria-label={`Premium vendor ${summary.company}`}
                        />
                      </label>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-700`}>
                    {summary.vendor ? (
                      <input
                        type="number"
                        min={0}
                        value={summary.cases}
                        onChange={e => handleCasesChange(summary.vendor!.id, e.target.value)}
                        onClick={e => e.stopPropagation()}
                        onFocus={() => setActiveVendor(summary.vendor!.id)}
                        className={`w-14 px-1 py-0.5 text-right tabular-nums ${fieldClassName}`}
                        aria-label={`Cases for ${summary.company}`}
                      />
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </div>
                  <div className={`${cellClass('text-right')} py-1 tabular-nums text-slate-700`}>
                    {summary.vendor ? (
                      <input
                        type="number"
                        min={0}
                        value={summary.need}
                        onChange={e => handleNeedChange(summary.vendor!.id, e.target.value)}
                        onClick={e => e.stopPropagation()}
                        onFocus={() => setActiveVendor(summary.vendor!.id)}
                        className={`w-14 px-1 py-0.5 text-right tabular-nums ${fieldClassName}`}
                        aria-label={`Tables needed for ${summary.company}`}
                      />
                    ) : (
                      summary.need
                    )}
                  </div>
                  <div className={`${cellClass('text-right')} py-1 tabular-nums text-slate-700`}>{summary.assigned}</div>
                  <div className={`${cellClass('text-right')} py-1 tabular-nums font-semibold ${openColorClass}`}>{summary.open}</div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-600`}>{compressedTables || '—'}</div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-600`}>{summary.tableSize || '—'}</div>
                  <div className={`${cellClass('text-left')} py-1 text-slate-600`}>{summary.inventory || '—'}</div>
                  <div className={`${cellClass('text-left', true)} py-1`}>
                    {summary.vendor ? (
                      <button
                        onClick={e => {
                          e.stopPropagation()
                          handleDeleteVendor(summary.vendor!)
                        }}
                        className="rounded border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700 hover:bg-red-100"
                      >
                        Delete
                      </button>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )

  if (!compact) return roster

  const activeSummary = vendorSummaries.find(summary => summary.vendor?.id === activeVendorId)
  return (
    <div className="flex min-h-[440px] flex-1 flex-col bg-white" aria-label="Vendor assignment panel">
      <div className="shrink-0 space-y-2 border-b border-slate-200 p-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Vendors</h2>
          <button onClick={() => setExpanded(true)} className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">Full roster</button>
        </div>
        <input value={search} onChange={e => onSearchChange(e.target.value)} aria-label="Search vendors" placeholder="Search vendors or tables" className={`w-full rounded-lg px-2 py-2 text-xs ${fieldClassName}`} />
        <div className="grid grid-cols-2 gap-1" role="group" aria-label="Vendor status">
          {VENDOR_FILTERS.filter(item => item.id !== 'premium').map(item => (
            <button key={item.id} onClick={() => onFilterChange(item.id)} aria-pressed={filter === item.id} className={`rounded-lg border px-2 py-1.5 text-xs font-medium ${filter === item.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'}`}>
              {item.label} <span className="tabular-nums">{filterCounts[item.id]}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-600">Sort
          <select aria-label="Sort vendors" value={`${sortKey}:${sortDirection}`} onChange={e => { const [key, direction] = e.target.value.split(':'); setSortKey(key as VendorSortKey); setSortDirection(direction as SortDirection) }} className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 ${fieldClassName}`}>
            <option value="registered:asc">Registration order</option><option value="company:asc">Name A–Z</option><option value="company:desc">Name Z–A</option><option value="open:desc">Most tables open</option><option value="need:desc">Largest booking</option><option value="assigned:desc">Most tables assigned</option>
            {!['registered:asc', 'company:asc', 'company:desc', 'open:desc', 'need:desc', 'assigned:desc'].includes(`${sortKey}:${sortDirection}`) && <option value={`${sortKey}:${sortDirection}`}>{COLUMN_DEFS.find(column => column.key === sortKey)?.label} {sortDirection === 'asc' ? '↑' : '↓'}</option>}
          </select>
        </label>
        {bookingFilters}
      </div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2" aria-label="Vendor results">
        {filteredSummaries.length === 0 && <p className="p-2 text-xs text-slate-500">No vendors match these filters.</p>}
        {filteredSummaries.map(summary => (
          <button key={summary.key} disabled={!summary.vendor} onClick={() => { setActiveVendor(summary.vendor!.id)
            if (window.matchMedia('(max-width: 767px)').matches) useEditorStore.getState().setWorkspacePanel(null) }} onMouseEnter={() => summary.vendor && setHoveredVendor(summary.vendor.id)} onMouseLeave={() => setHoveredVendor(null)} aria-pressed={summary.vendor?.id === activeVendorId} className={`block w-full rounded-xl border p-3 text-left ${summary.vendor?.id === activeVendorId ? 'border-blue-400 bg-blue-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
            <span className="block break-words text-sm font-medium text-slate-900">{summary.company}</span>
            {summary.vendor?.moveRequested ? <span className="block break-words text-xs font-bold text-purple-800">Move requested · {summary.vendor.moveReason}</span> :
              summary.vendor?.planningStatus && <span className="text-xs font-semibold capitalize text-blue-900">{summary.vendor.planningStatus}</span>}
            <span className="mt-1 block text-xs text-slate-600">{summary.vendor?.locked ? 'Locked · ' : ''}{summary.open === 0 ? 'Assigned' : summary.assigned > 0 ? 'Partial' : 'Open'} · {summary.assigned}/{summary.need} assigned · {summary.open} open{summary.vendor?.premiumTables ? ' · '+summary.vendor.premiumTables+' premium' : summary.isPremium ? ' · Premium' : ''}</span>
            <span className="mt-1 block break-words text-xs font-medium text-teal-800">{summary.inventory || 'Inventory not listed'}</span>
            {summary.tables.length > 0 && <span className="mt-1 block break-words text-xs text-slate-500">Tables: {compressTableLabels(summary.tables)}</span>}
          </button>
        ))}
      </div>
      <div className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50 p-3">
        {activeVendor ? <>
          <p className="text-xs text-slate-700">{reviewingVendor ? 'Viewing' : 'Assigning:'} <strong>{vendorDisplayName(activeVendor)}</strong>{activeSummary ? ` · ${activeSummary.open} open` : ''}</p>
          <label className="flex items-center gap-1 text-xs font-medium text-purple-900">
            <input type="checkbox" checked={!!activeVendor.moveRequested} onChange={e=>updateVendor(activeVendor.id,{moveRequested:e.target.checked})}/>Move requested
          </label>
          {activeVendor.moveRequested && <>
            <input aria-label="Move reason" maxLength={300} className="w-full rounded border px-2 py-1 text-xs" placeholder="Preferred location or reason"
              value={activeVendor.moveReason ?? ''} onChange={e=>updateVendor(activeVendor.id,{moveReason:e.target.value})}/>
            {activeVendor.locked && <p className="text-xs">Unlock in Show desk when ready to move.</p>}
          </>}
          {activeSummary?.inventory && <p className="line-clamp-2 break-words text-xs text-teal-800" title={activeSummary.inventory}>{activeSummary.inventory}</p>}
          <div className="flex flex-wrap gap-2">
            {reviewingVendor ? !activeVendor.locked && (
              <button onClick={() => setActiveVendor(activeVendor.id, 'assign')} className="rounded-lg border border-teal-700 px-2 py-1.5 text-xs text-teal-800">Edit assignments</button>
            ) : <>
              {!!activeSummary?.assigned && <button onClick={() => setActiveVendor(activeVendor.id, 'review')} className="rounded-lg border border-teal-700 px-2 py-1.5 text-xs text-teal-800">Show tables</button>}
              <button onClick={assignActiveVendorToSelection} disabled={selectedTableCount === 0} className="rounded-lg bg-teal-700 px-2 py-1.5 text-xs text-white disabled:bg-slate-300">Assign selection ({selectedTableCount})</button>
            </>}
            <button onClick={() => setActiveVendor(null)} className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-slate-700">Done</button>
          </div>
        </> : <p className="text-xs text-slate-500">Choose a vendor to place them or see their assigned tables.</p>}
        <button onClick={handleAutoAssign} className="w-full rounded-lg border border-blue-200 bg-blue-50 px-2 py-1.5 text-xs font-medium text-blue-700">Auto-assign open booths</button>
        {assignmentMessage && <p role="status" className="text-xs text-slate-600">{assignmentMessage}</p>}
      </div>
      {expanded && createPortal(
        <dialog ref={dialogRef} aria-label="Full vendor roster" onCancel={() => setExpanded(false)} onClose={() => setExpanded(false)} className="fixed inset-0 m-auto h-[90dvh] w-[96vw] max-w-none overflow-hidden rounded-2xl border border-slate-300 bg-white p-0 shadow-xl backdrop:bg-slate-950/50">
          <div className="flex h-full min-h-0 flex-col"><div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3"><h2 className="font-semibold text-slate-900">Full vendor roster</h2><button onClick={() => setExpanded(false)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700">Back to map</button></div><div className="min-h-0 flex-1">{roster}</div></div>
        </dialog>, document.body,
      )}
    </div>
  )
}
