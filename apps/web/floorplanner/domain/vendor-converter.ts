import { due, needs } from './operations'
import { registrationTime } from './registration'
import Papa from 'papaparse'
import { bookingIndex, bookingKey, bookingTier } from './booking-identity'
import type { TableObject, Vendor, VendorAssignment } from './types'
import { vendorDisplayName } from '../lib/vendor-resolution'
import type { ParsedCSV } from './csv-import'
import { csvImportModule, expandTableNumbers } from './csv-import.impl'
import type { FieldMapping, ImportRow } from './document'

export const fields: Record<keyof FieldMapping, string> = {
  vendorName: 'First Name', vendorLastName: 'Last Name', companyName: 'Company',
  email: 'Email', quantity: 'Quantity', vendorCategory: 'Category', tableSize: 'Table Size',
  inventory: 'Inventory', notes: 'Notes', paymentStatus: 'Payment Status',
  tableNumber: 'Table Number', color: 'Color', section: 'Section',
}
export const filters = {
  variation: 'Item variation', product: 'Product or item', event: 'Show or event', order: 'Order ID',
  registered: 'Registration date', status: 'Order status', cancel: 'Cancellation date', refund: 'Refund amount',
}
export type SourceMapping = FieldMapping & Record<keyof typeof filters, string | null>
export type OrderLine = {
  moveRequest?: string
  record: number
  registeredAt?: number
  premiumTables?: number
  netQuantity?: boolean
  product: string
  order: string
  orderFingerprint?: string
  additionalOrderFingerprints?: string[]
  combinedInto?: number
  variation: string
  status: string
  excluded: boolean
  blocked: string
  data: Record<keyof FieldMapping, string>
}

export function detectSource(headers: string[]) {
  const find = (pattern: RegExp) => headers.find(h => pattern.test(h.toLowerCase().replace(/[^a-z0-9]/g, ''))) ?? null
  const shopify = Boolean(find(/^lineitemquantity$/) && find(/^name$/))
  const provider = shopify ? 'Shopify' : find(/^transactionid$/) ? 'Square' :
    find(/^(billing(firstname|email|company)|companybilling|emailbilling)$/) ? 'WooCommerce / billing' : 'Custom CSV'
  const mapping: SourceMapping = {
    ...csvImportModule.detectColumns(headers).fieldMapping,
    variation: find(/^(variation|variationname|itemvariation|productvariation|lineitemvarianttitle|variant|variantname)$/),
    // WooCommerce places "Item #" before "Item Name". Punctuation removal turns it into "item".
    product: find(/^(lineitemname|itemname|productname|productnamemain|producttitle|tickettype|itemtitle)$/)
      ?? headers.find(h => /^(item|product)$/i.test(h.trim())) ?? find(/^(sku|lineitemsku|description)$/),
    event: find(/^(show|showname|event|eventname|showdate|eventdate|eventid|showid|venuedate)$/),
    order: shopify ? find(/^name$/) : find(/^(ordernumber|orderid|order|transactionid|ordername|receiptnumber|bookingid)$/),
    registered: find(/^(registrationdate|registeredat|registrationtime|datecreated|createdat|orderdate|orderdatetime|transactiondate|purchasedate|bookingdate)$/),
    status: find(/^(orderstatus|status)$/) ?? find(/^fulfillmentstatus$/),
    cancel: find(/^(cancelledat|canceledat|datecancelled|datecanceled|cancellationdate)$/),
    refund: find(/^(order)?(refundedamount|amountrefunded|refundamount|refunds)$/),
  }
  // Prefer the item quantity and explicit tier over order totals and general
  // store categories, regardless of column position.
  mapping.quantity = find(/^(lineitemquantity|itemquantity|itemqty|productquantity|quantityrefund|tablesneeded|numberoftables|tablecount)$/)
    ?? mapping.quantity ?? find(/^quantitypurchased$/)
  mapping.vendorCategory = find(/^(tabletype|tabletier|premium|ispremium|tier|boothtype)$/) ?? mapping.vendorCategory
  mapping.vendorName = find(/^(billingfirstname|firstnamebilling|billingname|customergivenname|givenname)$/) ?? mapping.vendorName
  mapping.vendorLastName ??= find(/^(familyname|customerfamilyname)$/)
  mapping.companyName ??= find(/^(storename|vendorbusinessname)$/)
  mapping.email = find(/^(billingemail|emailbilling|customeremail|customeremailaddress|buyeremail)$/) ?? mapping.email
  mapping.paymentStatus = find(/^(paymentstatus|financialstatus|paymentstate)$/) ?? mapping.paymentStatus
  mapping.tableSize ??= find(/^tablelength$/)
  if (mapping.inventory === mapping.product) mapping.inventory = null
  mapping.inventory ??= find(/^(productssold|whatdoyousell)$/)
  if (mapping.product || mapping.order) mapping.notes = null
  if (shopify) {
    mapping.vendorName = find(/^billingname$/) ?? mapping.vendorName
    mapping.quantity = find(/^lineitemquantity$/)
  }
  return { provider, mapping, shopify }
}

