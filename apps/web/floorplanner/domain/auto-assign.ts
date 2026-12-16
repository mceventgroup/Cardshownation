import type {
  TableObject,
  TableId,
  Vendor,
  VendorAssignment,
  VendorId,
} from './types'

import { needs } from './operations'
export type TableOrientation = 'horizontal' | 'vertical' | 'square'

/**
 * Determine the effective orientation of a table.
 * Takes rotation into account: 90° or 270° rotation flips width/height.
 */
export function getTableOrientation(table: TableObject): TableOrientation {
  const rot = ((table.rotation % 360) + 360) % 360
  const isRotated = (rot >= 45 && rot < 135) || (rot >= 225 && rot < 315)
  const effectiveW = isRotated ? table.height : table.width
  const effectiveH = isRotated ? table.width : table.height
  if (effectiveW > effectiveH) return 'horizontal'
  if (effectiveH > effectiveW) return 'vertical'
  return 'square' // square tables can go with either
}

export interface AutoAssignResult {
  assignments: {
    vendorId: VendorId
    vendorName: string
    vendorCategory: string | null
    paymentStatus: Vendor['paymentStatus']
    tableId: TableId
  }[]
  unassignedVendors: Vendor[]  // vendors that couldn't be fully assigned
  unassignedTables: TableId[]   // tables that remain unassigned
}

// Build connected runs once, including occupied tables so a gap, another
// booking or an aisle cannot disappear when available tables are filtered.
function neighbors(a: TableObject, b: TableObject) {
  const orientation = getTableOrientation(a)
  if (orientation !== getTableOrientation(b) || a.roomId !== b.roomId || a.rowId !== b.rowId
    || a.sectionId !== b.sectionId || Boolean(a.premium) !== Boolean(b.premium)) return false
  const vertical = orientation === 'vertical'
  const across = Math.abs(vertical ? b.x - a.x : b.y - a.y)
  const along = Math.abs(vertical ? b.y - a.y : b.x - a.x)
  const length = (Math.max(a.width, a.height) + Math.max(b.width, b.height)) / 2
  return across <= 3 && along >= length - 3 && along <= length + Math.min(36, length / 2)
}

export function autoAssignVendors(
  tables: Record<string, TableObject>,
  vendors: Record<string, Vendor>,
  existingAssignments: Record<string, VendorAssignment>,
): AutoAssignResult {
  const occupied = new Map(Object.values(existingAssignments).map(a => [a.tableId, a.vendorId]))
  const counts = new Map<VendorId, [number,number]>()
  for (const [table,id] of occupied) {
    const pair = counts.get(id) ?? [0,0]
    pair[tables[table]?.premium ? 1 : 0]++
    counts.set(id,pair)
  }
  const ordered = Object.values(tables).filter(t => !t.hold).sort((a, b) => a.y - b.y || a.x - b.x)
  const runs: TableObject[][] = []
  for (const orientation of ['horizontal', 'vertical', 'square'] as const) {
    const group = ordered.filter(t => getTableOrientation(t) === orientation)
    // Plans can use the same coordinates in different rooms.
    group.sort((a, b) => a.roomId.localeCompare(b.roomId) ||
      (a.rowId ?? '').localeCompare(b.rowId ?? '') ||
      (orientation === 'vertical' ? a.x - b.x || a.y - b.y : a.y - b.y || a.x - b.x))
    for (const t of group) {
      const run = runs.at(-1)
      if (run && neighbors(run[run.length - 1], t)) run.push(t)
      else runs.push([t])
    }
  }
  const result: AutoAssignResult = { assignments: [], unassignedVendors: [], unassignedTables: [] }
  const remaining = (v: Vendor) => v.tablesNeeded - (counts.get(v.id)?.[0] ?? 0) - (counts.get(v.id)?.[1] ?? 0)
  const queue = Object.values(vendors).filter(v => remaining(v) > 0).sort((a, b) =>
    (a.registeredAt ?? Number.MAX_SAFE_INTEGER) - (b.registeredAt ?? Number.MAX_SAFE_INTEGER))
  function place(vendor: Vendor, premium: boolean) {
    const count = needs(vendor,premium)
    const already = counts.get(vendor.id)?.[premium ? 1 : 0] ?? 0
    if (!Number.isSafeInteger(count) || count < already || vendor.locked) return false
    if (count === already) return true
    for (const run of runs) {
      if (Boolean(run[0].premium) !== premium || run.length < count) continue
      // Sliding window must contain all of this vendor's earlier placements.
      let own = 0, blocked = 0
      function tally(t: TableObject, delta: number) {
        const owner = occupied.get(t.id)
        if (owner === vendor.id) own += delta
        else if (owner) blocked += delta
      }
      for (let i = 0; i < run.length; i++) {
        tally(run[i], 1)
        if (i >= count) tally(run[i - count], -1)
        if (i + 1 < count || blocked || own !== already) continue
        for (const t of run.slice(i + 1 - count, i + 1)) {
          if (occupied.has(t.id)) continue
          occupied.set(t.id, vendor.id)
          result.assignments.push({
            vendorId: vendor.id, vendorName: vendor.name, vendorCategory: vendor.category,
            paymentStatus: vendor.paymentStatus, tableId: t.id,
          })
        }
        return true
      }
    }
    return false
  }
  for (const vendor of queue) {
    const start = result.assignments.length
    if (!place(vendor,false) || !place(vendor,true)) {
      for (const a of result.assignments.splice(start)) occupied.delete(a.tableId)
      result.unassignedVendors.push(vendor)
    }
  }
  result.unassignedTables = ordered.filter(t => !occupied.has(t.id)).map(t => t.id)
  return result
}
