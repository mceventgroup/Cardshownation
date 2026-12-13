// ─────────────────────────────────────────────────────────────────────────────
// CSV IMPORT MODULE — IMPLEMENTATION
// ─────────────────────────────────────────────────────────────────────────────

import Papa from 'papaparse'
import { bookingIndex, bookingTier } from './booking-identity'
import type { TableObject } from './types'
import type {
  ImportSession,
  ImportRow,
  ImportConflictType, ImportConflict,
  FieldMapping,
  MappedImportRow,
  ConflictSummary,
} from './document'
import type { CSVImportModule, ParsedCSV, DetectedMapping, RowValidationError } from './csv-import'

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

const VALID_HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

const CSS_COLOR_NAMES = new Set([
  'red', 'green', 'blue', 'yellow', 'orange', 'purple', 'pink', 'brown',
  'black', 'white', 'gray', 'grey', 'cyan', 'magenta', 'lime', 'maroon',
  'navy', 'olive', 'teal', 'aqua', 'silver', 'coral', 'salmon', 'gold',
  'violet', 'indigo', 'turquoise', 'crimson', 'khaki', 'lavender', 'tan',
])

function isValidColor(value: string): boolean {
  return VALID_HEX.test(value) || CSS_COLOR_NAMES.has(value.toLowerCase())
}

/**
 * Expand a table number string that may contain ranges and/or comma-separated
 * values into an array of individual table numbers.
 * Examples:
 *   "1,2,3,4"  → ["1","2","3","4"]
 *   "1-5"      → ["1","2","3","4","5"]
 *   "1,3-5,8"  → ["1","3","4","5","8"]
 *   "42"       → ["42"]
 */
export function expandTableNumbers(value: string): string[] {
  const trimmed = value.trim()
  if (!trimmed) return []

  // If the value has no commas and no dash-between-digits, it's a single table
  if (!/[,]/.test(trimmed) && !/\d\s*-\s*\d/.test(trimmed)) return [trimmed]

  const results: string[] = []
  const parts = trimmed.split(',')

  for (const part of parts) {
    if (results.length > 5000) return []
    const p = part.trim()
    if (!p) return []

    // Check for range pattern like "1-5" or "1 - 5"
    const rangeMatch = p.match(/^(\d+)\s*-\s*(\d+)$/)
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10)
      const end = parseInt(rangeMatch[2], 10)
      if (Number.isSafeInteger(start) && Number.isSafeInteger(end) && end >= start && end - start < 1000) {
        for (let n = start; n <= end; n++) {
          results.push(String(n))
        }
      } else {
        return []
      }
    } else {
      results.push(p)
    }
  }

  return results.length > 5000 ? [] : results
}

type PaymentStatusValue = 'unpaid' | 'partial' | 'paid' | 'comped' | 'unknown'

const PAYMENT_STATUS_ALIASES: Record<string, PaymentStatusValue> = {
  unpaid: 'unpaid', 'not paid': 'unpaid', 'no': 'unpaid', '0': 'unpaid',
  partial: 'partial', 'partially paid': 'partial', 'part': 'partial',
  paid: 'paid', 'yes': 'paid', 'full': 'paid', '1': 'paid', 'fully paid': 'paid',
  comped: 'comped', 'comp': 'comped', 'free': 'comped', 'complimentary': 'comped',
  unknown: 'unknown', '': 'unknown',
}

function normalizePaymentStatus(value: string): PaymentStatusValue | null {
  const key = value.trim().toLowerCase().replace(/_/g, ' ')
  return Object.hasOwn(PAYMENT_STATUS_ALIASES, key) ? PAYMENT_STATUS_ALIASES[key] : null
}

function normalizeEmail(value: string): string | null {
  const normalized = value.trim().toLowerCase()
  return normalized || null
}

// ─────────────────────────────────────────────────────────────────────────────
// MODULE IMPLEMENTATION
// ─────────────────────────────────────────────────────────────────────────────

