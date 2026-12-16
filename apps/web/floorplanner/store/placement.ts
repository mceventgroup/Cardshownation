import type { LayoutCommand } from '../domain/commands'
import { bookingIndex } from '../domain/booking-identity'
import { vendorDisplayName } from '../lib/vendor-resolution'
import { needs } from '../domain/operations'
import { holdReasons } from '../domain/types'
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
export function approvePlacement(state: EditorState, command: LayoutCommand, notify?: (message: string) => void): boolean {
  const warnings: string[] = []
  if (command.type === 'SET_TABLE_HOLD') {
    const occupied = new Set(Object.values(state.vendorAssignments).map(a => a.tableId))
    return command.changes.length > 0 && command.changes.every(({ id, before, after }) =>
      state.tables[id] && state.tables[id].hold === before && !occupied.has(id)
      && (after === undefined || holdReasons.includes(after)))
  }
  const describe = (a: VendorAssignment) =>
    state.tables[a.tableId]?.label + ' · ' + (state.vendors[a.vendorId] ? vendorDisplayName(state.vendors[a.vendorId]) : a.vendorName)
  const locked = (a: VendorAssignment) => !!state.vendors[a.vendorId]?.locked
  if (command.type === 'REMOVE_VENDORS' && command.vendors.some(v=>state.vendors[v.id]?.locked)) return false
  if (command.type === 'UPDATE_VENDOR_ASSIGNMENT') {
    const current = state.vendorAssignments[command.assignmentId]
    return !!current && [command.prev, command.next].every(patch =>
      patch.vendorId === undefined || patch.vendorId === current.vendorId)
  }
  if (command.type === 'CLEAR_VENDOR_ASSIGNMENTS') {
    const assignments = command.assignments
    if (assignments.length === 0 || new Set(assignments.map(a => a.id)).size !== assignments.length
      || assignments.some(a => !state.tables[a.tableId] || locked(a) || !isCurrent(state, a))) return false
    const count = assignments.length
    const vendors = new Set(assignments.map(a => a.vendorId)).size
    return typeof window !== 'undefined' && window.confirm(
      `Clear assignments from ${count} selected table${count === 1 ? '' : 's'} (${vendors} vendor${vendors === 1 ? '' : 's'})?

Only these table assignments will be removed. Tables, vendor bookings, and assignments outside the selection will stay. Undo restores the entire batch.`)
  }
  if (command.type === 'CLEAR_VENDOR_ASSIGNMENT') {
    return !locked(command.assignment) && isCurrent(state, command.assignment) && approve(['Clear table ' + describe(command.assignment) + '?'])
  }
  if (command.type === 'DELETE_TABLES' || command.type === 'DELETE_ROW') {
    if (command.tables.some(t => state.tables[t.id]?.hold)) return false
    const ids = new Set(command.tables.map(t => t.id))
    const current = Object.values(state.vendorAssignments).filter(a => ids.has(a.tableId))
    if (current.some(locked)) return false
    const snapshots = new Set(command.affectedAssignments.map(a => a.id))
    if (snapshots.size !== current.length || !current.every(a => snapshots.has(a.id))
      || !command.affectedAssignments.every(a => isCurrent(state, a))) return false
    return approve(current.map(a => 'Delete assigned table ' + describe(a) + '?'))
  }
  if (command.type === 'SET_TABLE_PREMIUM') {
    const ids = new Set(command.tableIds)
    for (const id of ids) if (!state.tables[id] || state.tables[id].premium !== command.prev[id]) return false
    for (const a of Object.values(state.vendorAssignments)) {
      if (ids.has(a.tableId) && locked(a)) return false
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
  if (replaces.some(locked)) return false
  const prior = new Map(replaces.map(a => [a.tableId, a.id]))
  if (prior.size !== replaces.length || !replaces.every(a => isCurrent(state, a))) return false
  const incoming = new Map(command.type === 'APPLY_IMPORT' ? command.createdVendors.map(v => [v.id, v]) : [])
  if (command.type === 'APPLY_IMPORT') {
    if ((!incoming.size && !command.changes?.length) || incoming.size !== command.createdVendors.length || incoming.size + Object.keys(state.vendors).length > 5000) return false
    const updates = new Map((command.changes ?? []).map(change=>[change.before.id,change]))
    if (updates.size !== (command.changes?.length ?? 0)) return false
    const edited = new Set<string>()
    for (const {before,after} of updates.values()) {
      if (JSON.stringify(state.vendors[before.id]) !== JSON.stringify(before) || before.id !== after.id || !Number.isInteger(after.tablesNeeded) || after.tablesNeeded < 0 || after.tablesNeeded > 5000) return false
      if ([true,false].some(tier=>needs(before,tier)!==needs(after,tier))) {
        if (before.locked) return false
        if (after.premiumTables!==undefined && (!Number.isInteger(after.premiumTables) || after.premiumTables<1 ||
          after.premiumTables>=after.tablesNeeded || after.premium)) return false
        edited.add(before.id)
      }
    }
    const seatCounts = new Map<string,number>()
    for (const a of existing.values()) if (edited.has(a.vendorId)) {
      const tier = state.tables[a.tableId]?.premium
      const key = a.vendorId + ':' + tier
      const count = (seatCounts.get(key) ?? 0) + 1
      if (count > needs(updates.get(a.vendorId)!.after,tier)) return false
      seatCounts.set(key,count)
    }
    const bookings = bookingIndex(Object.values(state.vendors).map(v => updates.get(v.id)?.after ?? v))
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
    if (!table || table.hold || !vendor || vendor.locked || seen.has(tableId) || old?.id !== prior.get(tableId)
      || old?.vendorId === vendorId || state.vendorAssignments[id] || newIds.has(id)) return false
    newIds.add(id)
    seen.add(tableId)
    affected.add(vendorId)
    counts.set(vendorId, (counts.get(vendorId) ?? 0) + 1)
    const name = vendorDisplayName(vendor)
    if (old) warnings.push('Replace ' + describe(old) + ' with ' + name)
    if (vendor.premiumTables) {
      const count = [...existing.values()].filter(a=>a.vendorId===vendorId && !prior.has(a.tableId) && state.tables[a.tableId].premium===table.premium).length
        + proposed.filter(a=>a.vendorId===vendorId && state.tables[a.tableId]?.premium===table.premium).length
      if (count > needs(vendor,table.premium)) return false
    } else if (Boolean(table.premium) !== Boolean(vendor.premium)) {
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
  // Manual placements on vacant tables can be undone without displacing anyone.
  // Keep confirmation for replacements and all non-interactive callers.
  if (warnings.length && notify && command.type !== 'APPLY_IMPORT' && command.manualPlacement
    && !replaces.length && affected.size === 1) {
    const details = warnings.length <= 2 ? warnings.join('. ') : warnings.length + ' booking warnings. Check the show desk.'
    notify('Assigned. ' + details + ' Use Undo to reverse.')
    return true
  }
  return approve(warnings)
}
