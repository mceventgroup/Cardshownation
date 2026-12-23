'use client'

import { useState, useCallback, useEffect, useRef } from 'react'
import { useEditorStore, selectCanUndo, selectCanRedo, selectSelectedIds, selectTables } from '@floorplanner/store/index'
import type { TableId } from '@floorplanner/domain/types'
import { getPendingChangesMessage, hasPendingEditorChanges } from '@floorplanner/lib/editor-save-state'
import { keepCurrentDeviceShow, saveCurrentShow } from '@floorplanner/lib/save-show'
import Link from 'next/link'
import { ArrowLeft, ChevronDown, Ellipsis, Printer, Redo2, Undo2 } from 'lucide-react'
import type { FloorplanEditorPageProps } from '@/app/floorplanner/editor-page'
import { WorkspaceTabs, WorkspaceTools } from './WorkspaceTools'
import ImportModal from './ImportModal'
import ExportModal from './ExportModal'
import LayoutManagerModal from './LayoutManagerModal'
import HelpCheatSheetModal from './HelpCheatSheetModal'
import BackgroundImageModal from './BackgroundImageModal'

const OPEN_HELP_EVENT = 'floorplanner:open-help'
const OPEN_VENDOR_IMPORT_EVENT = 'floorplanner:open-vendor-import'

interface ToolbarProps {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  navigation?: FloorplanEditorPageProps['navigation']
}

