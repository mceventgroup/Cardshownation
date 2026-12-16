import { vendorDisplayName } from '../lib/vendor-resolution'
import type { Vendor } from './types'

export function bookingKey(text?: string | null) {
  return text?.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ') ?? ''
}

type Identity = Pick<Vendor, 'name' | 'email' | 'orderFingerprint' | 'additionalOrderFingerprints'>

/** The preview, commit and redo must agree on which rows already exist. */
export function bookingIndex(vendors: readonly Vendor[]) {
  const emails = new Map<string, string>()
  const names = new Map<string, string>()
  const orders = new Map<string, string>()
  function remember(v: Identity, source: string) {
    if (v.orderFingerprint) orders.set(v.orderFingerprint, source)
    for (const id of v.additionalOrderFingerprints ?? []) orders.set(id, source)
    if (bookingKey(v.email)) emails.set(bookingKey(v.email), source)
    if (bookingKey(v.name)) names.set(bookingKey(v.name), source)
  }
  function match(v: Identity) {
    const order = (v.orderFingerprint && orders.get(v.orderFingerprint))
      || v.additionalOrderFingerprints?.map(id => orders.get(id)).find(Boolean)
    const email = emails.get(bookingKey(v.email))
    const name = names.get(bookingKey(v.name))
    if (order) return 'Order matches ' + order
    if (email) return 'Email matches ' + email
    if (name) return 'Public name matches ' + name
    return null
  }
  for (const vendor of vendors) {
    const name = vendorDisplayName(vendor)
    remember({ ...vendor, name }, name + ' on the roster (' + vendor.tablesNeeded + ' requested)')
  }
  return { remember, match }
}

/** A category can also be inventory text. Only interpret tier words as tiers. */
export function bookingTier(value: string, header = ''): string {
  const key = bookingKey(value)
  if (/^(premium|is[ _]premium|table[ _](type|tier)|tier|booth type)$/i.test(header)) {
    if (/^(yes|true|1|y)$/.test(key)) return 'Premium'
    if (/^(no|false|0|n)$/.test(key)) return 'Standard'
    if (key && !/\b(premium|standard|regular)\b/.test(key)) return 'Check tier'
  }
  if (/\b(non[- ]?premium|not premium)\b/.test(key)) return 'Standard'
  if (/\bpremium\b/.test(key)) return /\b(standard|regular)\b/.test(key) ? 'Check tier' : 'Premium'
  if (/^(standard|regular)( tables?)?$/.test(key)) return 'Standard'
  return value.trim()
}
