'use client'

import { reconcile } from '../../domain/reconcile'
import RegistrationReview from './RegistrationReview'
import type { PlanningMode } from '../../domain/registration-planning'
import { needs, type BookingChange } from '../../domain/operations'
import { vendorDisplayName } from '../../lib/vendor-resolution'
import Papa from 'papaparse'
import { getFloorplannerStorageNamespace, WORKSPACE_HEADER } from '../../lib/runtime'
import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '@floorplanner/store/index'
import { csvImportModule, canCreateUnplaced, expandTableNumbers } from '@floorplanner/domain/csv-import.impl'
import type { FieldMapping } from '@floorplanner/domain/document'
import type { ParsedCSV } from '@floorplanner/domain/csv-import'
import {
  splitPairs, combineSplit, additionalOrders, combineOrders, convertOrders, detectSource, downloadCSV, fields, filters, fingerprintOrders, plannerCSV, previewSource, sheetToCsv, template, valueOf,
  type OrderLine, type SourceMapping,
} from '@floorplanner/domain/vendor-converter'
import { Check, Download, FileUp, X } from 'lucide-react'

const input = 'min-w-0 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm font-normal text-slate-900 focus:border-blue-600'
const button = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50'
const primary = 'rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50'
const pageSize = 25
const labels = { ...fields, ...filters, vendorName: 'First or full name', companyName: 'Public company', vendorCategory: 'Tier or category', quantity: 'Table quantity', notes: 'Staff notes' }
const mainKeys: (keyof SourceMapping)[] = ['companyName','vendorName','vendorLastName','email','quantity','vendorCategory','paymentStatus','tableNumber','product','event','order','status','registered']
const otherKeys = (Object.keys(labels) as (keyof SourceMapping)[]).filter(k => !mainKeys.includes(k))
const unique = (items: string[]) => [...new Set(items.filter(Boolean))]
const empty: ParsedCSV = { rows: [], headers: [], rowCount: 0, parseErrors: [] }

const STRUCTURED_IMPORT_COLUMNS: Array<{ key: keyof FieldMapping; placeholder: string }> = [
  { key: 'tableNumber', placeholder: '1-2' },
  { key: 'vendorName', placeholder: 'Jane' },
  { key: 'vendorLastName', placeholder: 'Doe' },
  { key: 'companyName', placeholder: 'Card Castle' },
  { key: 'email', placeholder: 'jane@example.com' },
  { key: 'vendorCategory', placeholder: 'Premium' },
  { key: 'quantity', placeholder: '2' },
  { key: 'tableSize', placeholder: '8ft' },
  { key: 'inventory', placeholder: 'Sports Cards, Pokemon, Sealed Wax' },
  { key: 'color', placeholder: '#ff0000' },
  { key: 'notes', placeholder: 'Corner booth' },
  { key: 'paymentStatus', placeholder: 'paid' },
  { key: 'section', placeholder: 'Main Hall' },
]

type StructuredImportRow = Record<keyof FieldMapping, string>

function createEmptyStructuredRow(): StructuredImportRow {
  return {
    tableNumber: '',
    vendorName: '',
    vendorLastName: '',
    companyName: '',
    email: '',
    vendorCategory: '',
    quantity: '',
    tableSize: '',
    inventory: '',
    color: '',
    notes: '',
    paymentStatus: '',
    section: '',
  }
}

