'use client'

import { useEffect, useState } from 'react'
import { useEditorStore } from '@floorplanner/store/index'
import { DEFAULT_ROW_SPACING, DEFAULT_ROW_TABLE_COUNT } from '@floorplanner/lib/defaults'
import { formatDimension } from '@floorplanner/lib/units'
import type { SectionId } from '@floorplanner/domain/types'
import { builderField, SizeField } from './TableBuilderPanel'

export default function RowBuilderPanel() {
  const sections = useEditorStore(s => s.sections)
  const settings = useEditorStore(s => s.settings)
  const setConfig = useEditorStore(s => s.setRowBuilderConfig)
  const [previous] = useState(() => useEditorStore.getState().rowBuilderConfig)
  const [tableCount, setCount] = useState(previous?.tableCount ?? DEFAULT_ROW_TABLE_COUNT)
  const [tableWidth, setWidth] = useState(previous?.tableWidth ?? settings.defaultTableWidth)
  const [tableHeight, setHeight] = useState(previous?.tableHeight ?? settings.defaultTableHeight)
  const [spacing, setSpacing] = useState(previous?.spacing ?? DEFAULT_ROW_SPACING)
  const [orientation, setOrientation] = useState<'horizontal' | 'vertical' | 'curved'>(previous?.orientation ?? 'horizontal')
  const [curveRadius, setRadius] = useState(previous?.curveRadius ?? 144)
  const [curveDirection, setDirection] = useState<'clockwise' | 'counterclockwise'>(previous?.curveDirection ?? 'counterclockwise')
  const [sectionId, setSectionId] = useState<SectionId | null>(previous?.sectionId && sections[previous.sectionId] ? previous.sectionId : null)
  const sectionList = Object.values(sections)
  const length = tableCount * tableWidth + (tableCount - 1) * spacing

  useEffect(() => {
    setConfig({ tableCount, tableWidth, tableHeight, spacing, orientation, curveRadius, curveDirection, sectionId })
  }, [tableCount, tableWidth, tableHeight, spacing, orientation, curveRadius, curveDirection, sectionId, setConfig])

  return <>
    <SizeField label="Tables" value={tableCount} min={1} max={100} onChange={setCount} />
    <SizeField label="Length (in)" value={tableWidth} min={10} max={500} onChange={setWidth} />
    <SizeField label="Width (in)" value={tableHeight} min={10} max={500} onChange={setHeight} />
    <SizeField label="Gap (in)" value={spacing} min={0} max={200} onChange={setSpacing} />
    <select aria-label="Orientation" className={builderField} value={orientation} onChange={e => setOrientation(e.target.value as typeof orientation)}>
      <option value="horizontal">Horizontal</option>
      <option value="vertical">Vertical</option>
      <option value="curved">Curved</option>
    </select>
    {orientation === 'curved' && <>
      <SizeField label="Radius (in)" value={curveRadius} min={24} max={1200} onChange={setRadius} />
      <select aria-label="Curve direction" className={builderField} value={curveDirection} onChange={e => setDirection(e.target.value as typeof curveDirection)}>
        <option value="counterclockwise">Counterclockwise</option>
        <option value="clockwise">Clockwise</option>
      </select>
    </>}
    {sectionList.length > 0 && (
      <select aria-label="Section" className={builderField} value={sectionId ?? ''} onChange={e => setSectionId((e.target.value || null) as SectionId | null)}>
        <option value="">No section</option>
        {sectionList.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    )}
    <span className="font-semibold text-blue-800">{formatDimension(length)} total</span>
  </>
}
