'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useCloudAutosave } from '@floorplanner/hooks/useCloudAutosave'
import { useKeyboardShortcuts } from '@floorplanner/hooks/useKeyboardShortcuts'
import { prepareDraftScope, useEditorStore, selectShowCaseHighlights, selectShowInventoryKey, selectShowMode, selectShowSectionColors } from '@floorplanner/store/index'
import { exportFloorplanImage, exportVendorAssignmentsCsv, exportVendorListImage, printShowModeSheet, printVendorManifest, printVendorTableAssignments } from '@floorplanner/lib/export'
import WorkspacePrivacy from './WorkspacePrivacy'
import { hasPendingEditorChanges } from '@floorplanner/lib/editor-save-state'
import { loadFromLocalStorage } from '@floorplanner/lib/persistence'
import { configureFloorplannerRuntime } from '@floorplanner/lib/runtime'
import { buildShowInventoryOptions } from '@floorplanner/lib/show-inventory'
import { CATEGORY_MAP_KEY, CATEGORY_STYLES, isCategoryView, selectedCategory, vendorCategories } from '@floorplanner/lib/inventory-categories'
import CategoryMapControls from '../CategoryMapControls'
import type { FloorplanEditorPageProps } from '@/app/floorplanner/editor-page'
import Toolbar from './Toolbar'
import PrintShareMenu from './PrintShareMenu'
import { WorkspaceInspector } from './WorkspaceTools'
import ShowDesk from './ShowDesk'
import ShowModeSidebar from './ShowModeSidebar'
import ShowModeVendorList from './ShowModeVendorList'
import HelpCheatSheetModal from './HelpCheatSheetModal'
import FirstRunModal from './FirstRunModal'

const KonvaCanvas = dynamic(() => import('./KonvaCanvas'), {
  ssr: false,
  loading: () => (
    <div className="flex h-full min-h-[320px] items-center justify-center bg-slate-200 text-sm text-slate-600">
      Loading canvas...
    </div>
  ),
})

const FIRST_RUN_BYPASS_KEY = 'floorplanner:onboarding:bypass'
const EDITOR_THEME_KEY = 'floorplanner:theme'

type EditorTheme = 'light' | 'dark'

function readBypassPreference(): boolean {
  try {
    return window.localStorage.getItem(FIRST_RUN_BYPASS_KEY) === 'true'
  } catch {
    return false
  }
}

function writeBypassPreference(skipNextTime: boolean): void {
  try {
    if (skipNextTime) {
      window.localStorage.setItem(FIRST_RUN_BYPASS_KEY, 'true')
    } else {
      window.localStorage.removeItem(FIRST_RUN_BYPASS_KEY)
    }
  } catch {
    // Ignore browsers that block localStorage access.
  }
}