export function valueOf(row: Record<string, string>, header: string | null) {
  return header ? (row[header] ?? '').replace(/[\t\r\n]+/g, ' ').trim() : ''
}

function saleIssue(status: string, cancellation: string, refund: string) {
  if (cancellation && !/^(no|0|false|n\/a)$/i.test(cancellation)) return 'Cancelled'
  if (refund && !/^\$?0+(?:\.0+)?$/.test(refund)) return 'Refund recorded'
  return /cancel|refund|void|fail|chargeback|disput|declin|trash|returned/i.test(status) ? 'Check order status' : ''
}

export function convertOrders(
  source: ParsedCSV, mapping: SourceMapping,
  options: { event: string; products: Set<string>; inherit: boolean; oneEach: boolean; size: string },
): OrderLine[] {
  const { event, products, inherit, oneEach, size } = options
  const inShow = (r: Record<string, string>) => !mapping.event || (event && valueOf(r, mapping.event) === event)
  const orderInfo = new Map<string, { contact: Partial<OrderLine['data']>; blocked: string }>()
  const issue = (r: Record<string, string>) => saleIssue(
    valueOf(r, mapping.status) + ' ' + valueOf(r, mapping.paymentStatus), valueOf(r, mapping.cancel), valueOf(r, mapping.refund))
  // Repeated Shopify order rows carry contact fields only on the first line.
  // Never fill down by row position or propagate data from another event.
  for (const r of source.rows) {
    const id = bookingKey(valueOf(r, mapping.order))
    if (!id || !inShow(r)) continue
    const info = orderInfo.get(id) ?? { contact: {} as Partial<OrderLine['data']>, blocked: '' }
    info.blocked ||= issue(r)
    if (inherit) for (const k of ['vendorName','vendorLastName','companyName','email','paymentStatus'] as const) {
      const value = valueOf(r, mapping[k])
      if (!value) continue
      if (info.contact[k] && info.contact[k].toLowerCase() !== value.toLowerCase()) info.blocked = 'Conflicting order details'
      info.contact[k] = value
    }
    orderInfo.set(id, info)
  }
  const lines: OrderLine[] = []
  const moveColumn = source.headers.find(h => /^(move requested|move request|request to move|move reason|placement request)$/i.test(h.trim()))
  for (const [i, r] of source.rows.entries()) {
    const product = valueOf(r, mapping.product)
    if (!inShow(r) || (mapping.product && !products.has(product))) continue
    const order = valueOf(r, mapping.order)
    const info = orderInfo.get(bookingKey(order))
    const variation = valueOf(r, mapping.variation)
    const read = (k: keyof FieldMapping) => valueOf(r, mapping[k]) || info?.contact[k] || ''
    const data = Object.fromEntries((Object.keys(fields) as (keyof FieldMapping)[]).map(k => [k, read(k)])) as OrderLine['data']
    if (!mapping.quantity) {
      const count = expandTableNumbers(data.tableNumber).length
      data.quantity = oneEach ? '1' : count ? String(count) : ''
    }
    if (!data.tableSize) data.tableSize = size
    const item = product + ' ' + variation
    const itemTier = bookingTier(item)
    const rawTier = bookingTier(data.vendorCategory, mapping.vendorCategory ?? '')
    const premium = itemTier === 'Premium'
    const standard = /\b(standard|regular)\b/i.test(item)
    if (itemTier === 'Check tier' || (premium && rawTier === 'Standard') || (standard && rawTier === 'Premium')) {
      data.vendorCategory = 'Check tier'
    } else {
      data.vendorCategory = premium && rawTier !== 'Check tier' ? 'Premium' : rawTier || 'Standard'
    }
    const status = [valueOf(r,mapping.status), data.paymentStatus].filter(Boolean).join(' / ')
    const blocked = info?.blocked || issue(r) || (/\b(balance (due|payment|remaining)|remaining balance|final payment|case rentals?|admission tickets?)\b/i.test(product)
      || /^(balance|admission|case|cases|rental)$/i.test(product) ? 'Not a table reservation' : '')
    if (mapping.product || mapping.order) {
      const pay = data.paymentStatus.toLowerCase().replace(/_/g,' ')
      data.paymentStatus = /deposit|down payment/i.test(item) && ['paid','fully paid','yes','1','full'].includes(pay) ? 'partial'
        : pay === 'partially paid' ? 'partial' : ['fully paid','yes','1','full'].includes(pay) ? 'paid'
        : ['no','0','not paid'].includes(pay) ? 'unpaid' : pay === 'complimentary' ? 'comped'
        : ['paid','partial','unpaid','comped'].includes(pay) ? pay : 'unknown'
    }
    lines.push({ record: i + 1, netQuantity: /^quantity\s*\(-\s*refund\)$/i.test(mapping.quantity ?? ''), registeredAt: registrationTime(valueOf(r, mapping.registered)), order, product, variation, data, status, blocked, excluded: Boolean(blocked) })
    const request = moveColumn && r[moveColumn]?.trim()
    if (request && !/^(no|false|0|none|no preference|same spot|keep my previous location)$/i.test(request))
      lines[lines.length-1].moveRequest = request.slice(0,300)
  }
  return lines
}

