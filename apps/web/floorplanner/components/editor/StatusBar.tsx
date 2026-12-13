'use client'

import { sharedDevice } from '../../lib/desk-storage'
import { useEditorStore } from '@floorplanner/store/index'
import { hasPendingEditorChanges } from '@floorplanner/lib/editor-save-state'

function formatRelativeTime(value: string | null): string | null {
  if (!value) return null
  const timestamp = new Date(value).getTime()
  if (Number.isNaN(timestamp)) return null

  const deltaSeconds = Math.max(0, Math.round((Date.now() - timestamp) / 1000))
  if (deltaSeconds < 10) return 'just now'
  if (deltaSeconds < 60) return `${deltaSeconds}s ago`

  const deltaMinutes = Math.round(deltaSeconds / 60)
  if (deltaMinutes < 60) return `${deltaMinutes}m ago`

  const deltaHours = Math.round(deltaMinutes / 60)
  if (deltaHours < 24) return `${deltaHours}h ago`

  const deltaDays = Math.round(deltaHours / 24)
  return `${deltaDays}d ago`
}

export default function StatusBar({ children }: { children: React.ReactNode }) {
  const totalCount = useEditorStore(s => Object.keys(s.tables).length)
  const assignedCount = useEditorStore(s => Object.keys(s.vendorAssignments).length)
  const selectedCount = useEditorStore(s => [...s.selectedIds].filter(id => s.tables[id]).length)
  const premiumCount = useEditorStore(s => Object.values(s.tables).filter(t => t.premium).length)
  const saveStatus = useEditorStore(s => s.saveStatus)
  const saveError = useEditorStore(s => s.saveError)
  const activeDocumentSource = useEditorStore(s => s.activeDocumentSource)
  const activeDocumentLabel = useEditorStore(s => s.activeDocumentLabel)
  const currentDocumentHash = useEditorStore(s => s.currentDocumentHash)
  const lastCloudSyncHash = useEditorStore(s => s.lastCloudSyncHash)
  const lastFileSyncHash = useEditorStore(s => s.lastFileSyncHash)
  const lastLocalSaveAt = useEditorStore(s => s.lastLocalSaveAt)
  const lastCloudSaveAt = useEditorStore(s => s.lastCloudSaveAt)
  const lastFileSaveAt = useEditorStore(s => s.lastFileSaveAt)

  const held = useEditorStore(s => Object.values(s.tables).filter(t => t.hold).length)
  const unassignedCount = totalCount - assignedCount - held
  const percentFilled = totalCount > held ? Math.round((assignedCount / (totalCount - held)) * 100) : 0
  const sourceLabel = activeDocumentSource === 'cloud'
    ? 'Account'
    : activeDocumentSource === 'file'
      ? 'File'
      : sharedDevice() ? 'Temporary tab' : 'This device'
  const sourceSaveTime = activeDocumentSource === 'cloud'
    ? formatRelativeTime(lastCloudSaveAt)
    : activeDocumentSource === 'file'
      ? formatRelativeTime(lastFileSaveAt)
      : formatRelativeTime(lastLocalSaveAt)
  const hasPendingChanges = hasPendingEditorChanges({
    saveStatus,
    saveError,
    activeDocumentSource,
    currentDocumentHash,
    lastCloudSyncHash,
    lastFileSyncHash,
  })

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-t border-slate-200 bg-white px-2 py-1 text-xs font-medium tabular-nums text-slate-700 sm:px-3">
      <div className="flex min-h-7 items-center gap-2 sm:gap-3">
        {sharedDevice() && <strong className="text-amber-800">Temporary tab</strong>}<strong>{totalCount} total</strong>
        <span className="text-emerald-700">{assignedCount} assigned</span>
        <span>{unassignedCount} open</span>
        {held > 0 && <span className="text-indigo-700">{held} held</span>}
        <span className="hidden text-amber-800 sm:inline">{premiumCount} premium</span>
        {selectedCount > 0 && <span className="text-blue-700">{selectedCount} selected</span>}
        {totalCount > 0 && <span className="hidden text-slate-500 lg:inline">{percentFilled}% filled</span>}
      </div>
      {saveStatus === 'error' ? (
        <span role="alert" className="text-red-700">{saveError === 'quota-exceeded' ? 'Storage full' : 'Save error'}</span>
      ) : hasPendingChanges ? (
        <span className="text-amber-800">Changes need saving</span>
      ) : (
        <span className="hidden min-w-0 max-w-[23%] truncate text-slate-500 lg:block" title={activeDocumentLabel ?? undefined}>
          {sourceLabel}{activeDocumentLabel && ' · ' + activeDocumentLabel}{sourceSaveTime && ' · ' + sourceSaveTime}
        </span>
      )}
      {children}
    </div>
  )
}
