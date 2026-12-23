'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Armchair, ChevronDown, ClipboardCheck, Download, Eye, FileSpreadsheet, Printer, X } from 'lucide-react'
import { useEditorStore } from '@floorplanner/store/index'
import { downloadPublicDirectory, downloadStaffRoster, vendorReports } from '@floorplanner/domain/vendor-converter'
import { exportVendorAssignmentsCsv, printVendorManifest } from '@floorplanner/lib/export'
import { CATEGORY_MAP_KEY, isCategoryView } from '@floorplanner/lib/inventory-categories'
import { downloadShareImage, downloadSharePdf } from '@floorplanner/lib/share-assignments'
import { needsAssignments, printOptions, printPages, type PrintMode } from '@floorplanner/lib/show-kit'
import ExportModal from './ExportModal'

const item = 'flex min-h-10 items-center gap-2 rounded-lg px-2 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40'
const heading = 'px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500'

export default function PrintShareMenu({ onOpen }: { onOpen?: () => void }) {
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<PrintMode | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const vendorCount = useEditorStore(s => open ? Object.keys(s.vendors).length : 0)
  const hasAssignments = useEditorStore(s => open && Object.values(s.vendorAssignments).some(a => s.tables[a.tableId]))
  const closePreview = useCallback(() => setPreview(null), [])

  function close() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!open) return
    menu.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus({ preventScroll: true })
    function outside(e: Event) {
      if (e.target instanceof Node && !menu.current?.contains(e.target) && !trigger.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])

  async function run(action: (data: ReturnType<typeof useEditorStore.getState>) => void | Promise<void>) {
    close()
    setError('')
    setBusy(true)
    try { await action(useEditorStore.getState()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not prepare this file. Please try again.') }
    finally { setBusy(false) }
  }

  function quickDownload(mode: PrintMode, format: 'PDF' | 'JPG' | 'PNG') {
    void run(data => {
      const category = isCategoryView(data.showInventoryKey) ? data.showInventoryKey! : CATEGORY_MAP_KEY
      const pages = printPages(data, mode, category)
      const title = (data.settings.eventName || 'Card Show') + '-' + mode
      return format === 'PDF' ? downloadSharePdf(pages, title) : downloadShareImage(pages[0], title, format === 'PNG' ? 'png' : 'jpg')
    })
  }

  return <>
    <button type="button" ref={trigger} aria-label="Print & share" title="Print & share" aria-haspopup="menu"
      aria-expanded={open} aria-controls={open ? 'print-share-menu' : undefined} disabled={busy}
      onClick={() => { if (!open) onOpen?.(); setOpen(!open); setError('') }}
      onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); onOpen?.(); setOpen(true) } }}
      className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-white hover:bg-slate-800 aria-expanded:bg-slate-800 disabled:opacity-60">
      <Printer size={16} aria-hidden /><span className="hidden sm:inline">Print &amp; share</span><ChevronDown size={14} aria-hidden />
    </button>
    {open && <div id="print-share-menu" ref={menu} role="menu" aria-label="Print & share"
      onKeyDown={e => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
        if (e.key === 'Tab') { close(); return }
        const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
        if (!keys.includes(e.key)) return
        e.preventDefault()
        const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
        const index = buttons.findIndex(button => button === document.activeElement)
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : index + (e.key === 'ArrowDown' ? 1 : -1)
        buttons[(next + buttons.length) % buttons.length].focus()
      }}
      className="absolute right-2 top-full z-50 mt-1 grid max-h-[calc(100dvh-10rem)] w-[min(546px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 bg-white p-2 font-normal text-slate-900 shadow-2xl sm:grid-cols-[1.12fr_1fr]">
      <div className="sm:pr-2">
        <div className={heading}>Preview &amp; download</div>
        {printOptions.map(option => {
          const disabled = needsAssignments(option.mode) && !hasAssignments
          return <div key={option.mode} className="flex items-center gap-1" title={disabled ? 'Assign vendors to tables first' : undefined}>
            <button role="menuitem" tabIndex={-1} className={item + ' flex-1'} disabled={disabled}
              aria-label={'Preview ' + option.label} onClick={() => { close(); setPreview(option.mode) }}>
              <Eye size={15} aria-hidden className="shrink-0 text-slate-500" />{option.label}
            </button>
            {'format' in option && <button role="menuitem" tabIndex={-1} disabled={disabled}
              aria-label={`Download ${option.label} ${option.format}`}
              className="flex min-h-9 w-16 items-center justify-center gap-1 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40"
              onClick={() => quickDownload(option.mode, option.format)}>
              <Download size={14} aria-hidden />{option.format}
            </button>}
          </div>
        })}
        {!hasAssignments && <p className="px-2 py-1 text-xs text-slate-500">Assign tables to unlock vendor materials.</p>}
      </div>
      <div className="border-t border-slate-200 pt-2 sm:border-l sm:border-t-0 sm:pl-2 sm:pt-0">
        <div className={heading}>CSV downloads</div>
        <button role="menuitem" tabIndex={-1} className={item + ' w-full py-2'} disabled={!vendorCount}
          onClick={() => void run(data => downloadStaffRoster(vendorReports(data.tables, data.vendors, data.vendorAssignments)))}>
          <FileSpreadsheet size={17} aria-hidden className="shrink-0" />
          <span>Vendor CSV <span className="text-xs text-slate-500">({vendorCount})</span>
            <span className="block text-xs font-normal text-slate-600">Private · All bookings, contacts, payments and notes</span>
          </span>
        </button>
        <button role="menuitem" tabIndex={-1} className={item + ' w-full py-2'} disabled={!hasAssignments}
          onClick={() => void run(data => {
            const issue = downloadPublicDirectory(vendorReports(data.tables, data.vendors, data.vendorAssignments))
            if (issue) setError(issue)
          })}>
          <FileSpreadsheet size={17} aria-hidden className="shrink-0" />
          <span>Public directory CSV<span className="block text-xs font-normal text-slate-600">Names and table numbers only</span></span>
        </button>
        <button role="menuitem" tabIndex={-1} className={item + ' w-full py-2'} disabled={!hasAssignments}
          onClick={() => void run(data => exportVendorAssignmentsCsv(data.tables, data.vendors, data.vendorAssignments, data.room, (data.settings.eventName || 'show') + '-assignments'))}>
          <FileSpreadsheet size={17} aria-hidden className="shrink-0" />
          <span>Assignment CSV<span className="block text-xs font-normal text-slate-600">Private · Rooms, tables and notes</span></span>
        </button>
        <div className={heading + ' mt-2 border-t border-slate-200 pt-3'}>Print checklists</div>
        <button role="menuitem" tabIndex={-1} className={item + ' w-full'} disabled={!vendorCount}
          onClick={() => void run(data => printVendorManifest(data.tables, data.vendors, data.vendorAssignments, data.settings.eventName))}>
          <ClipboardCheck size={16} aria-hidden />Print check-in list
        </button>
        <button role="menuitem" tabIndex={-1} className={item + ' w-full'} disabled={!vendorCount}
          onClick={() => void run(data => printVendorManifest(data.tables, data.vendors, data.vendorAssignments, data.settings.eventName, { casesOnly: true }))}>
          <Armchair size={16} aria-hidden />Print case rentals
        </button>
      </div>
    </div>}
    {busy && <div role="status" className="absolute right-2 top-full rounded-lg bg-slate-900 p-3 text-sm text-white">Preparing file…</div>}
    {error && <div role="alert" className="absolute right-2 top-full flex max-w-sm items-center gap-2 rounded-lg bg-red-700 p-3 text-sm text-white">
      {error}<button aria-label="Dismiss export error" onClick={() => setError('')}><X size={16} /></button>
    </div>}
    {preview && <ExportModal initialMode={preview} onClose={closePreview} />}
  </>
}
