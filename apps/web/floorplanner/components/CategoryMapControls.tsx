'use client'

import { CATEGORY_MAP_KEY, categoryChoices, categoryLegend, type CategoryMapTable } from '../lib/inventory-categories'

export default function CategoryMapControls({ tables, value, onChange }: {
  tables: readonly CategoryMapTable[]; value: string; onChange: (key: string) => void
}) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-3 py-2 text-slate-800">
    <label className="flex items-center gap-2 text-sm font-semibold">
      Category
      <select aria-label="Map category" value={value} onChange={e => onChange(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
        <option value={CATEGORY_MAP_KEY}>All categories</option>
        {categoryChoices(tables).map(item => <option key={item.key} value={item.key}>{item.label} ({item.count} tables)</option>)}
      </select>
    </label>
    <div aria-label="Category map legend" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium">
      {categoryLegend(tables, value).map(item => <span key={item.label} className="inline-flex items-center gap-1.5">
        <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-sm border border-slate-400" style={{ backgroundColor: item.color }}/>
        {item.label} ({item.count})
      </span>)}
    </div>
  </div>
}