// Compute once when entering review. Editing names and quantities must not
// make a repeated order unrecognizable. The raw reference stays in the dialog.
export async function fingerprintOrders(lines: OrderLine[], provider: string) {
  const fingerprints = new Map<string, Promise<string>>()
  const encoder = new TextEncoder()
  return Promise.all(lines.map(async line => {
    const id = bookingKey(line.order)
    if (!id) return line
    if (!fingerprints.has(id)) {
      const bytes = encoder.encode(JSON.stringify([provider, id]))
      fingerprints.set(id, crypto.subtle.digest('SHA-256', bytes).then(buffer =>
        Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, '0')).join('')))
    }
    return { ...line, orderFingerprint: await fingerprints.get(id) }
  }))
}

// A repeat customer can have several real orders. Only offer an explicit
// combination within this file, never an increase to an existing booking.
export function additionalOrders(lines: OrderLine[], rows: ImportRow[], vendors: Vendor[]) {
  const booked = bookingIndex(vendors)
  const first = new Map<string, OrderLine>()
  const suggestions: { original: OrderLine; extra: OrderLine }[] = []
  const counts = new Map<string, number>()
  for (const line of lines) {
    if (line.orderFingerprint) counts.set(line.orderFingerprint, (counts.get(line.orderFingerprint) ?? 0) + 1)
  }
  let index = 0
  for (const line of lines) {
    if (line.excluded || line.blocked) continue
    const row = rows[index++]
    if (!row || !line.orderFingerprint || counts.get(line.orderFingerprint) !== 1 || line.data.tableNumber) continue
    const { email, vendorName: name, vendorCategory, tableSize, paymentStatus } = row.mapped
    if (!email || !name || !/^(premium|standard)$/i.test(vendorCategory ?? '') ||
        booked.match({ name, email, orderFingerprint: line.orderFingerprint })) continue
    const key = JSON.stringify([email,name,vendorCategory,tableSize,paymentStatus,
      line.product.replace(/&amp;/gi, '&'),line.variation].map(bookingKey))
    if (row.status === 'valid') first.set(key,line)
    const original = first.get(key)
    if (original && row.conflict?.type === 'duplicate-vendor' && !line.additionalOrderFingerprints?.length &&
        Number(original.data.quantity) + Number(line.data.quantity) <= 5000) {
      suggestions.push({original, extra:line})
    }
  }
  return suggestions
}

