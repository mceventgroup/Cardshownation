import type { TableObject, Vendor, VendorAssignment } from './types'

export type BookingChange = { before: Vendor; after: Vendor }
export const premiumNeed = (v: Vendor) => v.premiumTables ?? (v.premium ? v.tablesNeeded : 0)
export const needs = (v: Vendor, premium: boolean) => premium ? premiumNeed(v) : v.tablesNeeded - premiumNeed(v)
export function withTiers(v: Vendor, standard: number, premium: number): Vendor {
  const copy = {...v, tablesNeeded: standard + premium, premium: premium > 0 && standard === 0}
  if (standard && premium) copy.premiumTables = premium
  else delete copy.premiumTables
  if (!v.category || /^(standard|premium|mixed)$/i.test(v.category))
    copy.category = copy.premiumTables ? 'Mixed' : copy.premium ? 'Premium' : 'Standard'
  return copy
}
export function due(v: Vendor) {
  return v.totalCents == null ? null : v.totalCents - (v.depositCents ?? 0) - (v.cashCents ?? 0)
}
export function reviewShow(tables: Record<string, TableObject>, vendors: Record<string, Vendor>, assignments: Record<string, VendorAssignment>) {
  const occupied = new Set<string>()
  const byVendor = new Map<string, TableObject[]>()
  let conflicts = 0
  for (const a of Object.values(assignments)) {
    const table = tables[a.tableId]
    if (!table || !vendors[a.vendorId] || table.hold || occupied.has(a.tableId)) conflicts++
    if (!table) continue
    occupied.add(a.tableId)
    const group = byVendor.get(a.vendorId) ?? []
    group.push(table)
    byVendor.set(a.vendorId,group)
  }
  const available = Object.values(tables).filter(t => !t.hold && !occupied.has(t.id))
  const rows = Object.values(vendors).map(v => {
    const seats = byVendor.get(v.id) ?? []
    const premium = seats.filter(t => t.premium).length
    const standard = seats.length - premium
    const shortP = needs(v,true) - premium
    const shortS = needs(v,false) - standard
    return {v,seats,premium,standard,shortP,shortS,issue:shortP !== 0 || shortS !== 0}
  }).sort((a,b) => (a.v.registeredAt ?? Infinity) - (b.v.registeredAt ?? Infinity))
  const capacity = [false,true].map(tier => {
    const open = available.filter(t => t.premium === tier).length
    const needed = rows.reduce((n,r)=>n+Math.max(0,tier?r.shortP:r.shortS),0)
    return {tier:tier?'Premium':'Standard', open, needed, remaining:open-needed}
  })
  return { rows, capacity, conflicts, held:Object.values(tables).filter(t => t.hold) }
}