export default function Toolbar({ theme, onToggleTheme, navigation }: ToolbarProps) {
  const cloudSaveStatus = useEditorStore(s => s.cloudSaveStatus)
  const cloudSaveError = useEditorStore(s => s.cloudSaveError)
  const canUndo = useEditorStore(selectCanUndo)
  const canRedo = useEditorStore(selectCanRedo)
  const undo = useEditorStore(s => s.undo)
  const redo = useEditorStore(s => s.redo)
  const loadFromFile = useEditorStore(s => s.loadLayoutFromFile)
  const setShowMode = useEditorStore(s => s.setShowMode)
  const settings = useEditorStore(s => s.settings)
  const dispatch = useEditorStore(s => s.dispatch)
  const saveStatus = useEditorStore(s => s.saveStatus)
  const saveError = useEditorStore(s => s.saveError)
  const activeDocumentSource = useEditorStore(s => s.activeDocumentSource)
  const currentDocumentHash = useEditorStore(s => s.currentDocumentHash)
  const lastCloudSyncHash = useEditorStore(s => s.lastCloudSyncHash)
  const lastFileSyncHash = useEditorStore(s => s.lastFileSyncHash)
  const selectedIds = useEditorStore(selectSelectedIds)
  const tables = useEditorStore(selectTables)

  const [showImport, setShowImport] = useState<false | true | 'next' | 'sync'>(false)
  const [showFloorPlanImport, setShowFloorPlanImport] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [showLayouts, setShowLayouts] = useState(false)
  const [savingShow, setSavingShow] = useState(false)
  const [saveMessage, setSaveMessage] = useState<string | null>(null)
  const [showHelp, setShowHelp] = useState(false)
  const [openMenu, setOpenMenu] = useState<'project' | 'more' | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)

  const confirmDiscardCurrentWork = useCallback((action: string) => {
    const state = useEditorStore.getState()
    if (state.activeDocumentSource === 'browser') {
      try { keepCurrentDeviceShow(); return true }
      catch (error) { setFileError(error instanceof Error ? error.message : 'Save failed.'); return false }
    }
    if (!hasPendingEditorChanges({
      saveStatus: state.saveStatus,
      saveError: state.saveError,
      activeDocumentSource: state.activeDocumentSource,
      currentDocumentHash: state.currentDocumentHash,
      lastCloudSyncHash: state.lastCloudSyncHash,
      lastFileSyncHash: state.lastFileSyncHash,
    })) {
      return true
    }
    return window.confirm(getPendingChangesMessage(action))
  }, [])

  const handleStartNewLayout = useCallback(() => {
    if (!confirmDiscardCurrentWork('Start a new layout')) return
    try { keepCurrentDeviceShow() } catch (error) { setFileError(error instanceof Error ? error.message : 'Save failed.'); return }
    useEditorStore.getState().clearLayout()
    setOpenMenu(null)
  }, [confirmDiscardCurrentWork])

  const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    try { keepCurrentDeviceShow() } catch (error) { setFileError(error instanceof Error ? error.message : 'Save failed.'); return }
    const err = await loadFromFile(file)
    if (err) setFileError(err)
  }, [loadFromFile])

  const openFilePicker = useCallback(() => {
    if (!confirmDiscardCurrentWork('Open a file')) return
    setOpenMenu(null)
    fileInputRef.current?.click()
  }, [confirmDiscardCurrentWork])

  const openBrowserLayouts = useCallback(() => {
    setSaveMessage(null)
    setShowLayouts(true)
    setOpenMenu(null)
  }, [])

  const saveToCloud = useCallback(async () => {
    if (savingShow) return
    setSavingShow(true)
    setFileError(null)
    setSaveMessage(null)
    try { setSaveMessage(await saveCurrentShow()) }
    catch (error) { setFileError(error instanceof Error ? error.message : 'The show could not be saved. Please try again.') }
    finally { setSavingShow(false) }
  }, [savingShow])

  useEffect(() => {
    const save = () => { void saveToCloud() }
    window.addEventListener('floorplanner:save-show', save)
    return () => window.removeEventListener('floorplanner:save-show', save)
  }, [saveToCloud])

  const saveToFile = useCallback(() => {
    useEditorStore.getState().saveLayoutToFile()
    setOpenMenu(null)
  }, [])

  const openHelp = useCallback(() => {
    setOpenMenu(null)
    window.setTimeout(() => {
      setShowHelp(true)
    }, 0)
  }, [])

  const updateTitle = useCallback((value: string) => {
    setSaveMessage(null)
    dispatch({
      type: 'UPDATE_SETTINGS',
      prev: { eventName: settings.eventName },
      next: { eventName: value },
      timestamp: Date.now(),
    })
  }, [dispatch, settings.eventName])

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      const target = event.target
      if (!(target instanceof Node)) return
      if (toolbarRef.current?.contains(target)) return
      setOpenMenu(null)
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpenMenu(null)
    }

    function handleOpenHelp() {
      openHelp()
    }

    function handleOpenVendorImport() {
      setOpenMenu(null)
      window.setTimeout(() => {
        setShowImport(true)
      }, 0)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleEscape)
    window.addEventListener(OPEN_HELP_EVENT, handleOpenHelp)
    window.addEventListener(OPEN_VENDOR_IMPORT_EVENT, handleOpenVendorImport)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleEscape)
      window.removeEventListener(OPEN_HELP_EVENT, handleOpenHelp)
      window.removeEventListener(OPEN_VENDOR_IMPORT_EVENT, handleOpenVendorImport)
    }
  }, [openHelp])

  function toggleMenu(name: 'project' | 'more') {
    setOpenMenu(prev => prev === name ? null : name)
  }

  const hasPendingChanges = hasPendingEditorChanges({
    saveStatus,
    saveError,
    activeDocumentSource,
    currentDocumentHash,
    lastCloudSyncHash,
    lastFileSyncHash,
  })
  const selectedTableIds = [...selectedIds].filter(id => tables[id]) as TableId[]
  const selectedPremiumCount = selectedTableIds.filter(id => tables[id]?.premium).length
  const hasSelection = selectedTableIds.length > 0
  const allSelectedPremium = hasSelection && selectedPremiumCount === selectedTableIds.length
  const saveIndicator = cloudSaveStatus === 'error'
    ? 'Cloud autosave paused'
    : cloudSaveStatus === 'saving'
      ? 'Saving to your account…'
      : cloudSaveStatus === 'waiting'
        ? 'Cloud autosave pending'
        : saveStatus === 'error'
    ? 'Device save failed'
    : saveStatus === 'saving'
      ? 'Saving on this device…'
      : hasPendingChanges
        ? (activeDocumentSource === 'cloud' ? 'Account changes need saving' : 'Changes need saving')
        : (activeDocumentSource === 'cloud' ? 'Saved to your account' : 'Saved on this device')

  const toggleSelectedPremium = useCallback(() => {
    if (selectedTableIds.length === 0) return

    const nextPremium = !allSelectedPremium
    const prev = Object.fromEntries(
      selectedTableIds.map(id => [id, tables[id]?.premium ?? false]),
    )

    dispatch({
      type: 'SET_TABLE_PREMIUM',
      tableIds: selectedTableIds,
      premium: nextPremium,
      prev,
      timestamp: Date.now(),
    })
  }, [allSelectedPremium, dispatch, selectedTableIds, tables])

  return (
    <div className="sticky top-0 z-30 shrink-0">
      <div ref={toolbarRef} className="relative z-30 shrink-0">
        <div onClick={e => {
          if (!(e.target as Element).closest('[aria-haspopup="menu"]')) setOpenMenu(null)
        }} className="flex flex-wrap items-center gap-x-1 bg-slate-950 px-2 text-white md:flex-nowrap lg:gap-x-2 lg:px-3">
          {navigation && (
            <Link href={navigation.href} title={navigation.label} aria-label={navigation.label}
              className="grid h-9 w-8 shrink-0 place-items-center rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white">
              <ArrowLeft size={17} />
            </Link>
          )}
          <button disabled={savingShow} onClick={() => toggleMenu('project')} aria-label="Project" aria-haspopup="menu"
            aria-expanded={openMenu === 'project'}
            className="my-2 inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-700 px-2 text-xs font-semibold hover:bg-slate-800 aria-expanded:bg-slate-800">
            Project <ChevronDown size={14} aria-hidden />
          </button>
          <label className="min-w-0 flex-1 px-1 md:max-w-60">
            <span className="sr-only">Floor plan title</span>
            <input id="floorplanner-title" type="text" value={settings.eventName} onChange={e => updateTitle(e.target.value)}
              placeholder="Untitled floor plan" title={settings.eventName}
              className="w-full truncate rounded-md border border-transparent bg-transparent px-1 py-1.5 text-sm font-semibold text-white placeholder:text-slate-400 hover:border-slate-700 focus:border-cyan-400 focus:outline-none" />
          </label>
          <WorkspaceTabs onShortcuts={openHelp} />
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5 md:ml-auto">
            <span role="status" className={`hidden px-2 text-xs xl:inline ${saveStatus === 'error' || cloudSaveStatus === 'error' ? 'text-rose-300' : hasPendingChanges ? 'text-amber-200' : 'text-emerald-300'}`}>
              {saveIndicator}
            </span>
            <button onClick={() => { setOpenMenu(null); void saveToCloud() }} disabled={savingShow} title={saveIndicator}
              className="h-9 rounded-lg border border-slate-600 px-2 text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 sm:px-3">
              {savingShow ? 'Saving…' : 'Save'}
            </button>
            <button onClick={() => { setShowExport(true); setOpenMenu(null) }} aria-label="Print & share" title="Print & share"
              className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-2 text-xs font-semibold hover:bg-blue-500 sm:px-3">
              <Printer size={16} aria-hidden /><span className="hidden sm:inline">Print &amp; share</span>
            </button>
            <button onClick={() => toggleMenu('more')} aria-label="More floor planner options" aria-haspopup="menu"
              aria-expanded={openMenu === 'more'} className="grid h-9 w-8 place-items-center rounded-lg hover:bg-slate-800 aria-expanded:bg-slate-800">
              <Ellipsis size={19} />
            </button>
          </div>
        </div>
        {openMenu === 'project' && (
          <div role="menu" className="absolute left-2 top-full mt-1 max-h-[70dvh] w-[min(320px,calc(100vw-16px))] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
            {navigation && <div className="break-words px-3 py-2 text-xs text-slate-600">{navigation.detail}</div>}
            {navigation?.billing && <Link role="menuitem" href="/floorplanner/billing" className="block rounded-xl px-3 py-2 text-sm text-blue-700 hover:bg-blue-50">Manage billing</Link>}
            <div className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Start or open</div>
            {[
              ['New show', 'Keep this show and start a fresh plan', handleStartNewLayout],
              ['Create next show', 'Compare registrations and keep returning vendors in place', () => { setOpenMenu(null); setShowImport('next') }],
              ['Sync registrations', 'Review updated orders for this show', () => { setOpenMenu(null); setShowImport('sync') }],
              ['Open saved show', 'Browse device and account saves', openBrowserLayouts],
              ['Open backup file', 'Load a .json floor plan', openFilePicker],
            ].map(([label, description, action]) => (
              <button key={label as string} role="menuitem" onClick={action as () => void} className="w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50">
                <span className="block text-sm font-medium text-slate-800">{label as string}</span>
                <span className="block text-xs text-slate-500">{description as string}</span>
              </button>
            ))}
            <div className="my-2 border-t border-slate-100" />
            <button role="menuitem" onClick={saveToFile} className="w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50">
              <span className="block text-sm font-medium text-slate-800">Download backup</span>
              <span className="block text-xs text-slate-500">Save an editable copy to your computer</span>
            </button>
            <button role="menuitem" onClick={() => { setShowFloorPlanImport(true); setOpenMenu(null) }} className="w-full rounded-xl px-3 py-2 text-left hover:bg-slate-50">
              <span className="block text-sm font-medium text-slate-800">Import building drawing</span>
              <span className="block text-xs text-slate-500">Trace over an existing map</span>
            </button>
          </div>
        )}

        {openMenu === 'more' && (
          <div role="menu" className="absolute right-2 top-full mt-1 max-h-[70dvh] w-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
            <button role="menuitem" onClick={() => { setShowMode(true); setOpenMenu(null) }} className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Presentation view
            </button>
            <button role="menuitem" onClick={() => { onToggleTheme(); setOpenMenu(null) }} className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Appearance
              <span className="text-xs font-normal text-slate-400">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            <button role="menuitem" onClick={openHelp} className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Help & shortcuts
              <kbd className="rounded border border-slate-200 px-1.5 py-0.5 text-xs font-normal text-slate-400">?</kbd>
            </button>
          </div>
        )}

      </div>
      <WorkspaceTools historyActions={
        <div className="ml-auto flex items-center text-slate-700">
            <button onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo"
              className="grid h-9 w-8 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30">
              <Undo2 size={16} />
            </button>
            <button onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo"
              className="grid h-9 w-8 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30">
              <Redo2 size={16} />
            </button>
        </div>
      } selectionActions={hasSelection && (
        <button onClick={toggleSelectedPremium} aria-pressed={allSelectedPremium} title="Toggle premium for selected tables (P)"
          className="hidden min-h-9 rounded-lg border border-amber-200 bg-amber-50 sm:block px-2 text-xs font-semibold text-amber-900 hover:bg-amber-100">
          {allSelectedPremium ? 'Remove premium' : 'Mark premium'}
        </button>
      )} />

      {showImport && <ImportModal planning={showImport === true ? undefined : showImport} onClose={() => setShowImport(false)} />}
      {showFloorPlanImport && <BackgroundImageModal onClose={() => setShowFloorPlanImport(false)} />}
      {showExport && <ExportModal onClose={() => setShowExport(false)} />}
      {showLayouts && <LayoutManagerModal onClose={() => setShowLayouts(false)} />}
      {showHelp && <HelpCheatSheetModal onClose={() => setShowHelp(false)} />}

      <input
        ref={fileInputRef}
        type="file"
        accept=".json"
        className="hidden"
        onChange={handleFileChange}
      />

      {cloudSaveError && !fileError && <div role="alert" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">{cloudSaveError}</div>}
      {saveMessage && !fileError && <div role="status" className="fixed bottom-12 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 shadow-lg">{saveMessage}<button aria-label="Dismiss save message" onClick={() => setSaveMessage(null)}>×</button></div>}
      {fileError && (
        <div className="fixed bottom-10 left-1/2 -translate-x-1/2 bg-red-600 text-white text-sm px-4 py-2 rounded shadow-lg z-50 flex items-center gap-3">
          <span>{fileError}</span>
          <button onClick={() => setFileError(null)} className="ml-2 font-bold hover:opacity-75">x</button>
        </div>
      )}
    </div>
  )
}
