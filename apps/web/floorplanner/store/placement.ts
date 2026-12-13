import type { LayoutCommand } from '../domain/commands'
import { bookingIndex } from '../domain/booking-identity'
import { vendorDisplayName } from '../lib/vendor-resolution'
import type { VendorAssignment } from '../domain/types'
import type { EditorState } from './index'

function approve(warnings: string[]) {
  return !warnings.length || (typeof window !== 'undefined' && window.confirm(
    'Review before changing assignments\n\n' + warnings.join('\n') + '\n\nApprove these changes?'))
}

function isCurrent(state: EditorState, a: VendorAssignment) {
  const current = state.vendorAssignments[a.id]
  return current?.tableId === a.tableId && current.vendorId === a.vendorId
}

/** Guard all entry points, including drag/drop, multi-select, and redo. */
export function approvePlacement(state: EditorState, command: LayoutCommand): boolean {
  const warnings: string[] = []
  const describe = (a: VendorAssignment) =>
    state.tables[a.tableId]?.label + ' · ' + (state.vendors[a.vendorId] ? vendorDisplayName(state.vendors[a.vendorId]) : a.vendorName)
  if (command.type === 'UPDATE_VENDOR_ASSIGNMENT') {
    const current = state.vendorAssignments[command.assignmentId]
    return !!current && [command.prev, command.next].every(patch =>
      patch.vendorId === undefined || patch.vendorId === current.vendorId)
  }
  if (command.type === 'CLEAR_VENDOR_ASSIGNMENT') {
    return isCurrent(state, command.assignment) && approve(['Clear table ' + describe(command.assignment) + '?'])
  }
  if (command.type === 'DELETE_TABLES' || command.type === 'DELETE_ROW') {
    const ids = new Set(command.tables.map(t => t.id))
    const current = Object.values(state.vendorAssignments).filter(a => ids.has(a.tableId))
    const snapshots = new Set(command.affectedAssignments.map(a => a.id))
    if (snapshots.size !== current.length || !current.every(a => snapshots.has(a.id))
      || !command.affectedAssignments.every(a => isCurrent(state, a))) return false
    return approve(current.map(a => 'Delete assigned table ' + describe(a) + '?'))
  }
  if (command.type === 'SET_TABLE_PREMIUM') {
    const ids = new Set(command.tableIds)
    for (const id of ids) if (!state.tables[id] || state.tables[id].premium !== command.prev[id]) return false
    for (const a of Object.values(state.vendorAssignments)) {
      if (ids.has(a.tableId) && state.tables[a.tableId].premium !== command.premium
        && state.vendors[a.vendorId]?.premium !== command.premium) {
        warnings.push('Change ' + describe(a) + ' to ' + (command.premium ? 'premium' : 'standard') + ' despite the booking tier?')
      }
    }
    return approve(warnings)
  }
  if (command.type !== 'ASSIGN_VENDOR' && command.type !== 'BATCH_ASSIGN_VENDORS' && command.type !== 'APPLY_IMPORT') return true
  const existing = new Map(Object.values(state.vendorAssignments).map(a => [a.tableId, a]))
  if (existing.size !== Object.keys(state.vendorAssignments).length) return false
  const proposed = command.type === 'ASSIGN_VENDOR' ? [command.assignment] : command.createdAssignments
  const replaces = command.type === 'ASSIGN_VENDOR' ? (command.prevAssignment ? [command.prevAssignment] : [])
    : command.type === 'BATCH_ASSIGN_VENDORS' ? command.replacedAssignments : []
  const prior = new Map(replaces.map(a => [a.tableId, a.id]))
  if (prior.size !== replaces.length || !replaces.every(a => isCurrent(state, a))) return false
  const incoming = new Map(command.type === 'APPLY_IMPORT' ? command.createdVendors.map(v => [v.id, v]) : [])
  if (command.type === 'APPLY_IMPORT') {
    if (!incoming.size || incoming.size !== command.createdVendors.length || incoming.size + Object.keys(state.vendors).length > 5000) return false
    const bookings = bookingIndex(Object.values(state.vendors))
    for (const vendor of incoming.values()) {
      const identity = { ...vendor, name: vendorDisplayName(vendor) }
      if (state.vendors[vendor.id] || bookings.match(identity)) return false
      bookings.remember(identity, identity.name)
    }
  }
  const seen = new Set<string>()
  const newIds = new Set<string>()
  const counts = new Map<string, number>()
  for (const a of existing.values()) {
    if (!prior.has(a.tableId)) counts.set(a.vendorId, (counts.get(a.vendorId) ?? 0) + 1)
  }
  const affected = new Set<VendorAssignment['vendorId']>()
  for (const { id, tableId, vendorId } of proposed) {
    const old = existing.get(tableId)
    const table = state.tables[tableId]
    const vendor = command.type === 'APPLY_IMPORT' ? incoming.get(vendorId) : state.vendors[vendorId]
    if (!table || !vendor || seen.has(tableId) || old?.id !== prior.get(tableId)
      || old?.vendorId === vendorId || state.vendorAssignments[id] || newIds.has(id)) return false
    newIds.add(id)
    seen.add(tableId)
    affected.add(vendorId)
    counts.set(vendorId, (counts.get(vendorId) ?? 0) + 1)
    const name = vendorDisplayName(vendor)
    if (old) warnings.push('Replace ' + describe(old) + ' with ' + name)
    if (Boolean(table.premium) !== Boolean(vendor.premium)) {
      if (command.type === 'APPLY_IMPORT') return false
      warnings.push(table.label + ' · ' + (table.premium ? 'Premium table for standard' : 'Standard table for premium') + ' vendor ' + name)
    }
  }
  if (replaces.some(a => !seen.has(a.tableId))) return false
  for (const id of affected) {
    const vendor = incoming.get(id) ?? state.vendors[id]
    const count = counts.get(id)!
    if (command.type === 'APPLY_IMPORT' && count !== vendor.tablesNeeded) return false
    if (count > vendor.tablesNeeded) warnings.push(vendorDisplayName(vendor) + ' would have ' + count + ' tables but requested ' + vendor.tablesNeeded + '.')
  }
  return approve(warnings)
}
