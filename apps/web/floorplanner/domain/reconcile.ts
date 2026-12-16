import type { Vendor, VendorAssignment, TableObject } from './types'
import type { OrderLine } from './vendor-converter'
import { bookingKey } from './booking-identity'
import { vendorDisplayName } from '../lib/vendor-resolution'
import { needs, reviewShow, withTiers, type BookingChange } from './operations'

export interface Proposal {
  vendor: Vendor
  reason: string
  change?: BookingChange
  records: number[]
}
export function reconcile(lines: OrderLine[], vendors: Record<string,Vendor>, tables: Record<string,TableObject>, assignments:Record<string,VendorAssignment>) {
  const byOrder = new Map<string,Vendor>()
  const byContact = new Map<string,Vendor|null>()
  const key = (email:string,name:string) => JSON.stringify([bookingKey(email),bookingKey(name)])
  const orders = (v:Vendor) => [v.orderFingerprint,...(v.additionalOrderFingerprints ?? [])].filter((x): x is string => !!x)
  for (const v of Object.values(vendors)) {
    for (const id of orders(v)) byOrder.set(id,v)
    if (v.email) {
      const contact = key(v.email,vendorDisplayName(v))
      byContact.set(contact,byContact.has(contact) ? null : v)
    }
  }
  const groups = new Map<string,OrderLine[]>()
  for (const line of lines) {
    if (!line.orderFingerprint || line.combinedInto || (line.excluded && !line.blocked) || line.blocked === 'Not a table reservation') continue
    const d = line.data
    const name = d.companyName || [d.vendorName,d.vendorLastName].filter(Boolean).join(' ')
    const v = byOrder.get(line.orderFingerprint) ?? byContact.get(key(d.email,name))
    if (!v) continue
    const group = groups.get(v.id) ?? []
    group.push(line)
    groups.set(v.id,group)
  }
  const result: Proposal[] = []
  for (const {v,standard,premium} of reviewShow(tables,vendors,assignments).rows) {
    const group = groups.get(v.id)
    if (!group) continue
    const records = group.map(l=>l.record)
    const flag = (reason:string) => result.push({vendor:v,records,reason})
    const prior = orders(v)
    const ids = group.map(l=>l.orderFingerprint!)
    const complete = prior.every(id=>ids.includes(id))
    const extra = group.filter(l=>!prior.includes(l.orderFingerprint!))
    const additionsOnly = extra.length === group.length && prior.length > 0
    if (!prior.length) { flag('No saved order ID. Check this vendor manually.'); continue }
    if (ids.length !== new Set(ids).size || (!complete && !additionsOnly)) {
      flag('Multiple lines or incomplete order history. Verify the booking manually.'); continue
    }
    let s = additionsOnly ? needs(v,false) : 0, p = additionsOnly ? needs(v,true) : 0
    const payments = new Set<string>()
    let blocked = '', cancelled = false, refund = false
    for (const l of group) {
      const d = l.data
      if (l.blocked && /cancel|void|fail|trash/.test((l.status+' '+l.blocked).toLowerCase())) {
        if (!prior.includes(l.orderFingerprint!)) blocked = 'Cancelled additional order.'
        cancelled = true
        continue
      }
      if (l.blocked === 'Refund recorded' && l.netQuantity && prior.includes(l.orderFingerprint!)) refund = true
      else if (l.blocked) { blocked = l.blocked + '. Review manually.'; break }
      if (!/^\d+(\.0+)?$/.test(d.quantity) || !/^(standard|premium)$/i.test(d.vendorCategory)
        || (!Number(d.quantity) && !l.blocked) || d.tableNumber && !prior.includes(l.orderFingerprint!)) {
        blocked = 'Verify tier, table labels and quantity manually.'; break
      }
      if (d.vendorCategory.toLowerCase()==='premium') p += Number(d.quantity)
      else s += Number(d.quantity)
      payments.add(d.paymentStatus)
    }
    if (blocked || s+p>5000) { flag(blocked || 'Check quantity.'); continue }
    const after = withTiers(v,s,p)
    const payment = group[0].data.paymentStatus
    if (!additionsOnly && !refund && !cancelled && payments.size===1 && /^(paid|unpaid|partial|comped)$/.test(payment))
      after.paymentStatus = payment as Vendor['paymentStatus']
    if (extra.length) after.additionalOrderFingerprints = [...(v.additionalOrderFingerprints ?? []),...extra.map(l=>l.orderFingerprint!)]
    const dates = group.flatMap(l=>l.registeredAt == null ? [] : [l.registeredAt])
    if (dates.length) after.registeredAt = Math.min(v.registeredAt ?? Infinity,...dates)
    if (after.paymentStatus!==v.paymentStatus && v.totalCents!=null) {
      flag('Payment differs from the recorded amounts. Verify deposits and cash in Show desk.')
      continue
    }
    const movement = needs(v,false)!==s || needs(v,true)!==p
    if (!movement && after.paymentStatus===v.paymentStatus && !extra.length && after.registeredAt===v.registeredAt) {
      if (refund || cancelled) flag('Review the refund or cancellation. Quantities are unchanged.')
      continue
    }
    const reason = cancelled ? 'Cancellation' : refund ? 'Refund · verify net quantity' : extra.length ? 'Additional purchase · verify order' : 'Order correction'
    if (movement && (v.locked || s<standard || p<premium)) {
      flag(reason + ' · ' + s + ' standard, ' + p + ' premium requested. Review locked or assigned tables first.')
      continue
    }
    result.push({vendor:v,records,reason,change:{before:v,after}})
  }
  return result
}