function csvEscape(value: string): string {
  const trimmed = value.trim()
  if (!/[",\n]/.test(trimmed)) return trimmed
  return `"${trimmed.replace(/"/g, '""')}"`
}

function structuredRowsToCsv(rows: StructuredImportRow[]): string {
  const nonEmptyRows = rows.map(r => ({...r})).filter(row =>
    STRUCTURED_IMPORT_COLUMNS.some(col => row[col.key].trim() !== ''),
  )
  if (nonEmptyRows.length === 0) return ''

  for (const row of nonEmptyRows) {
    if (!row.quantity && row.tableNumber) row.quantity = String(expandTableNumbers(row.tableNumber).length)
  }
  const header = STRUCTURED_IMPORT_COLUMNS.map(col => fields[col.key]).join(',')
  const body = nonEmptyRows.map(row =>
    STRUCTURED_IMPORT_COLUMNS.map(col => csvEscape(row[col.key])).join(','),
  )
  return [header, ...body].join('\n')
}

export default function ImportModal({ onClose, planning }: { onClose: () => void, planning?: PlanningMode }) {
  const title = planning === 'next' ? 'Create next show' : planning === 'sync' ? 'Sync registrations' : 'Import vendors'
  const [nextName,setNextName] = useState('')
  const [nextDate,setNextDate] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const session = useEditorStore(s => s.importSession)
  const tables = useEditorStore(s => s.tables)
  const assignments = useEditorStore(s => s.vendorAssignments)
  const vendors = useEditorStore(s => s.vendors)
  const rosterSize = Object.keys(vendors).length
  const show = useEditorStore(s => s.settings.eventName)
  const generation = useEditorStore(s => s.documentGeneration)
  const [opened] = useState(generation)
  const [step, setStep] = useState(1)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'file' | 'grid'>('file')
  const [text, setText] = useState('')
  const [filename, setFilename] = useState('')
  const [loading, setLoading] = useState(false)
  const [structuredRows, setStructuredRows] = useState<StructuredImportRow[]>(() => Array.from({ length: 5 }, createEmptyStructuredRow))
  const [source, setSource] = useState(empty)
  const [mapping, setMapping] = useState(() => detectSource([]).mapping)
  const [event, setEvent] = useState('')
  const [products, setProducts] = useState(new Set<string>())
  const [inherit, setInherit] = useState(false)
  const [oneEach, setOneEach] = useState(false)
  const [useLabels, setUseLabels] = useState(false)
  const [size, setSize] = useState('')
  const [lines, setLines] = useState<OrderLine[]>([])
  const [page, setPage] = useState(0)
  const [changes,setChanges] = useState<BookingChange[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const [issuesOnly, setIssuesOnly] = useState(false)
  const [result, setResult] = useState('')
  const cancel = useEditorStore(s => s.cancelImport)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => { el.close(); cancel() }
  }, [cancel])
  useEffect(() => { if (generation !== opened) onClose() }, [generation, opened, onClose])
  if (generation !== opened) return null

  async function pull(products:string) {
    setLoading(true)
    setError('')
    setText('')
    setFilename('')
    try {
      const response=await fetch('/api/floorplanner/registrations',{method:'POST',cache:'no-store',
        headers:{'Content-Type':'application/json',[WORKSPACE_HEADER]:getFloorplannerStorageNamespace()},
        body:JSON.stringify({products})})
      const result=await response.json()
      if(!response.ok) return setError(result.error||'Cannot load registrations.')
      setText(result.csv)
      setFilename('Kansas Card Show · '+result.count+' order items')
    } catch {setError('Cannot reach the store. Choose an export file instead.')}
    finally {setLoading(false)}
  }

  async function readFile(f: File) {
    setError('')
    setText('')
    setFilename('')
    if (f.size > 10485760) return setError('Choose a file up to 10 MB.')
    setLoading(true)
    const workbook = /\.xlsx$/i.test(f.name)
    try {
      let value: string
      if (workbook) {
        const { readSheet } = await import('read-excel-file/browser')
        const rows = await readSheet(f, 1, { parseNumber: n => n })
        value = sheetToCsv(rows)
      } else {
        value = new TextDecoder('utf-8', {fatal:true}).decode(await f.arrayBuffer())
      }
      if (!value.trim()) throw new Error()
      setText(value)
      setFilename(f.name + (workbook ? ' · First worksheet' : ''))
    } catch (error) {
      setError(workbook ? (error instanceof Error && error.message.startsWith('Filter the worksheet') ? error.message
        : 'Cannot read this workbook. Use an unlocked .xlsx file with orders on the first sheet, or export a CSV.')
        : 'Choose a nonempty CSV or TSV saved as UTF-8.')
    }
    finally { setLoading(false) }
  }

  function handleStructuredCellChange(rowIndex: number, field: keyof FieldMapping, value: string) {
    setStructuredRows(rows => rows.map((row, idx) =>
      idx === rowIndex ? { ...row, [field]: value } : row,
    ))
  }

  function handleStructuredPaste(e: React.ClipboardEvent<HTMLTableSectionElement>) {
    const active = document.activeElement
    if (!(active instanceof HTMLInputElement)) return

    const rowIndex = Number(active.dataset.rowIndex ?? '-1')
    const colIndex = Number(active.dataset.colIndex ?? '-1')
    if (rowIndex < 0 || colIndex < 0) return

    const text = e.clipboardData.getData('text/plain')
    if (!text.includes('\t') && !text.includes('\n')) return

    e.preventDefault()
    const parsed = Papa.parse<string[]>(text, { delimiter: '\t', skipEmptyLines: 'greedy' })
    if (parsed.errors.length) return setError('Check the quotes in your pasted rows.')
    const pastedRows = parsed.data
    if (pastedRows.some(r => r.length + colIndex > STRUCTURED_IMPORT_COLUMNS.length)) {
      return setError('Those columns do not fit. Use File or paste to match your column headers.')
    }
    setError('')
    if (pastedRows.length === 0) return
    if (rowIndex + pastedRows.length > 500) return setError('Use the file or paste tab for more than 500 grid rows.')

    setStructuredRows(current => {
      const next = [...current]
      const neededRows = rowIndex + pastedRows.length
      while (next.length < neededRows) next.push(createEmptyStructuredRow())

      pastedRows.forEach((pastedRow, pastedRowIndex) => {
        const targetIndex = rowIndex + pastedRowIndex
        const merged = { ...next[targetIndex] }

        pastedRow.forEach((value, offset) => {
          merged[STRUCTURED_IMPORT_COLUMNS[colIndex + offset].key] = value
        })

        next[targetIndex] = merged
      })

      return next
    })
  }

  function parse() {
    const parsed = csvImportModule.parseCSV(mode === 'file' ? text : structuredRowsToCsv(structuredRows))
    if (parsed.parseErrors.length || !parsed.rowCount) return setError(parsed.parseErrors[0] || 'Enter at least one vendor below the header.')
    const detected = detectSource(parsed.headers)
    const events = unique(parsed.rows.map(r => valueOf(r,detected.mapping.event)))
    setEvent(events.length === 1 ? events[0] : '')
    setSource(parsed)
    setMapping(detected.mapping)
    setUseLabels(!planning && Boolean(detected.mapping.tableNumber))
    setSize('')
    setInherit(detected.shopify)
    setProducts(new Set())
    setOneEach(false)
    setError('')
    setStep(2)
  }

  function stage(next: OrderLine[]) {
    setChanges([])
    setLines(next)
    setError('')
    setConfirmed(false)
    const {parsed, mapping: normalized} = previewSource(next)
    useEditorStore.getState().startImportSession(parsed, normalized)
  }
  async function review() {
    if (planning === 'next' && (!nextName.trim() || !nextDate || nextName.trim().toLowerCase() === show.trim().toLowerCase()))
      return setError('Enter a distinct show name and date on the first step.')
    const effective = { ...mapping, tableNumber: useLabels ? mapping.tableNumber : null }
    const used = Object.values(effective).filter(Boolean)
    if (new Set(used).size !== used.length) return setError('Match each source column only once.')
    if (!mapping.companyName && !mapping.vendorName) return setError('Match the company or contact name.')
    if (!mapping.quantity && !effective.tableNumber && !oneEach) return setError('Match the quantity or confirm one table per row.')
    if (mapping.event && !event) return setError('Select the show you want to import.')
    if (mapping.product && !products.size) return setError('Select at least one table product.')
    const next = convertOrders(source, effective, { event, products, inherit, oneEach, size })
    if (!next.length) return setError('No orders match. Check the event and products.')
    setLoading(true)
    try {
      const prepared = await fingerprintOrders(next, detectSource(source.headers).provider)
      if (!dialog.current?.open || useEditorStore.getState().documentGeneration !== opened) return
      if (planning) setLines(prepared)
      else stage(prepared)
      setIssuesOnly(false)
      setPage(0)
      setStep(3)
    } catch {
      setError('Order matching could not run. Open the planner over HTTPS and try again.')
    } finally {
      setLoading(false)
    }
  }
  const summary = session?.conflictSummary
  const accepted = session?.rows.filter(row => row.status === 'valid' || row.conflict?.resolution === 'create-unplaced') ?? []
  const total = accepted.reduce((sum,r) => sum + r.mapped.quantity, 0)
  const premium = accepted.reduce((sum,r) => sum + (r.mapped.premiumTables ?? (r.mapped.vendorCategory?.toLowerCase() === 'premium' ? r.mapped.quantity : 0)),0)
  const placed = accepted.reduce((sum,r) => sum + (r.targetIds?.length ?? 0),0)
  const occupied = new Set(Object.values(assignments).map(a => a.tableId))
  const open = Object.values(tables).filter(t => !t.hold && !occupied.has(t.id))
  const openPremium = open.filter(t => t.premium).length
  const standardShort = Math.max(0, total - premium - (open.length - openPremium))
  const premiumShort = Math.max(0, premium - openPremium)
  const duplicateCount = session?.rows.filter(r => r.conflict?.type === 'duplicate-vendor').length ?? 0
  const suggestions = step === 3 && duplicateCount && session ? additionalOrders(lines, session.rows, Object.values(vendors)) : []
  const pairs = step === 3 && duplicateCount && session ? splitPairs(lines,session.rows,Object.values(vendors)) : []
  const combined = lines.filter(line => line.combinedInto).length
  const shortfall = [standardShort && (standardShort + ' standard'), premiumShort && (premiumShort + ' premium')].filter(Boolean).join(' and ')
  const tooMany = total > 5000 || rosterSize + accepted.length > 5000
  const proposals = step === 3 && !planning ? reconcile(lines,vendors,tables,assignments) : []
  const canApply = Boolean(!tooMany && confirmed && (accepted.length ? session && csvImportModule.isReadyToApply(session) :
    changes.length && !summary?.conflictRows))
  const describe = (v:BookingChange['before']) => needs(v,false) + ' standard, ' + needs(v,true) + ' premium · ' + v.paymentStatus
  function apply() {
    if (!canApply || !useEditorStore.getState().applyImport(changes)) {
      setConfirmed(false)
      return setError('The floor plan changed. Review the updated rows before applying.')
    }
    setLines([])
    setSource(empty)
    setText('')
    setStructuredRows([])
    setResult((changes.length ? changes.length + ' updated · ' : '') + `${accepted.length} vendors added · ${total} tables requested · ${placed} placed · ${total - placed} still needed`)
    setStep(4)
  }

  const events = unique(source.rows.map(r => valueOf(r,mapping.event)))
  const groups = new Map<string,number>()
  if (step === 2 && mapping.product) for (const r of source.rows) {
    if (mapping.event && (!event || valueOf(r,mapping.event) !== event)) continue
    const name = valueOf(r,mapping.product)
    groups.set(name,(groups.get(name) ?? 0) + 1)
  }
  function column(k: keyof SourceMapping) {
    return <label key={k} className="min-w-0 text-xs font-semibold text-slate-700">{labels[k]}
      <select aria-label={labels[k]} className={input + ' mt-1'} value={mapping[k] || ''} onChange={e => {
        setMapping({...mapping,[k]:e.target.value || null})
        setError('')
        if (k === 'product' || k === 'event') setProducts(new Set())
        if (k === 'event') setEvent('')
        if (k === 'quantity' || k === 'tableNumber') setOneEach(false)
        if (k === 'order') setInherit(false)
        if (k === 'tableNumber') setUseLabels(Boolean(e.target.value))
      }}>
        <option value="">Leave out</option>
        {source.headers.map(h => <option key={h}>{h}</option>)}
      </select>
    </label>
  }
  let index = 0
  const visible = lines.map((line,i) => ({ line, i, row: line.excluded ? undefined : session?.rows[index++] }))
    .filter(({row,line}) => !issuesOnly || row?.conflict || line.excluded || !line.data.companyName.trim())
  const lastPage = Math.max(0,Math.ceil(visible.length / pageSize) - 1)
  const currentPage = Math.min(page,lastPage)
  return <dialog ref={dialog} onCancel={onClose} aria-label={title}
    className="fixed inset-0 m-auto max-h-[96dvh] w-[96vw] max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/50">
    <div className="flex max-h-[94dvh] min-h-0 flex-col text-sm">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
        <h2 className="min-w-0 truncate text-base font-bold">{title} <span className="ml-2 text-sm font-normal text-slate-500">{show}</span></h2>
        <button aria-label="Close import" onClick={onClose} className="rounded-lg p-2 hover:bg-slate-100"><X size={18}/></button>
      </header>
      {step < 4 && <ol className="grid shrink-0 grid-cols-3 border-b border-slate-200 bg-slate-50 text-center text-xs sm:text-sm">
        {['Choose data','Match & filter','Review'].map((name,i) => <li key={name} aria-current={step === i+1 ? 'step' : undefined}
          className={'border-b-2 py-2 font-semibold ' + (step === i+1 ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-transparent text-slate-500')}>{i+1}. {name}</li>)}
      </ol>}
      <div key={step} inert={loading && step === 2} className="min-h-0 space-y-4 overflow-auto overscroll-contain p-4 sm:p-5">
        {step === 1 && <>
          {planning && <section className="space-y-3 rounded-xl bg-slate-50 p-4">
            {planning === 'next' ? <>
              <p>Start from <strong>{show || 'this layout'}</strong>. Returning vendors keep their tables. The new device copy starts with fresh orders, payments and check-in.</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>New show name<input className={input} maxLength={120} value={nextName} onChange={e=>setNextName(e.target.value)}/></label>
                <label>New show date<input type="date" className={input} value={nextDate} onChange={e=>setNextDate(e.target.value)}/></label>
              </div>
            </> : <p>Refresh <strong>{show || 'this show'}</strong>. Missing bookings stay in place unless you choose to remove them. Unlock changed bookings in Show desk first.</p>}
            <p className="text-xs text-slate-600">Use the complete registration list for one show. Quantities replace previous totals. Include a Move Request column for preferred locations, or flag moves during review.</p>
          </section>}
          <div className="flex flex-wrap gap-2">
            <button className={mode === 'file' ? primary : button} onClick={() => setMode('file')}>File or paste</button>
            <button className={mode === 'grid' ? primary : button} onClick={() => setMode('grid')}>Spreadsheet view</button>
          </div>
          {mode === 'file' ? <>
            <div className="flex flex-wrap items-center gap-4 rounded-xl border border-dashed border-blue-300 bg-blue-50 p-4">
              <button disabled={loading} className={primary + ' flex items-center gap-2'} onClick={() => file.current?.click()}><FileUp size={16}/>Choose file</button>
              <input ref={file} type="file" accept=".csv,.tsv,.txt,.xlsx" hidden onChange={e => {
                const f = e.target.files?.[0]
                if (f) void readFile(f)
                e.target.value = ''
              }}/>
              <div className="min-w-0 flex-1"><strong className="block truncate">{filename || 'Square, WooCommerce, Shopify or your own site'}</strong>
                <p className="mt-1 text-xs text-slate-600">CSV, TSV or Excel (.xlsx, first worksheet) · 10 MB · 5,000 rows</p></div>
            </div>
            {/^private\/admin\/[^/]+$/.test(getFloorplannerStorageNamespace()) && !text && <details className="rounded-lg border p-3">
              <summary className="cursor-pointer font-semibold">Kansas Card Show registrations</summary>
              <p className="my-2 text-sm">Enter WooCommerce product IDs for this show’s tables only. Review variations, deposits and refunds in the preview. This reads orders without changing them.</p>
              <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void pull(String(new FormData(e.currentTarget).get('products')))}} >
                <input name="products" placeholder="Product IDs" aria-label="WooCommerce product IDs" maxLength={200} className={input} required/>
                <button className={button} disabled={loading}>{loading?'Reading orders…':'Get registrations'}</button>
              </form>
            </details>}
            {filename ? <button className={button} onClick={() => {
              setText('');setFilename('');setError('');setSource(empty);setLines([])
            }}>Clear file</button> : <label className="block font-medium">Or paste rows with column headers
              <textarea autoComplete="off" spellCheck={false} disabled={loading} value={text} onChange={e => {setError(''); setFilename(''); setText(e.target.value)}}
                placeholder={'Company,Email,Quantity,Category\nRiver City Cards,river@example.com,2,Premium'}
                className={input + ' mt-2 h-32 resize-y font-mono text-xs'} />
            </label>}
          </> : <div className="space-y-3">
            <p>Type or paste rows in column order. Blank table numbers leave vendors unplaced. Enter the requested quantity.</p>
            <div className="overflow-auto rounded-lg border border-slate-200"><table className="text-left text-xs">
              <thead className="bg-slate-100"><tr>{STRUCTURED_IMPORT_COLUMNS.map(({key}) => <th key={key} className="p-2">{fields[key]}</th>)}</tr></thead>
              <tbody onPaste={handleStructuredPaste}>{structuredRows.map((row,i) => <tr key={i}>{STRUCTURED_IMPORT_COLUMNS.map(({key,placeholder},j) =>
                <td key={key} className="p-1"><input autoComplete="off" className={input + ' min-w-32'} aria-label={fields[key] + ' row ' + (i+1)} data-row-index={i} data-col-index={j}
                  placeholder={placeholder} value={row[key]} onChange={e => handleStructuredCellChange(i,key,e.target.value)}/></td>)}</tr>)}</tbody>
            </table></div>
            <button className={button} onClick={() => setStructuredRows([...structuredRows,createEmptyStructuredRow()])}>Add row</button>
          </div>}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <strong className="mr-2">CSV templates</strong>
            <button className={button} onClick={() => downloadCSV('Vendor-Import.csv',[template])}>Place later</button>
            <button className={button} onClick={() => downloadCSV('Vendor-Preassigned.csv',[[fields.tableNumber,...template]])}>Preassigned</button>
            <button className={button} onClick={() => downloadCSV('Vendor-Example.csv',[template,['Avery','Lee','Prairie Cards','avery@example.com','2','Standard','8ft','Sports, TCG','','paid'],['Jordan','Diaz','River City','jordan@example.com','1','Premium','8ft','TCG','','partial']])}>Example</button>
          </div>
          <p className="text-xs text-slate-500">The file is processed on this device. Only approved vendor fields are added to the show. The planner saves a fingerprint to detect repeated orders. Raw order IDs and unused columns stay out of the plan.</p>
        </>}
        {step === 2 && <>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <strong>{detectSource(source.headers).provider} · {source.rowCount} records</strong>
            <span className="text-xs text-slate-600">Use the item quantity. Order totals cannot tell you how many tables were booked.</span>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{mainKeys.filter(k=>!planning || k!=='tableNumber').map(column)}</div>
          <details className="rounded-lg border border-slate-200 px-3 py-2">
            <summary className="cursor-pointer font-medium">Size, inventory, notes, refunds and other fields</summary>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">{otherKeys.map(column)}
              <label className="text-xs font-semibold">Default size when blank<select className={input + ' mt-1'} value={size} onChange={e => setSize(e.target.value)}>
                <option value="">Leave blank</option><option>8ft</option><option>6ft</option><option>4ft</option></select></label>
            </div>
          </details>
          <p className="text-xs text-slate-600">Auto-assignment uses the earliest registration first. {mapping.registered ? source.rows.filter(r => !valueOf(r,mapping.registered)).length + ' missing dates.' : 'No registration date matched.'} Undated bookings follow in roster order.</p>
          {!planning && mapping.tableNumber && <label className="block"><input type="checkbox" checked={useLabels}
            onChange={e => {setUseLabels(e.target.checked);setOneEach(false)}}/> Use table labels to place vendors. Leave unchecked to import the roster only.</label>}
          {!mapping.quantity && <div className="rounded-lg bg-amber-50 p-3 text-amber-900">{useLabels && mapping.tableNumber
            ? 'Quantity will come from table labels. Each row must have a label or a mapped quantity.'
            : <label><input type="checkbox" checked={oneEach} onChange={e => setOneEach(e.target.checked)}/> No quantity matched. I confirm each selected row is one table.</label>}</div>}
          {mapping.order && <label className="block"><input type="checkbox" checked={inherit} onChange={e => setInherit(e.target.checked)}/> Fill missing contact and payment fields only within a matching order ID</label>}
          <section className="space-y-3 rounded-xl bg-slate-50 p-4">
            {mapping.event ? <label className="block font-medium">Select one show<select className={input + ' mt-1'} value={event} onChange={e => {setEvent(e.target.value);setProducts(new Set());setError('')}}>
              <option value="">Choose a show</option>{events.map(v => <option key={v}>{v}</option>)}
            </select></label> : <p className="font-semibold">Use orders from one show only.</p>}
            {mapping.product && (!mapping.event || event) && !groups.size && <p>No products match this show.</p>}
            {mapping.product ? <>
              <p className="text-sm">Select table reservations. Leave rentals, admission and later balance payments unchecked.</p>
              <div className="grid max-h-52 gap-2 overflow-auto sm:grid-cols-2">
                {[...groups].map(([name,n]) => <label key={name} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white p-2">
                  <input type="checkbox" checked={products.has(name)} onChange={e => {
                    const next = new Set(products)
                    if (e.target.checked) next.add(name)
                    else next.delete(name)
                    setProducts(next)
                    setError('')
                  }}/><span className="min-w-0 flex-1 break-words">{name || 'No product name'}</span><strong>{n}</strong>
                </label>)}
              </div>
            </> : <p>No product filter. Make sure the file contains only table reservations or match the item column above.</p>}
          </section>
        </>}
        {step === 3 && planning && <RegistrationReview mode={planning} name={nextName.trim()} date={nextDate}
          lines={lines} close={onClose} back={()=>{setError('');setStep(2)}} />}
        {step === 3 && !planning && <>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-live="polite">
            {[[accepted.length,'New vendors'],[total,'Requested'],[premium,'Premium'],[placed,'Placed'],[source.rowCount-lines.length+lines.filter(l=>l.excluded && !l.combinedInto).length+(summary?.skippedRows || 0),'Excluded'],[summary?.conflictRows || 0,'Conflicts']].map(([value,label]) =>
              <div key={label} className="rounded-xl bg-slate-100 px-3 py-2"><strong className="block text-xl text-blue-800">{value}</strong><span className="text-xs text-slate-600">{label}</span></div>)}
          </div>
          <div className="space-y-1 text-xs">
            <p className="font-semibold text-slate-700">{total - premium} standard · {total - placed} to place later · {duplicateCount} {duplicateCount === 1 ? 'duplicate' : 'duplicates'} skipped</p>
            {Boolean(premiumShort || standardShort) && <p className="rounded-lg bg-amber-50 p-2 text-amber-900">
              Open tables fall short by {shortfall}. You can still add the vendors and place them later.
            </p>}
          </div>
          <p className="text-xs text-slate-600">{event && <strong>{event} · </strong>}{source.rowCount - lines.length} filtered out by show or product. The planner skips matching orders, emails and public names. Check repeat bookings before applying. Edits reset conflict choices.</p>
          {proposals.length > 0 && <section className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-slate-900">
            <h3 className="font-semibold">Changes to existing bookings</h3>
            <p className="mb-2 text-xs">Only selected updates are applied. Existing seats stay assigned. A missing order never cancels a booking.</p>
            <div className="max-h-56 divide-y overflow-auto">{proposals.map(({vendor,change,reason,records})=>
              <label key={vendor.id} className="flex items-start gap-2 py-2">
                {change && <input type="checkbox" aria-label={'Update '+vendorDisplayName(vendor)}
                  checked={changes.some(c=>c.before===vendor)} onChange={e=>{
                    setChanges(e.target.checked ? [...changes,change] : changes.filter(c=>c.before!==vendor))
                    setConfirmed(false)
                  }}/>}
                <span><strong>{vendorDisplayName(vendor)}</strong> · {reason}
                  <span className="block text-xs">Rows {records.join(', ')} · {describe(vendor)} {change && <>→ {describe(change.after)}</>}</span>
                </span>
              </label>)}</div>
          </section>}
          {pairs.length>0 && <section className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm">
            <h3 className="font-semibold">Review split bookings</h3>
            <p>Combine only if both purchases are for the same vendor and show. Split bookings are placed later. Save a show backup to retain the split.</p>
            {pairs.map(pair=><div key={pair.first.record} className="flex flex-wrap items-center justify-between gap-2">
              <span>{pair.first.data.companyName||pair.first.data.vendorName} · {pair.standard} standard + {pair.premium} premium</span>
              <button className={button} onClick={()=>stage(combineSplit(lines,pair))}>Split booking from rows {pair.first.record} and {pair.second.record}</button>
            </div>)}
          </section>}
          {suggestions.length > 0 && <section aria-label="Additional orders" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs">
            <h3 className="font-semibold">Check additional orders</h3>
            <p>These orders match the same name, email, product and tier. Only combine separate purchases for this show. Leave duplicate exports and balance payments skipped.</p>
            <div className="mt-2 max-h-52 divide-y divide-amber-200 overflow-auto">
              {suggestions.map(({original,extra}) => <div key={extra.record} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 break-words">
                  <strong>{original.data.companyName || [original.data.vendorName,original.data.vendorLastName].join(' ')}</strong>
                  <p>Row {original.record} ({original.order}) + row {extra.record} ({extra.order})</p>
                  <p>{original.data.quantity} + {extra.data.quantity} = {Number(original.data.quantity) + Number(extra.data.quantity)} {original.data.vendorCategory.toLowerCase()} tables</p>
                </div>
                <button className={button} onClick={() => stage(combineOrders(lines,original,extra))}>Combine rows {original.record} and {extra.record}</button>
              </div>)}
            </div>
          </section>}
          {combined > 0 && <p className="text-xs font-semibold text-teal-800">{combined} additional {combined === 1 ? 'order' : 'orders'} included. Use Back to reset combinations and edits.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label><input type="checkbox" checked={issuesOnly} onChange={e => { setIssuesOnly(e.target.checked); setPage(0) }}/> Conflicts, exclusions and personal names</label>
            {lastPage > 0 && <div className="flex items-center gap-2">
              <button className={button} disabled={!currentPage} onClick={() => setPage(currentPage-1)}>Previous</button>
              <span>{currentPage+1} / {lastPage+1}</span>
              <button className={button} disabled={currentPage === lastPage} onClick={() => setPage(currentPage+1)}>Next page</button>
            </div>}
          </div>
          {!visible.length && <p>No rows match this filter.</p>}
          <div className="divide-y divide-slate-200">
            {visible.slice(currentPage*pageSize,(currentPage+1)*pageSize).map(({line,i,row}) => {
              const {data, record} = line
              const conflict = row?.conflict
              const skipped = row?.status === 'skipped'
              function update(changes: Partial<OrderLine['data']>) {
                stage(lines.map((item,j) => j === i ? {...item,data:{...item.data,...changes}} : item))
              }
              return <div key={record} className="py-3 text-xs">
                <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[1fr_2fr_0.7fr_1fr_1fr_1.5fr]">
                  <div className="min-w-0 break-words">
                    <label className="flex items-center gap-2 py-1 font-semibold"><input type="checkbox" aria-label={'Include record '+record} checked={!!line.combinedInto || (!line.excluded && !skipped)} disabled={!!line.blocked || skipped || !!line.premiumTables || !!line.additionalOrderFingerprints?.length}
                      onChange={e => stage(lines.map((item,j) => i === j ? {...item,excluded:!e.target.checked} : item))}/>Row {record}</label>
                    <span className="text-slate-500">{[line.order,line.product,line.variation,line.status].filter(Boolean).join(' · ')}</span>
                  </div>
                  <label className="min-w-0">Public name
                    <input autoComplete="off" aria-label={'Public name row '+record} className={input} value={data.companyName} disabled={line.excluded}
                      placeholder={[data.vendorName,data.vendorLastName].filter(Boolean).join(' ') || 'Enter name'} onChange={e => update({companyName:e.target.value})}/>
                    {!data.companyName.trim() && <span className="block break-words font-medium text-amber-800">Personal name · {data.vendorName} {data.vendorLastName}</span>}
                    <span className="break-all text-slate-500">{data.email || 'No email'}</span>
                  </label>
                  <label>Quantity<input aria-label={'Quantity row '+record} className={input} inputMode="numeric" disabled={line.excluded||!!line.premiumTables}
                    value={data.quantity} onChange={e => update({quantity:e.target.value})}/>
                    <span className="text-slate-500">{data.tableSize}</span></label>
                  <label>Tier<select aria-label={'Tier row '+record} className={input} value={data.vendorCategory} disabled={line.excluded||!!line.premiumTables}
                    onChange={e => update({vendorCategory:e.target.value})}>
                    {unique([data.vendorCategory,'Standard','Premium']).map(v => <option key={v}>{v}</option>)}
                  </select>{line.premiumTables ? <span>{line.premiumTables} premium</span> : data.vendorCategory !== 'Check tier' && !/^(premium|standard)$/i.test(data.vendorCategory) && <span className="text-amber-800">Treated as standard</span>}</label>
                  <label>Payment<select aria-label={'Payment row '+record} className={input} value={data.paymentStatus || 'unknown'} disabled={line.excluded}
                    onChange={e => update({paymentStatus:e.target.value})}>
                    {unique([data.paymentStatus,'unknown','paid','partial','unpaid','comped']).map(v => <option key={v}>{v}</option>)}
                  </select></label>
                  <div className="min-w-0 break-words">
                    {line.excluded ? <strong className="text-slate-500">{line.blocked || 'Excluded'}</strong>
                      : conflict ? <>
                        <strong className="text-amber-800">{conflict.type === 'duplicate-vendor' ? 'Duplicate skipped' : skipped ? 'Skipped' : conflict.resolution === 'create-unplaced' ? 'Place later' : 'Check row'}</strong>
                        {conflict.type !== 'duplicate-vendor' && <select className={input} aria-label={'Resolve row '+record} value={conflict.resolution || ''} onChange={e => {
                          if (!row) return
                          if (!e.target.value) { stage(lines); return }
                          useEditorStore.getState().resolveImportConflict(row.rowIndex,e.target.value === 'skip' ? 'skip' : 'create-unplaced')
                          setConfirmed(false)
                        }}>
                          <option value="">Choose action</option><option value="skip">Skip row</option>
                          {canCreateUnplaced(conflict) && <option value="create-unplaced">Create vendor only</option>}
                        </select>}
                      </> : <strong className="text-teal-800">{data.tableNumber ? 'Assign tables' : 'Place later'}</strong>}
                    {useLabels && mapping.tableNumber && <label className="mt-1 block">Table labels
                      <input className={input} aria-label={'Table labels row '+record} disabled={line.excluded} placeholder="Place later"
                        value={data.tableNumber} onChange={e => update({tableNumber:e.target.value})}/></label>}
                  </div>
                </div>
                {!line.excluded && <details className="mt-1">
                  <summary className="cursor-pointer font-medium text-blue-700">Contact and booking details</summary>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(['vendorName','vendorLastName','email','tableSize','inventory','notes','color'] as const).map(k =>
                      <label key={k}>{labels[k]}<input className={input} autoComplete="off" aria-label={labels[k]+' row '+record}
                        value={data[k]} onChange={e => update({[k]: e.target.value})}/></label>)}
                  </div>
                </details>}
                {conflict && <p className="mt-1 rounded bg-amber-50 p-2 text-amber-900">{conflict.message} {conflict.type === 'duplicate-vendor' && 'For an additional order, verify the tier and adjust the original booking separately.'} {conflict.resolution === 'create-unplaced' && 'The vendor will be added with zero assignments.'}</p>}
              </div>
            })}
          </div>
        </>}
        {step === 4 && <div role="status" className="space-y-3 py-6 text-center">
          <Check className="mx-auto text-teal-700" size={32}/><h3 className="text-xl font-semibold">Roster updated</h3><p>{result}</p>
          <p>Use Undo to reverse this import in one step.</p>
        </div>}
      </div>
      {(!planning || step !== 3) && <footer className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50 p-3">
        {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
        {step === 3 && (tooMany ? <p role="alert">Reduce this import to 5,000 requested tables and a roster of at most 5,000 vendors.</p> : summary?.conflictRows ? <p role="status" className="text-amber-900">Resolve or exclude {summary.conflictRows} {summary.conflictRows === 1 ? 'row' : 'rows'} before importing.</p> :
          accepted.length || changes.length ? <label className="flex items-start gap-2 text-xs sm:text-sm">
            <input type="checkbox" className="mt-1" checked={confirmed} onChange={e => setConfirmed(e.target.checked)}/>
            I checked the show, public names, quantities, tiers, payments and excluded rows. Backups and vendor CSVs contain private data.</label> : <p role="status">No new vendors to import. The roster is unchanged.</p>)}
        <div className={step === 3 ? 'grid grid-cols-2 gap-2 sm:flex sm:items-center sm:justify-between' : 'flex items-center justify-between gap-2'}>
          {step < 4 && <button disabled={loading} className={button} onClick={() => { if (step === 1) onClose(); else { cancel(); setStep(step-1);setError('') } }}>{step === 1 ? 'Cancel' : 'Back'}</button>}
          {step === 1 && <button className={primary} disabled={loading || !(mode === 'file' ? text.trim() : structuredRows.some(r => Object.values(r).some(v => v.trim())))} onClick={()=>{
            if (planning==='next' && (!nextName.trim() || !nextDate || nextName.trim().toLowerCase()===show.trim().toLowerCase())) return setError('Enter a distinct new show name and date.')
            parse()
          }}>Match columns</button>}
          {step === 2 && <button className={primary} disabled={loading} onClick={review}>{loading ? 'Checking orders…' : 'Review vendors'}</button>}
          {step === 3 && <>
            <button className={button} onClick={() => useEditorStore.getState().saveLayoutToFile()}>Back up show</button>
            <button className={button + ' inline-flex items-center justify-center gap-1'} disabled={!canApply || !accepted.length || !!changes.length || accepted.some(r=>r.mapped.premiumTables)} onClick={() => session && downloadCSV('Vendor-Import.csv',plannerCSV(session.rows))}><Download size={14}/>Save CSV</button>
            <button className={primary} disabled={!canApply} onClick={apply}>Apply import</button>
          </>}
          {step === 4 && <button className={primary + ' ml-auto'} onClick={() => {useEditorStore.getState().setWorkspacePanel('roster');onClose()}}>View roster</button>}
        </div>
      </footer>}
    </div>
  </dialog>
}