function readEditorThemePreference(): EditorTheme {
  try {
    return window.localStorage.getItem(EDITOR_THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function writeEditorThemePreference(theme: EditorTheme): void {
  try {
    window.localStorage.setItem(EDITOR_THEME_KEY, theme)
  } catch {
    // Ignore browsers that block localStorage access.
  }
}

export default function EditorShell({
  cloudBasePath,
  initialCloudLayout,
  showLabel,
  storageNamespace,
  navigation,
}: FloorplanEditorPageProps) {
  useKeyboardShortcuts()
  useCloudAutosave()
  const hydrateFromStorage = useEditorStore(s => s.hydrateFromStorage)
  const loadDocumentSlice = useEditorStore(s => s.loadDocumentSlice)
  const showMode = useEditorStore(selectShowMode)
  const showCaseHighlights = useEditorStore(selectShowCaseHighlights)
  const showSectionColors = useEditorStore(selectShowSectionColors)
  const showInventoryKey = useEditorStore(selectShowInventoryKey)
  const setShowMode = useEditorStore(s => s.setShowMode)
  const setShowCaseHighlights = useEditorStore(s => s.setShowCaseHighlights)
  const setShowSectionColors = useEditorStore(s => s.setShowSectionColors)
  const setShowInventoryKey = useEditorStore(s => s.setShowInventoryKey)
  const saveStatus = useEditorStore(s => s.saveStatus)
  const saveError = useEditorStore(s => s.saveError)
  const activeDocumentSource = useEditorStore(s => s.activeDocumentSource)
  const currentDocumentHash = useEditorStore(s => s.currentDocumentHash)
  const lastCloudSyncHash = useEditorStore(s => s.lastCloudSyncHash)
  const lastFileSyncHash = useEditorStore(s => s.lastFileSyncHash)
  const measurements = useEditorStore(s => s.measurements)
  const tables = useEditorStore(s => s.tables)
  const sections = useEditorStore(s => s.sections)
  const vendors = useEditorStore(s => s.vendors)
  const assignments = useEditorStore(s => s.vendorAssignments)
  const room = useEditorStore(s => s.room)
  const doors = useEditorStore(s => s.doors)
  const backgroundImages = useEditorStore(s => s.backgroundImages)
  const settings = useEditorStore(s => s.settings)
  const inventoryOptions = useMemo(() => buildShowInventoryOptions(vendors), [vendors])
  const selectedInventoryOption = useMemo(
    () => inventoryOptions.find(option => option.key === showInventoryKey) ?? null,
    [inventoryOptions, showInventoryKey],
  )
  const categoryMapTables = useMemo(() => {
    const byTable = new Map(Object.values(assignments).map(a => [a.tableId, a.vendorId]))
    return Object.values(tables).map(t => ({ assigned: byTable.has(t.id), held: !!t.hold, categories: vendorCategories(vendors[byTable.get(t.id) ?? '']) }))
  }, [tables, assignments, vendors])
  const activeCategory = selectedCategory(showInventoryKey)
  const categoryLabel = showInventoryKey === CATEGORY_MAP_KEY ? 'Category map' : activeCategory ? CATEGORY_STYLES[activeCategory].label : null
  const [presentationPanel, setPresentationPanel] = useState<'display' | 'vendors' | null>(null)
  const [checkIn,setCheckIn]=useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [showFirstRun, setShowFirstRun] = useState(false)

  const [ready, setReady] = useState(false)
  const [theme, setTheme] = useState<EditorTheme>('light')
  const workspace = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const area = workspace.current
    const editor = area?.parentElement
    if (!area || !editor) return

    // Leave room for the pinned tools as the footer moves into view.
    const fitWorkspace = () => {
      const offset = Math.max(0, -editor.getBoundingClientRect().top)
      area.style.marginTop = `${offset}px`
    }
    fitWorkspace()
    window.addEventListener('scroll', fitWorkspace, { passive: true })
    window.addEventListener('resize', fitWorkspace)
    return () => {
      window.removeEventListener('scroll', fitWorkspace)
      window.removeEventListener('resize', fitWorkspace)
    }
  }, [ready])

  useLayoutEffect(() => {
    prepareDraftScope(storageNamespace)
    configureFloorplannerRuntime({
      cloudBasePath,
      showLabel,
      storageNamespace,
    })
    hydrateFromStorage()
    setReady(true)
    if (!loadFromLocalStorage() && initialCloudLayout) {
      loadDocumentSlice(initialCloudLayout.data, {
        source: 'cloud',
        label: initialCloudLayout.name,
        cloudLayout: {
          id: initialCloudLayout.id,
          name: initialCloudLayout.name,
          revision: initialCloudLayout.revision,
        },
      })
    }
  }, [
    cloudBasePath,
    hydrateFromStorage,
    initialCloudLayout,
    loadDocumentSlice,
    showLabel,
    storageNamespace,
  ])

  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (!hasPendingEditorChanges({
        saveStatus,
        saveError,
        activeDocumentSource,
        currentDocumentHash,
        lastCloudSyncHash,
        lastFileSyncHash,
      })) {
        return
      }

      event.preventDefault()
      event.returnValue = ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [
    activeDocumentSource,
    currentDocumentHash,
    lastCloudSyncHash,
    lastFileSyncHash,
    saveError,
    saveStatus,
  ])

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!readBypassPreference()) {
      setShowFirstRun(true)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    setTheme(readEditorThemePreference())
  }, [])

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.body.classList.remove('fp-theme-light', 'fp-theme-dark')
    document.body.classList.add(`fp-theme-${theme}`)

    return () => {
      document.body.classList.remove('fp-theme-light', 'fp-theme-dark')
    }
  }, [theme])

  const persistBypass = useCallback((skipNextTime: boolean) => {
    if (typeof window === 'undefined') return
    writeBypassPreference(skipNextTime)
  }, [])

  const handleStart = useCallback((skipNextTime: boolean) => {
    persistBypass(skipNextTime)
    setShowFirstRun(false)
  }, [persistBypass])

  const handleOpenHelp = useCallback((skipNextTime: boolean) => {
    persistBypass(skipNextTime)
    setShowFirstRun(false)
    setShowHelp(true)
  }, [persistBypass])

  const handleToggleTheme = useCallback(() => {
    setTheme(currentTheme => {
      const nextTheme: EditorTheme = currentTheme === 'dark' ? 'light' : 'dark'
      writeEditorThemePreference(nextTheme)
      return nextTheme
    })
  }, [])

  if (!ready) return null
  return (
    <div className={`fp-theme-root fp-theme-${theme} flex h-full w-full flex-col ${theme === 'dark' ? 'bg-slate-950 text-slate-100' : 'bg-slate-100 text-slate-950'}`}>
      {showMode ? (
        <div className="sticky top-0 z-30 flex shrink-0 flex-wrap items-center gap-2 bg-slate-950 p-2 text-xs font-semibold text-white">
          <button onClick={() => { setPresentationPanel(null); setShowMode(false) }} className="rounded-lg border border-slate-600 px-3 py-2 hover:bg-slate-800">Back to editor</button>
          <span className="hidden min-w-0 flex-1 truncate px-2 text-sm sm:block">{settings.eventName}</span>
          <button className="rounded-lg border border-slate-600 px-3 py-2 hover:bg-slate-800" onClick={()=>setCheckIn(true)}>Check-in</button>
          {checkIn && <ShowDesk day close={()=>setCheckIn(false)}/>}
          <button aria-pressed={isCategoryView(showInventoryKey)} onClick={() => {
            setShowInventoryKey(isCategoryView(showInventoryKey) ? null : CATEGORY_MAP_KEY)
            setPresentationPanel(null)
          }} className="rounded-lg px-3 py-2 hover:bg-slate-800 aria-pressed:bg-blue-600">Category map</button>
          <button aria-pressed={presentationPanel === 'display'} onClick={() => setPresentationPanel(presentationPanel === 'display' ? null : 'display')} className="rounded-lg px-3 py-2 hover:bg-slate-800 aria-pressed:bg-blue-600">Show tools</button>
          <button aria-pressed={presentationPanel === 'vendors'} onClick={() => setPresentationPanel(presentationPanel === 'vendors' ? null : 'vendors')} className="rounded-lg px-3 py-2 hover:bg-slate-800 aria-pressed:bg-blue-600">Vendors</button>
          <PrintShareMenu />
        </div>
      ) : (
        <Toolbar
          theme={theme}
          onToggleTheme={handleToggleTheme}
          navigation={navigation}
        />
      )}
      {showInventoryKey && isCategoryView(showInventoryKey) &&
        <CategoryMapControls tables={categoryMapTables} value={showInventoryKey} onChange={setShowInventoryKey}/>}
      <div ref={workspace} className="min-h-0 flex-1 overflow-hidden [overflow-anchor:none]">
        <div className="relative flex h-full flex-row overflow-hidden">
          {showMode && presentationPanel === 'display' && (
            <ShowModeSidebar
              onPrintShowSheet={() => printShowModeSheet(
                tables,
                sections,
                vendors,
                assignments,
                room,
                'Print Sheet',
                doors,
                backgroundImages,
                {
                  measurements,
                  showSectionColors,
                  showInventoryKey,
                },
              )}
              onSaveFloorplanImage={() => exportFloorplanImage(
                tables,
                sections,
                vendors,
                assignments,
                room,
                doors,
                {
                  showVendorNames: false,
                  showPaymentStatus: false,
                  title: 'Floor Plan',
                  measurements,
                  showSectionColors,
                  showInventoryKey,
                },
                backgroundImages,
                'floorplan.png',
              )}
              onSaveVendorListImage={() => exportVendorListImage(tables, vendors, assignments, 'Vendor List', 'vendor-list.png')}
              onExportVendorCsv={() => exportVendorAssignmentsCsv(tables, vendors, assignments, room, 'vendor-list')}
              onPrintVendorChecklist={() => printVendorManifest(tables, vendors, assignments, 'Vendor Checklist')}
              onPrintVendorTablesPdf={() => printVendorTableAssignments(tables, sections, vendors, assignments, settings)}
              onPrintCaseRentals={() => printVendorManifest(tables, vendors, assignments, 'Case Rental Checklist', { casesOnly: true })}
              showCaseHighlights={showCaseHighlights}
              onToggleCaseHighlights={setShowCaseHighlights}
              showSectionColors={showSectionColors}
              onToggleSectionColors={setShowSectionColors}
              inventoryOptions={inventoryOptions}
              selectedInventoryKey={showInventoryKey}
              selectedInventoryLabel={categoryLabel ?? selectedInventoryOption?.label ?? null}
              onSelectInventoryKey={setShowInventoryKey}
              onClose={() => setPresentationPanel(null)}
            />
          )}
          {showMode && presentationPanel === 'vendors' && <ShowModeVendorList />}
          {!showMode && <WorkspaceInspector />}
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <KonvaCanvas />
          </div>
        </div>
      </div>
      {storageNamespace !== 'e2e-floorplanner' && <WorkspacePrivacy />}
      {showHelp && <HelpCheatSheetModal startOnGuide onClose={() => setShowHelp(false)} />}
      {showFirstRun && !showMode && (
        <FirstRunModal
          onStart={handleStart}
          onOpenHelp={handleOpenHelp}
        />
      )}
    </div>
  )
}
