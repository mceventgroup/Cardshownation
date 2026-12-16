'use client'

import { useEffect, useState } from 'react'
import { useEditorStore } from '@floorplanner/store/index'
import { formatDimension } from '@floorplanner/lib/units'
import type { TableShape } from '@floorplanner/domain/types'

const presets = [
  { label: '4 ft rectangle', length: 48, width: 30, shape: 'rectangle' },
  { label: '6 ft rectangle', length: 72, width: 30, shape: 'rectangle' },
  { label: '8 ft rectangle', length: 96, width: 30, shape: 'rectangle' },
  { label: '60 in round', length: 60, width: 60, shape: 'round' },
  { label: '72 in round', length: 72, width: 72, shape: 'round' },
] as const

export const builderField = 'h-8 max-w-40 rounded-md border border-slate-300 bg-white px-2 text-sm font-medium text-slate-900'

export function SizeField({ label, min, max, value, onChange }: {
  label: string; min: number; max: number; value: number; onChange: (n: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label className="inline-flex items-center gap-1.5 font-medium">
      {label}
      <input className={builderField + ' w-[4.5rem]'} type="number" min={min} max={max} value={draft ?? value}
        onChange={event => {
          const raw = event.currentTarget.value
          setDraft(raw)
          if (raw !== '') onChange(Math.min(max, Math.max(min, Math.trunc(Number(raw)))))
        }}
        onBlur={() => setDraft(null)} />
    </label>
  )
}

export default function TableBuilderPanel() {
  const settings = useEditorStore(s => s.settings)
  const setConfig = useEditorStore(s => s.setTableBuilderConfig)
  const [previous] = useState(() => useEditorStore.getState().tableBuilderConfig)
  const rotated = previous ? previous.tableHeight > previous.tableWidth : false
  const [length, setLength] = useState(previous ? (rotated ? previous.tableHeight : previous.tableWidth) : settings.defaultTableWidth)
  const [width, setWidth] = useState(previous ? (rotated ? previous.tableWidth : previous.tableHeight) : settings.defaultTableHeight)
  const [shape, setShape] = useState<TableShape>(previous?.shape ?? settings.defaultTableShape)
  const [vertical, setVertical] = useState(rotated)
  const round = shape === 'round'
  const preset = presets.find(p => p.length === length && (round || p.width === width) && p.shape === shape)

  useEffect(() => {
    setConfig({ tableWidth: !round && vertical ? width : length, tableHeight: round || vertical ? length : width, shape })
  }, [length, width, vertical, shape, round, setConfig])

  return <>
    <select aria-label="Table preset" className={builderField} value={preset?.label ?? 'custom'} onChange={e => {
      const next = presets.find(p => p.label === e.target.value)
      if (next) {
        setLength(next.length)
        setWidth(next.width)
        setShape(next.shape)
      }
    }}>
      <option value="custom" disabled>Custom {shape}</option>
      {presets.map(p => <option key={p.label}>{p.label}</option>)}
    </select>
    <SizeField label={round ? 'Diameter (in)' : 'Length (in)'} value={length} min={12} max={240} onChange={setLength} />
    {!round && <>
      <SizeField label="Width (in)" value={width} min={6} max={120} onChange={setWidth} />
      <select aria-label="Orientation" className={builderField} value={vertical ? 'vertical' : 'horizontal'} onChange={e => setVertical(e.target.value === 'vertical')}>
        <option value="horizontal">Horizontal</option>
        <option value="vertical">Vertical</option>
      </select>
    </>}
    <span className="font-semibold text-blue-800">{formatDimension(length)}{round ? ' diameter' : ' × ' + formatDimension(width)}</span>
  </>
}
