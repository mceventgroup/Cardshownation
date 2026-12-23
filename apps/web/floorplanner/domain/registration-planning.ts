import { bookingKey } from './booking-identity'
import { autoAssignVendors } from './auto-assign'
import { csvImportModule } from './csv-import.impl'
import { needs, withTiers } from './operations'
import { previewSource, type OrderLine } from './vendor-converter'
import { vendorDisplayName } from '../lib/vendor-resolution'
import type { TableObject, UserId, Vendor, VendorAssignment } from './types'
import { createAssignmentId, createImportSessionId, createVendorId } from '../lib/id'
import { DRAFT_LAYOUT_ID } from '../lib/defaults'

export type PlanningMode = 'next' | 'sync'
export type Roster = { vendors: Record<string, Vendor>, vendorAssignments: Record<string, VendorAssignment> }
export type Floor = Roster & { tables: Record<string, TableObject> }
export type Registration = { vendor: Vendor, records: number[], request: string }
export type Decision = { match?: string, combine?: boolean, move?: boolean, reason?: string, release?: string[], expand?: boolean }
export type Choices = Record<number, Decision>
export const planningColors = { returning: '#86efac', changed: '#fdba74', new: '#93c5fd', move: '#d8b4fe', open: '#ffffff' }
export function planningKey(v?: Vendor | null) {
  return v?.moveRequested ? 'move' : v?.planningStatus ?? (v ? 'returning' : 'open')
}
const contact = (v:Vendor) => bookingKey([v.firstName,v.lastName].filter(Boolean).join(' '))
const name = (v:Vendor) => bookingKey(vendorDisplayName(v))
const email = (v:Vendor) => bookingKey(v.email)
const orders = (v:Vendor) => [v.orderFingerprint,...v.additionalOrderFingerprints ?? []].filter((id): id is string => !!id)

// This is a snapshot of one show's orders. Never add a previous show's quantities.
export function readRegistrations(lines: OrderLine[]) {
  const active = lines.filter(l => !l.blocked && !l.excluded)
  const {parsed,mapping} = previewSource(active)
  const session = csvImportModule.buildSession(parsed,mapping,[],[],DRAFT_LAYOUT_ID,'user' as UserId,createImportSessionId())
  const groups = new Map<string, Registration>()
  const issues: {record:number, message:string}[] = []
  for (const row of session.rows) {
    const line = active[row.rowIndex]
    const v = row.mapped
    if (row.conflict && row.conflict.type !== 'duplicate-vendor') {
      issues.push({record:line.record,message:row.conflict.message})
      continue
    }
    const key = JSON.stringify([bookingKey(v.email),bookingKey(v.vendorName),bookingKey(v.firstName),bookingKey(v.lastName)])
    const prior = groups.get(key)
    const payment = (v.paymentStatus || 'unknown') as Vendor['paymentStatus']
    const base: Vendor = prior?.vendor ?? {
      id:createVendorId(), name:v.vendorName, companyName:v.companyName, firstName:v.firstName, lastName:v.lastName,
      email:v.email, category:v.vendorCategory, tableSize:v.tableSize, inventory:v.inventory,
      notes:v.notes, paymentStatus:payment, cases:0, tablesNeeded:0, premium:false,
    }
    const ids = [...new Set([...orders(base), ...v.orderFingerprint ? [v.orderFingerprint] : []])]
    const premium = v.vendorCategory?.toLowerCase() === 'premium' ? v.quantity : v.premiumTables ?? 0
    const vendor = withTiers(base, needs(base,false)+v.quantity-premium, needs(base,true)+premium)
    if (ids.length) vendor.orderFingerprint = ids[0]
    if (ids.length > 1) vendor.additionalOrderFingerprints = ids.slice(1)
    if (v.registeredAt != null) vendor.registeredAt = Math.min(base.registeredAt ?? Infinity,v.registeredAt)
    if (base.paymentStatus !== payment) vendor.paymentStatus = 'unknown'
    groups.set(key, {vendor, records:[...prior?.records ?? [],line.record], request:line.moveRequest || prior?.request || ''})
  }
  return { groups:[...groups.values()], issues }
}