export function combineOrders(lines: OrderLine[], original: OrderLine, extra: OrderLine) {
  const fingerprint = extra.orderFingerprint
  if (!fingerprint || original.excluded || extra.excluded || original.orderFingerprint === fingerprint ||
      original.additionalOrderFingerprints?.includes(fingerprint)) return lines
  return lines.map(line => {
    if (line === original) return {
      ...line, registeredAt: original.registeredAt == null ? extra.registeredAt : Math.min(original.registeredAt, extra.registeredAt ?? Infinity),
      additionalOrderFingerprints: [...(line.additionalOrderFingerprints ?? []), fingerprint],
      data: { ...line.data, quantity: String(Number(line.data.quantity) + Number(extra.data.quantity)) },
    }
    if (line === extra) return { ...line, excluded:true, combinedInto:original.record, blocked:'Included in row ' + original.record }
    return line
  })
}

/** A split needs exactly one row of each tier. Avoid inferring a split from
 * repeated exports, ambiguous contacts, balance payments or assigned seats. */
export function splitPairs(lines:OrderLine[],rows:ImportRow[],vendors:Vendor[]) {
  const booked=bookingIndex(vendors)
  const byContact=new Map<string,{line:OrderLine;row:ImportRow}[]>()
  const counts=new Map<string,number>()
  let i=0
  for(const line of lines) {
    if(line.orderFingerprint)counts.set(line.orderFingerprint,(counts.get(line.orderFingerprint)??0)+1)
    if(line.blocked||line.excluded)continue
    const row=rows[i++]
    if(!row)continue
    const {email,vendorName:name}=row.mapped
    if(!email||!name||booked.match({name,email,orderFingerprint:line.orderFingerprint}))continue
    const key=JSON.stringify([bookingKey(email),bookingKey(name)])
    const group=byContact.get(key)??[]
    group.push({line,row})
    byContact.set(key,group)
  }
  const pairs:{first:OrderLine;second:OrderLine;premium:number;standard:number}[]=[]
  for(const group of byContact.values()) {
    if(group.length!==2||group[0].row.status!=='valid'||group[1].row.conflict?.type!=='duplicate-vendor')continue
    const [{line:first},{line:second}]=group
    const a=first.data,b=second.data
    const same=first.orderFingerprint===second.orderFingerprint
    if([first,second].some(l=>!l.orderFingerprint||counts.get(l.orderFingerprint)!==(same?2:1)||
      l.additionalOrderFingerprints?.length||l.data.tableNumber||!/^\d+$/.test(l.data.quantity)))continue
    if(a.paymentStatus!==b.paymentStatus||a.tableSize!==b.tableSize||
      [a.vendorCategory.toLowerCase(),b.vendorCategory.toLowerCase()].sort().join()!=='premium,standard')continue
    const [premium,standard]=a.vendorCategory.toLowerCase()==='premium'?[+a.quantity,+b.quantity]:[+b.quantity,+a.quantity]
    if(standard>0&&premium>0&&standard+premium<=5000)pairs.push({first,second,standard,premium})
  }
  return pairs
}