export const csvImportModule: CSVImportModule = {
  parseCSV(csvText, options): ParsedCSV {
    const empty = (message?: string) => ({ headers: [], rows: [], rowCount: 0, parseErrors: message ? [message] : [] })
    if (!csvText.trim()) return empty()
    if (new TextEncoder().encode(csvText).length > 10 * 1024 * 1024 || csvText.includes('\0')) {
      return empty('Use a UTF-8 CSV or TSV file up to 10 MB.')
    }
    const parsed = Papa.parse<string[]>(csvText.replace(/^\uFEFF/, ''), {
      skipEmptyLines: 'greedy', delimitersToGuess: [',', '\t', ';'], preview: 5002,
    })
    const first = parsed.data[0]
    if (!first) return empty()
    if (parsed.errors.some(error => error.code !== 'UndetectableDelimiter')) {
      return empty('Check quotes and separators in the file before importing.')
    }
    if (first.length > 250) return empty('Select at most 250 columns.')
    const noHeaders = options?.noHeaders ?? /^\d[\d,\s-]*$/.test(first[first.length - 1]?.trim())
    const headers = first.map((v, i) => noHeaders || !v.trim()
      ? 'Column ' + (i < 26 ? String.fromCharCode(65 + i) : i + 1) : v.trim())
    if (headers.some(h => ['__proto__', 'constructor', 'prototype'].includes(h) || h.length > 250)
      || new Set(headers.map(h => h.toLowerCase())).size !== headers.length) {
      return empty('Give each column a unique, short header.')
    }
    const records = noHeaders ? parsed.data : parsed.data.slice(1)
    if (parsed.meta.truncated || records.length > 5000) return empty('Filter to one show with at most 5,000 rows.')
    const rows: ParsedCSV['rows'] = []
    for (const [i, cells] of records.entries()) {
      if (cells.length !== headers.length) {
        return empty(`Record ${i + 1} has ${cells.length} columns. Expected ${headers.length}. Check separators and quotes.`)
      }
      rows.push(Object.fromEntries(headers.map((h, j) => [h, cells[j].trim()])))
    }
    return { rows, headers, rowCount: rows.length, parseErrors: [] }
  },

  detectColumns(headers: string[]): DetectedMapping {
    type Field = keyof FieldMapping
    const patterns: Record<Field, RegExp[]> = {
      tableNumber: [
        /^(?:table number\(s\)|table labels|booth number|assigned tables)$/i,
        /^table\s*#$/i, /^table[\s_]?num(ber)?$/i, /^tbl[\s_]?#?$/i,
        /^table[\s_]?no\.?$/i, /^booth[\s_]?#?$/i, /^#$/,
      ],
      vendorName: [
        /^(?:billing|customer)[ _](?:first[ _])?name$/i, /^first name \(billing\)$/i, /^(?:full|buyer|contact) name$/i,
        /^vendor[\s_]?name$/i, /^vendor$/i, /^name$/i,
        /^exhibitor[\s_]?name$/i, /^exhibitor$/i,
        /^first[\s_]?name$/i, /^first$/i,
      ],
      vendorLastName: [
        /^(?:billing|customer)[ _]last[ _]name$/i, /^last name \(billing\)$/i,
        /^last[\s_]?name$/i, /^last$/i, /^surname$/i,
      ],
      companyName: [
        /^company \(billing\)$/i, /^(?:company name|public name|shop name|display name|customer company)$/i,
        /^company$/i, /^company[\s_\(]?billing\)?$/i, /^business[\s_]?name$/i,
        /^billing[\s_]?company$/i, /^organization$/i, /^organisation$/i,
      ],
      email: [
        /^(?:billing|customer)[ _]email(?: address)?$/i, /^email \(billing\)$/i,
        /^email$/i, /^e-?mail$/i, /^email[\s_]?address$/i, /^contact[\s_]?email$/i,
      ],
      vendorCategory: [
        /^(?:table[ _](?:type|tier)|tier|premium|is[ _]premium|booth type)$/i,
        /^vendor[\s_]?cat(egory)?$/i, /^category$/i, /^cat$/i, /^type$/i,
      ],
      quantity: [
        /^(?:lineitem|item|product)[ _](?:quantity|qty)$/i, /^(?:quantity \(- refund\)|quantity ordered|tables needed|number of tables)$/i,
        /^quantity$/i, /^qty$/i, /^tables?$/i, /^table[\s_]?count$/i,
        /^count$/i, /^booths?$/i,
      ],
      tableSize: [
        /^table[\s_]?size$/i, /^size$/i, /^booth[\s_]?size$/i, /^space[\s_]?size$/i,
        /^length$/i,
      ],
      inventory: [
        /^inventory$/i, /^vendor[\s_]?inventory$/i, /^dealer[\s_]?inventory$/i,
        /^inventory[\s_]?types?$/i, /^products?$/i, /^product[\s_]?types?$/i,
      ],
      color: [/^color$/i, /^colour$/i, /^table[\s_]?color$/i],
      notes: [/^notes?$/i, /^comments?$/i, /^remarks?$/i, /^memo$/i],
      paymentStatus: [
        /^financial status$/i, /^paid$/i,
        /^payment[\s_]?status$/i, /^pay[\s_]?status$/i, /^payment$/i, /^paid[\s_]?status$/i,
      ],
      section: [/^section$/i, /^zone$/i, /^area$/i, /^section[\s_]?name$/i],
    }

    const fieldMapping: FieldMapping = {
      tableNumber: null, vendorName: null, vendorLastName: null, companyName: null, email: null, vendorCategory: null,
      quantity: null,
      tableSize: null,
      inventory: null,
      color: null, notes: null, paymentStatus: null, section: null,
    }
    const confidence: Record<Field, number> = {
      tableNumber: 0, vendorName: 0, vendorLastName: 0, companyName: 0, email: 0, vendorCategory: 0,
      quantity: 0,
      tableSize: 0,
      inventory: 0,
      color: 0, notes: 0, paymentStatus: 0, section: 0,
    }
    const unmappedHeaders: string[] = []
    const usedFields = new Set<Field>()

    const shopify = headers.some(h => /^lineitem[ _]quantity$/i.test(h))
    for (const header of headers) {
      if (shopify && /^name$/i.test(header)) { unmappedHeaders.push(header); continue }
      let bestField: Field | null = null
      let bestConf = 0

      for (const [field, pats] of Object.entries(patterns) as Array<[Field, RegExp[]]>) {
        if (usedFields.has(field)) continue
        for (let i = 0; i < pats.length; i++) {
          if (pats[i].test(header.trim())) {
            const conf = Math.max(0.5, 1 - i * 0.08)
            if (conf > bestConf) { bestConf = conf; bestField = field }
            break
          }
        }
      }

      if (bestField && bestConf >= 0.5) {
        fieldMapping[bestField] = header
        confidence[bestField] = bestConf
        usedFields.add(bestField)
      } else {
        unmappedHeaders.push(header)
      }
    }

    return { fieldMapping, confidence, unmappedHeaders }
  },

  validateRow(row: Record<string, string>, mapping: FieldMapping): RowValidationError[] {
    const errors: RowValidationError[] = []

    for (const [field, header] of Object.entries(mapping) as [keyof FieldMapping, string | null][]) {
      const value = header ? row[header]?.trim() || '' : ''
      if (value.length > (field === 'tableNumber' ? 5000 : 1000) || /^[=+@＝＋－＠-]/.test(value)) {
        errors.push({ field, value, message: 'Check long or formula-like text in ' + header })
      }
    }
    if (mapping.email) {
      const email = (row[mapping.email] || '').trim()
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push({ field: 'email', value: email, message: 'Check this email address' })
    }
    const firstName = mapping.vendorName !== null ? (row[mapping.vendorName] ?? '').trim() : ''
    const companyName = mapping.companyName !== null ? (row[mapping.companyName] ?? '').trim() : ''
    if (!firstName && !companyName) {
      errors.push({ field: 'vendorName', value: '', message: 'Vendor first name or company is required' })
    }

    if (mapping.quantity !== null) {
      const val = (row[mapping.quantity] ?? '').trim()
      if (!/^\d+(?:\.0+)?$/.test(val) || Number(val) < 1 || Number(val) > 5000) {
        errors.push({ field: 'quantity', value: val, message: 'Quantity must be a whole number from 1 to 5,000' })
      }
    }

    if (mapping.color !== null) {
      const val = (row[mapping.color] ?? '').trim()
      if (val && !isValidColor(val)) {
        errors.push({ field: 'color', value: val, message: `Invalid color: "${val}" — use hex (#ff0000) or a CSS color name` })
      }
    }

    if (mapping.paymentStatus !== null) {
      const val = (row[mapping.paymentStatus] ?? '').trim()
      if (val && normalizePaymentStatus(val) === null) {
        errors.push({
          field: 'paymentStatus',
          value: val,
          message: `Unknown payment status: "${val}" — use unpaid, partial, paid, comped, or unknown`,
        })
      }
    }

    return errors
  },

  buildSession(
    parsed, mapping, existingTables, existingAssignments, layoutId, createdBy, sessionId, existingVendors = [],
  ): ImportSession {
    const now = new Date().toISOString()

    const tablesByLabel = new Map<string, TableObject | null>()
    for (const table of existingTables) {
      const key = table.label.trim().toLowerCase()
      tablesByLabel.set(key, tablesByLabel.has(key) ? null : table)
    }
    const occupied = new Map(existingAssignments.map(a => [a.tableId, a.vendorName || 'another vendor']))
    const seenLabels = new Map<string, number>()
    const bookings = bookingIndex(existingVendors)
    const rows: ImportRow[] = []

    for (let rowIndex = 0; rowIndex < parsed.rows.length; rowIndex++) {
      const rawData = parsed.rows[rowIndex]
      const rawTableNumber = (mapping.tableNumber ? rawData[mapping.tableNumber] ?? '' : '').trim()
      const firstName = (mapping.vendorName ? rawData[mapping.vendorName] ?? '' : '').trim()
      const lastName = (mapping.vendorLastName ? rawData[mapping.vendorLastName] ?? '' : '').trim()
      const companyName = (mapping.companyName ? rawData[mapping.companyName] ?? '' : '').trim()
      const email = normalizeEmail(mapping.email ? rawData[mapping.email] ?? '' : '')
      const fullName = [firstName, lastName].filter(Boolean).join(' ')
      const vendorName = companyName || fullName
      const expandedTables = expandTableNumbers(rawTableNumber)
      const quantity = mapping.quantity
        ? Math.max(1, parseInt(rawData[mapping.quantity] ?? '', 10) || 1)
        : Math.max(1, expandedTables.length || 1)
      const tableSize = mapping.tableSize
        ? (rawData[mapping.tableSize] ?? '').trim() || null
        : null
      const inventory = mapping.inventory
        ? (rawData[mapping.inventory] ?? '').trim() || null
        : null

      const rawPayStatus = mapping.paymentStatus ? rawData[mapping.paymentStatus] ?? '' : ''
      const normStatus   = normalizePaymentStatus(rawPayStatus)

      const category = mapping.vendorCategory ? bookingTier(rawData[mapping.vendorCategory] ?? '', mapping.vendorCategory) : ''
      const sharedFields = {
        premiumTables: parsed.premiumCounts?.[rowIndex],
        registeredAt: parsed.registrationTimes?.[rowIndex],
        orderFingerprint: parsed.orderFingerprints?.[rowIndex],
        additionalOrderFingerprints: parsed.additionalOrderFingerprints?.[rowIndex],
        firstName,
        lastName,
        companyName: companyName || null,
        email,
        vendorCategory: category || null,
        quantity,
        tableSize,
        inventory,
        color:          mapping.color          ? (rawData[mapping.color]          ?? '').trim() || null : null,
        notes:          mapping.notes          ? (rawData[mapping.notes]          ?? '').trim() || null : null,
        paymentStatus:  normStatus,
        section:        mapping.section        ? (rawData[mapping.section]        ?? '').trim() || null : null,
      }

      const mapped: MappedImportRow = { tableNumber: rawTableNumber, vendorName, ...sharedFields }
      const errors = csvImportModule.validateRow(rawData, mapping)
      const split=mapped.premiumTables
      if ((split!==undefined && (!Number.isInteger(split)||split<1||split>=quantity||rawTableNumber)) ||
        (category.toLowerCase()==='mixed' && split===undefined))
        errors.push({field:'vendorCategory',value:category,message:'Review split quantities or select a single tier'})
      if (category === 'Check tier') errors.push({ field: 'vendorCategory', value: category, message: 'Select Standard or Premium for this booking' })
      const identity = { name: vendorName, email, orderFingerprint: mapped.orderFingerprint, additionalOrderFingerprints: mapped.additionalOrderFingerprints }
      const match = bookings.match(identity)
      const targetIds: TableObject['id'][] = []
      const issue = (type: ImportConflictType, message: string, affectedTableId: TableObject['id'] | null = null): ImportConflict =>
        ({ type, message, affectedTableId, resolution: null })
      let conflict: ImportConflict | null = null
      if (errors.length) {
        conflict = issue('invalid-field', errors.map(e => e.message).join('. '))
      } else if (match) {
        conflict = issue('duplicate-vendor', match + '. No tables added. Check any additional orders separately.')
        conflict.resolution = 'skip'
      } else if (rawTableNumber && (!expandedTables.length || expandedTables.length !== quantity)) {
        conflict = issue('quantity-mismatch', 'The number of labels must match the requested quantity.')
      } else {
        const local = new Set<string>()
        for (const label of expandedTables) {
          const key = label.toLowerCase()
          const table = tablesByLabel.get(key)
          if (local.has(key) || seenLabels.has(key)) {
            conflict = issue('duplicate-in-import', 'Repeated table ' + label + ' in this file.')
          } else if (table === null) {
            conflict = issue('ambiguous-label', 'More than one table is labeled ' + label + ' on the map.')
          } else if (!table) {
            conflict = issue('table-not-found', 'Table ' + label + ' is missing from the map.')
          } else if (table.hold) {
            conflict = issue('already-assigned', 'Table ' + label + ' is held for ' + table.hold.toLowerCase() + ' use.', table.id)
          } else if (occupied.has(table.id)) {
            conflict = issue('already-assigned', 'Table ' + label + ' belongs to ' + occupied.get(table.id) + '.', table.id)
          } else if (Boolean(table.premium) !== (mapped.vendorCategory?.toLowerCase() === 'premium')) {
            conflict = issue('tier-mismatch', 'Table ' + label + ' is ' + (table.premium ? 'premium' : 'standard') + '. Check the booking tier.', table.id)
          } else {
            local.add(key)
            targetIds.push(table.id)
          }
          if (conflict) break
        }
        if (!conflict) for (const key of local) seenLabels.set(key, rowIndex)
      }
      if (!errors.length && !match) bookings.remember(identity, vendorName + ' in this file (' + quantity + ' requested)')
      rows.push({
        rowIndex, rawData, mapped, targetIds: conflict ? [] : targetIds,
        status: !conflict ? 'valid' : conflict.resolution === 'skip' ? 'skipped' : 'conflict',
        conflict,
      })
    }

    return {
      id: sessionId,
      layoutId,
      createdBy,
      createdAt: now,
      status: 'reviewing',
      fieldMapping: mapping,
      rows,
      conflictSummary: csvImportModule.recomputeSummary(rows),
      appliedAt: null,
      revertedAt: null,
      snapshotIdBeforeApply: null,
    }
  },

  recomputeSummary(rows): ConflictSummary {
    let validRows = 0, conflictRows = 0, skippedRows = 0
    let tablesNotFound = 0, alreadyAssigned = 0

    for (const row of rows) {
      if (row.status === 'valid' || row.status === 'applied') {
        validRows++
      } else if (row.status === 'skipped') {
        skippedRows++
      } else if (row.status === 'conflict') {
        if (row.conflict?.resolution === 'skip') {
          skippedRows++
        } else if (row.conflict?.resolution === 'create-unplaced' && canCreateUnplaced(row.conflict)) {
          validRows++
        } else {
          // unresolved
          conflictRows++
          if (row.conflict?.type === 'table-not-found')  tablesNotFound++
          if (row.conflict?.type === 'already-assigned') alreadyAssigned++
        }
      }
    }

    return {
      totalRows: rows.length,
      validRows,
      conflictRows,
      skippedRows,
      tablesNotFound,
      alreadyAssigned,
    }
  },

  isReadyToApply(session): boolean {
    const summary = csvImportModule.recomputeSummary(session.rows)
    return summary.conflictRows === 0 && summary.validRows > 0 && session.rows.reduce((total, row) =>
      total + (row.status === 'valid' || row.conflict?.resolution === 'create-unplaced' ? row.mapped.quantity : 0), 0) <= 5000
  },
}

export function canCreateUnplaced(issue: ImportConflict): boolean {
  return issue.type !== 'invalid-field' && issue.type !== 'duplicate-vendor'
}