function identities(v: Vendor) {
  return [email(v) && 'e:'+email(v),name(v) && 'n:'+name(v),contact(v) && 'c:'+contact(v)].filter(Boolean)
}
function indexByIdentity(vendors: Vendor[], sync:boolean) {
  const index = new Map<string,Set<Vendor>>()
  for (const v of vendors) {
    for (const key of [...identities(v), ...sync ? orders(v).map(o=>'o:'+o) : []]) {
      if (!index.has(key)) index.set(key,new Set())
      index.get(key)!.add(v)
    }
  }
  return index
}

export function compareRegistrations(floor: Floor, groups: Registration[], mode: PlanningMode,
  choices: Choices = {}, removals = new Set<string>()) {
  const sync = mode === 'sync'
  const previous = Object.values(floor.vendors)
  const index = indexByIdentity(previous,sync)
  const incoming = indexByIdentity(groups.map(g=>g.vendor),true)
  const seats = new Map<string, VendorAssignment[]>()
  const occupied = new Set<string>()
  const errors: string[] = []
  for (const a of Object.values(floor.vendorAssignments)) {
    if (!floor.vendors[a.vendorId] || !floor.tables[a.tableId] || occupied.has(a.tableId) || floor.tables[a.tableId].hold)
      errors.push('Resolve missing, held or duplicate assignments on the original map first.')
    occupied.add(a.tableId)
    if (!seats.has(a.vendorId)) seats.set(a.vendorId,[])
    seats.get(a.vendorId)!.push(a)
  }
  const claimed = new Set<string>()
  const next: Roster = {vendors:{},vendorAssignments:{}}
  const expand: Record<string,Vendor> = {}
  const rows = groups.map(({vendor:v,records,request})=>{
    const choice = choices[records[0]] ?? {}
    const candidates = new Set<Vendor>()
    const keys = [...identities(v), ...sync ? orders(v).map(o=>'o:'+o) : []]
    for (const k of keys) for (const hit of index.get(k) ?? []) candidates.add(hit)
    const [hit] = candidates
    const overlap = identities(v).some(k=>(incoming.get(k)?.size ?? 0)>1)
    const duplicateOrder = orders(v).some(o=>(incoming.get('o:'+o)?.size ?? 0)>1)
    const exact = hit && candidates.size === 1 && !overlap &&
      ((!!email(v) && email(v) === email(hit) && (name(v) === name(hit) || (!!contact(v) && contact(v) === contact(hit)))) ||
       (sync && orders(v).some(id=>orders(hit).includes(id)) && name(v) === name(hit) && email(v) === email(hit)))
    const match = choice.match ?? (exact ? hit.id : candidates.size || overlap ? '' : '+')
    const old = match && match !== '+' ? floor.vendors[match] : undefined
    const assigned = old ? seats.get(old.id) ?? [] : []
    const changed = !!old && [false,true].some(t=>needs(old,t)!==needs(v,t))
    const problems: string[] = []
    if (!match) problems.push('Choose a match or a new vendor.')
    if (old && claimed.has(old.id)) problems.push('This vendor is matched twice.')
    if (old) claimed.add(old.id)
    if (records.length>1 && !choice.combine) problems.push('Verify these are separate purchases.')
    if (duplicateOrder) problems.push('The same order has different contacts. Correct or exclude the extra row.')
    const freshRequest = !!request && (!sync || request !== old?.lastMoveRequest)
    const move = choice.move ?? (freshRequest || !!(sync && old?.moveRequested))
    const reason = choice.reason ?? (freshRequest ? request : sync ? old?.moveReason ?? '' : '')
    const released = new Set(choice.release ?? [])
    const kept = assigned.filter(a=>!released.has(a.id))
    const over = [false,true].filter(t=>assigned.filter(a=>!!floor.tables[a.tableId]?.premium===t).length > needs(v,t))
    for (const t of [false,true]) {
      const count = (list:VendorAssignment[])=>list.filter(a=>!!floor.tables[a.tableId]?.premium===t).length
      if (count(kept) !== Math.min(count(assigned), needs(v,t))) problems.push('Select exactly '+Math.max(0,count(assigned)-needs(v,t))+' '+(t?'premium':'standard')+' tables to release.')
    }
    if (sync && old?.locked && changed) problems.push('Unlock this booking in Show desk before changing quantities.')
    const id = old?.id ?? v.id
    const status = !old ? 'new' : changed ? 'changed' : sync ? old.planningStatus ?? 'returning' : 'returning'
    const result: Vendor = {
      ...(sync ? old : {}), ...v, id,
      planningStatus:status, moveRequested:move, moveReason:move ? reason.trim().slice(0,300) : '',
      lastMoveRequest:request || (sync ? old?.lastMoveRequest : undefined),
      locked:sync ? !!old?.locked : !!old && !changed && !move && kept.length === v.tablesNeeded,
    }
    if (!v.premiumTables) delete result.premiumTables
    if (sync && old) {
      // Keep desk accounting and organizer annotations when an export omits them.
      if (old.totalCents != null || v.paymentStatus === 'unknown') result.paymentStatus = old.paymentStatus
      result.notes = old.notes || v.notes
      result.inventory = v.inventory || old.inventory
      result.tableSize = v.tableSize || old.tableSize
      if (v.orderFingerprint) result.additionalOrderFingerprints = v.additionalOrderFingerprints
    }
    next.vendors[id] = result
    for (const a of kept) next.vendorAssignments[a.id] = {
      ...a, vendorName:v.name, vendorCategory:v.category, paymentStatus:result.paymentStatus,
      ...sync ? {} : {notes:null, colorOverride:null, importSessionId:null},
    }
    if (old && changed && kept.length && v.tablesNeeded > kept.length && !move && choice.expand!==false &&
        [false,true].every(t=>!needs(v,t)||kept.some(a=>!!floor.tables[a.tableId]?.premium===t))) expand[id]=result
    return {records, old, result, assigned, kept, over, match, candidates:[...candidates], problems, changed,
      additions:[] as string[], kind: !match ? 'review' : move ? 'move' : !old ? 'new' : changed ? 'changed' : 'returning'}
  })
  const missing = previous.filter(v=>!claimed.has(v.id)).map(v=>{
    const assigned = seats.get(v.id) ?? []
    const remove = !sync || (removals.has(v.id) && !v.locked)
    if (!remove) {
      next.vendors[v.id] = v
      for (const a of assigned) next.vendorAssignments[a.id] = a
    }
    return {v, assigned, remove}
  })
  const byId = new Map(rows.map(row=>[row.result.id,row]))
  for (const a of autoAssignVendors(floor.tables,expand,next.vendorAssignments).assignments) {
    const id = createAssignmentId()
    next.vendorAssignments[id] = {...a,id,layoutId:DRAFT_LAYOUT_ID,notes:null,colorOverride:null,importSessionId:null}
    byId.get(a.vendorId)!.additions.push(floor.tables[a.tableId].label)
  }
  const roster = Object.values(next.vendors)
  const total = roster.reduce((n,v)=>n+v.tablesNeeded,0)
  if (total>5000 || roster.length>5000) errors.push('The limit is 5,000 tables and vendors.')
  if (!groups.length && (!sync || !missing.some(m=>m.remove))) errors.push('No active registrations selected.')
  for (const row of rows) if (row.problems.length) errors.push(row.result.name+' · '+row.problems[0])
  return {rows,missing,next,total,errors}
}
