'use client'

import { useMemo } from 'react'
import { useEditorStore, selectShowInventoryKey, selectTables, selectVendorAssignments, selectVendors } from '@floorplanner/store/index'
import { resolveVendorBuckets } from '@floorplanner/lib/vendor-resolution'
import { compressTableLabels } from '@floorplanner/lib/table-ranges'
import { buildShowInventoryOptions, parseInventoryTags, vendorHasInventory } from '@floorplanner/lib/show-inventory'
import { CATEGORY_MAP_KEY, CATEGORY_STYLES, colorCategory, selectedCategory, vendorCategories } from '@floorplanner/lib/inventory-categories'

export default function ShowModeVendorList() {
  const vendors = useEditorStore(selectVendors)
  const tables = useEditorStore(selectTables)
  const assignments = useEditorStore(selectVendorAssignments)
  const selectedInventoryKey = useEditorStore(selectShowInventoryKey)
  const inventoryColorMap = useMemo(
    () => new Map(buildShowInventoryOptions(vendors).map(option => [option.key, option.color])),
    [vendors],
  )

  const rows = useMemo(() => {
    return resolveVendorBuckets(vendors, assignments)
      .map(bucket => ({
        id: bucket.key,
        name: bucket.displayName,
        inventory: parseInventoryTags(bucket.vendor?.inventory),
        cases: bucket.vendor?.cases ?? 0,
        category: colorCategory(vendorCategories(bucket.vendor)),
        inventoryMatch: vendorHasInventory(bucket.vendor, selectedInventoryKey),
        labels: bucket.assignments
          .map(assignment => tables[assignment.tableId]?.displayId ?? tables[assignment.tableId]?.label ?? assignment.tableId)
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
      }))
      .filter(row => row.labels.length > 0)
      .filter(row => !selectedInventoryKey || row.inventoryMatch)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  }, [assignments, selectedInventoryKey, tables, vendors])

  const category = selectedCategory(selectedInventoryKey)
  const selectedInventoryColor = category ? CATEGORY_STYLES[category].color : selectedInventoryKey && selectedInventoryKey !== CATEGORY_MAP_KEY ? inventoryColorMap.get(selectedInventoryKey) ?? '#2563eb' : null

  return (
    <aside className="absolute inset-y-0 left-0 z-20 flex h-full w-[min(320px,100%)] shrink-0 flex-col border-r border-slate-200 bg-white md:static">
      <div className="border-b border-slate-200 p-3 text-sm font-semibold text-slate-700">
        {rows.length} vendor{rows.length === 1 ? '' : 's'}
        {selectedInventoryKey ? ' matching this inventory' : ''}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <div className="px-4 py-8 text-sm text-slate-500">
            No vendors have tables assigned yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {rows.map(row => (
              <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_72px] gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    {selectedInventoryKey === CATEGORY_MAP_KEY && <span className="h-2.5 w-2.5 shrink-0 rounded-full" title={CATEGORY_STYLES[row.category].label} style={{ backgroundColor: CATEGORY_STYLES[row.category].color }}/>}
                    {selectedInventoryColor && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: selectedInventoryColor }} />}
                    <div className="truncate font-medium text-slate-900">{row.name}</div>
                    {row.cases > 0 && <span className="shrink-0 text-[11px] font-semibold text-blue-700">Cases {row.cases}</span>}
                  </div>
                  {(!selectedInventoryKey || selectedInventoryKey === CATEGORY_MAP_KEY) && row.inventory.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-x-2 gap-y-1 text-[11px] text-slate-500">
                      {row.inventory.slice(0, 4).map((label, index) => (
                        <span key={label} className="inline-flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: inventoryColorMap.get(label.toLowerCase()) ?? '#94a3b8' }} />
                          <span>{label}</span>
                          {index < Math.min(row.inventory.length, 4) - 1 && <span className="text-slate-300">•</span>}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="text-right font-medium text-slate-600">{compressTableLabels(row.labels)}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