export function combineSplit(lines:OrderLine[],pair:ReturnType<typeof splitPairs>[number]) {
  const {first,second,standard,premium}=pair
  return lines.map(line=>line===first?{...line,premiumTables:premium,
    registeredAt:first.registeredAt==null?second.registeredAt:Math.min(first.registeredAt,second.registeredAt??Infinity),
    additionalOrderFingerprints:first.orderFingerprint===second.orderFingerprint?undefined:[second.orderFingerprint!],
    data:{...line.data,quantity:String(standard+premium),vendorCategory:'Mixed'}}:
    line===second?{...line,excluded:true,combinedInto:first.record,blocked:'Included in row '+first.record}:line)
}

export function sheetToCsv(cells: readonly (readonly unknown[])[]) {
  if (cells.length > 5001 || cells.some(row => row.length > 250)) throw new Error('Filter the worksheet to 5,000 rows and 250 columns.')
  const width = cells.reduce((n, row) => Math.max(n, row.length), 0)
  return Papa.unparse(cells.map(row => Array.from({length: width}, (_, i) => {
    const value = row[i]
    if (value instanceof Date) return value.toISOString().replace(/T00:00:00\.000Z$/, '')
    if (value == null) return ''
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
    throw new Error('Unsupported Excel cell value.')
  })))
}

/** Only mapped vendor fields enter the preview. Store IDs and unrelated export columns stay out of the document. */
export function previewSource(lines: OrderLine[]) {
  const mapping = { ...fields }
  const selected = lines.filter(line => !line.excluded && !line.blocked)
  const orderFingerprints = selected.map(line => line.orderFingerprint)
  const additionalOrderFingerprints = selected.map(line => line.additionalOrderFingerprints)
  const rows = selected.map(line =>
    Object.fromEntries((Object.keys(fields) as (keyof FieldMapping)[]).map(k => [fields[k], line.data[k]])))
  return { parsed: { premiumCounts:selected.map(line=>line.premiumTables), registrationTimes: selected.map(line => line.registeredAt), orderFingerprints, additionalOrderFingerprints, headers: Object.values(fields), rows, rowCount: rows.length, parseErrors: [] }, mapping }
}

export const template = [fields.vendorName, fields.vendorLastName, fields.companyName, fields.email, fields.quantity,
  fields.vendorCategory, fields.tableSize, fields.inventory, fields.notes, fields.paymentStatus]

export function plannerCSV(rows: ImportRow[]) {
  const selected = rows.filter(r => r.status === 'valid' || r.conflict?.resolution === 'create-unplaced')
  const placed = selected.some(r => r.targetIds?.length)
  return [placed ? [fields.tableNumber, ...template] : template, ...selected.map(r => {
    const v = r.mapped
    const values = [v.firstName, v.lastName, v.companyName, v.email, String(v.quantity), v.vendorCategory,
      v.tableSize, v.inventory, v.notes, v.paymentStatus].map(value => value ?? '')
    return placed ? [r.targetIds?.length ? v.tableNumber : '', ...values] : values
  })]
}

export function downloadCSV(name: string, rows: string[][]) {
  const a = document.createElement('a')
  const csv = Papa.unparse(rows, { escapeFormulae: /^[\t\r\n]|^\s*[=+@＝＋－＠-]/, newline: '\r\n' }) + '\r\n'
  a.href = URL.createObjectURL(new Blob(['\uFEFF', csv], {type:'text/csv;charset=utf-8'}))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2500)
}

export function vendorReports(tables: Record<string, TableObject>, vendors: Record<string, Vendor>, assignments: Record<string, VendorAssignment>) {
  const staff = [[...template, 'Public name', 'Assigned', 'Still needed', 'Table Number', 'Rooms', 'Cases', 'Check', 'Standard requested', 'Premium requested', 'Attendance', 'Cases picked up', 'Cases returned', 'Total ($)', 'Deposit ($)', 'Cash ($)', 'Balance due ($)', 'Standard assigned', 'Premium assigned', 'Locked']]
  const directory: string[][] = []
  const byVendor = new Map<string, TableObject[]>()
  const seen = new Set<string>()
  const labelCounts = new Map<string, number>()
  for (const table of Object.values(tables)) {
    const key = bookingKey(table.label)
    labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1)
  }
  let invalid = false
  let personalNames = 0
  for (const a of Object.values(assignments)) {
    const t = tables[a.tableId]
    const key = bookingKey(t?.label)
    if (!key || labelCounts.get(key) !== 1 || !vendors[a.vendorId] || seen.has(key)) invalid = true
    if (!key || !vendors[a.vendorId]) continue
    seen.add(key)
    const list = byVendor.get(a.vendorId) ?? []
    list.push(t)
    byVendor.set(a.vendorId, list)
  }
  for (const v of Object.values(vendors)) {
    const name = vendorDisplayName(v)
    const assigned = byVendor.get(v.id) ?? []
    const labels = assigned.map(t => t.label).sort((a,b) => a.localeCompare(b,'en',{numeric:true})).join(', ')
    const rooms = [...new Set(assigned.map(t => t.roomId))]
    const flags: string[] = []
    if (!v.companyName?.trim()) flags.push('Check personal name')
    if (assigned.length !== v.tablesNeeded) flags.push(assigned.length < v.tablesNeeded ? 'Needs tables' : 'Over-assigned')
    const placedPremium=assigned.filter(t=>t.premium).length
    if (placedPremium>needs(v,true) || assigned.length-placedPremium>needs(v,false)) flags.push('Check tier')
    if (rooms.length > 1) flags.push('Multiple rooms')
    staff.push([v.firstName, v.lastName, v.companyName, v.email, v.tablesNeeded, v.premiumTables ? 'Mixed' : v.premium ? 'Premium' : 'Standard', v.tableSize,
      v.inventory, v.notes, v.paymentStatus, name, assigned.length, Math.max(0,v.tablesNeeded - assigned.length), labels,
      rooms.join(' | '), v.cases, flags.join(' | '),needs(v,false),needs(v,true),v.attendance??'waiting',
      v.casesOut??0,v.casesReturned??0,...[v.totalCents,v.depositCents,v.cashCents,due(v)].map(n=>n==null?'':(n/100).toFixed(2)),
      assigned.length-placedPremium,placedPremium,v.locked?'Yes':'No'].map(value => String(value ?? '')))
    if (assigned.length) {
      if (!name.trim()) invalid = true
      if (!v.companyName?.trim()) personalNames++
      directory.push([name,labels])
    }
  }
  directory.sort((a,b) => a[0].localeCompare(b[0]))
  return { staff, personalNames, directory: invalid || !directory.length ? null : [['Public name','Table Number'], ...directory] }
}

export function downloadStaffRoster({ staff }: ReturnType<typeof vendorReports>) {
  if (staff.length > 1 && window.confirm('Download all vendors, including emails, payments and notes? Keep this staff file private.')) {
    downloadCSV('Private-vendor-roster.csv', staff)
  }
}

export function downloadPublicDirectory({ directory, personalNames }: ReturnType<typeof vendorReports>) {
  if (!directory) return 'The directory needs assigned vendors with unique table labels. Check for missing tables or unmatched assignments.'
  if (window.confirm(`Export ${directory.length - 1} public names and their tables? ${personalNames} use a contact name. Confirm you have reviewed the names for sharing.`)) {
    downloadCSV('Public-vendor-directory.csv', directory)
  }
}
