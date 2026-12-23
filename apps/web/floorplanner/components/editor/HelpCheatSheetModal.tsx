'use client'

import { useLayoutEffect, useRef, useState } from 'react'
import { Keyboard, X } from 'lucide-react'

interface Props {
  onClose: () => void
  startOnGuide?: boolean
}

const SHORTCUTS = [
  {
    title: 'Tables and tools',
    items: [
      ['Select', 'S'],
      ['Add table', 'T'],
      ['Add row', 'R'],
      ['Measure', 'M'],
      ['Toggle premium for selection', 'P'],
      ['Cancel tool and close panel', 'Esc'],
    ],
  },
  {
    title: 'Room and navigation',
    items: [
      ['Lock or unlock room dragging', 'L'],
      ['Draw rectangle', 'B'],
      ['Draw circle or oval', 'C'],
      ['Draw freehand', 'F'],
      ['Split room', 'X'],
      ['Open Vendors', 'V'],
      ['Open Review', 'W'],
    ],
  },
  {
    title: 'Selection and editing',
    items: [
      ['Select all tables', 'Ctrl + A'],
      ['Toggle one table', 'Ctrl + Click'],
      ['Select a range', 'Shift + Click'],
      ['Copy tables', 'Ctrl + C'],
      ['Paste tables', 'Ctrl + V'],
      ['Delete selection', 'Delete', 'Backspace'],
      ['Undo', 'Ctrl + Z'],
      ['Redo', 'Ctrl + Y', 'Ctrl + Shift + Z'],
    ],
  },
  {
    title: 'View and project',
    items: [
      ['Toggle hand tool', 'H'],
      ['Pan temporarily', 'Space + Drag'],
      ['Zoom in', '+'],
      ['Zoom out', '−'],
      ['Fit room', '0'],
      ['Save show', 'Ctrl + S'],
      ['Keyboard shortcuts', '?'],
    ],
  },
]

const SECTIONS = [
  {
    title: 'Quick Start',
    items: [
      'Select `Add table` (T) or `Add row` (R), then click the floor. Use Repeat to keep placing. Press Esc when finished.',
      'Use `Ctrl+A` to select every table in the layout.',
      'Select tables and use `Edit` in the Tables toolbar to change dimensions.',
      'In `Print & share`, choose a document to preview it or its file format to download it directly.',
      'Use `Vendor CSV` for the private roster and `Public directory CSV` for names and table numbers. Use `Review` (W) to check the layout.',
    ],
  },
  {
    title: 'Vendor Import',
    items: [
      'Recommended column order: `Vendor Name, Company Name, Category, Table Number, Contact Name, Email, Phone, Payment Status, Notes`.',
      '`Category` means vendor type, such as `Sports Cards`, `TCG`, `Memorabilia`, `Comics`, or `Food`.',
      '`Table Number` must match table labels on the floor exactly.',
      'After importing, assign vendors by dragging from the vendor list onto tables or by selecting tables first and using bulk assign.',
    ],
  },
  {
    title: 'Selection and resizing',
    items: [
      'Click a table to select it.',
      'Use `Shift+Click` to extend selection in a row or column lane.',
      'Use drag-select on empty canvas to select groups of tables.',
      'Bulk width/length changes preserve each table’s current orientation.',
    ],
  },
  {
    title: 'Room, doors and spacing',
    items: [
      'Use `Lock room` (L) to keep rooms in place while you arrange tables.',
      'Use `Add Room` to create separate rooms and halls, and `Add Attached Area` when you want to extend an existing room footprint.',
      'Use `Circle Room` or press `C` when the venue has round or oval rooms.',
      'You can also draw room rectangles repeatedly on the canvas to create multiple disconnected spaces.',
      'After the room layout is in place, use `Doors` to place openings on actual wall edges.',
      'Wall setback is in `Venue → Settings → Spacing`.',
      'Turn on `Show Wall Setback` to see the setback band on the gray background outside the room.',
      'Grid size is also in `Venue → Settings → Spacing` and affects snapping.',
    ],
  },
  {
    title: 'Navigation',
    items: [
      'Choose `Hand` to drag the view, or hold `Space + Drag`. Choose `Select` to move tables.',
      'Use `+` and `-` to zoom. `Fit room` (0) brings the room back into view.',
      'Use the mini-map in the top right to understand where you are in large layouts.',
      'Use `Measure` (M) to click two points and read the distance.',
    ],
  },
]

function ShortcutList() {
  return (
    <div className="grid gap-x-8 gap-y-5 p-4 sm:grid-cols-2 sm:p-6">
      {SHORTCUTS.map(section => (
        <section key={section.title}>
          <h3 className="mb-1 text-sm font-semibold text-blue-700">{section.title}</h3>
          <dl className="divide-y divide-slate-200 text-sm text-slate-700">
            {section.items.map(([action, ...keys]) => (
              <div key={action} className="flex min-h-8 items-center justify-between gap-2 py-1">
                <dt>{action}</dt>
                <dd className="flex flex-wrap justify-end gap-1">
                  {keys.map(key => (
                    <kbd key={key} className="whitespace-nowrap rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-900 shadow-sm">
                      {key}
                    </kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p className="text-xs text-slate-600 sm:col-span-2">On Mac, use Command in place of Ctrl.</p>
    </div>
  )
}

export default function HelpCheatSheetModal({ onClose, startOnGuide = false }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [guide, setGuide] = useState(startOnGuide)

  useLayoutEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])

  return (
    <dialog ref={dialog} aria-labelledby="planner-help-title" onCancel={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}
      className="m-auto w-[94vw] max-w-3xl overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40">
      <div className="flex max-h-[90dvh] flex-col">
        <div className="flex shrink-0 items-center gap-2 bg-slate-950 px-3 py-3 text-white sm:px-6">
          <Keyboard size={20} aria-hidden className="hidden text-cyan-300 sm:block" />
          <h2 id="planner-help-title" className="mr-auto text-base font-semibold sm:text-lg">
            {guide ? 'Planner guide' : 'Keyboard shortcuts'}
          </h2>
          <button type="button" onClick={() => setGuide(!guide)}
            className="rounded-lg border border-slate-600 px-2 py-2 text-xs font-semibold hover:bg-slate-800">
            {guide ? 'Shortcuts' : 'Planner guide'}
          </button>
          <button type="button" onClick={onClose} aria-label="Close" title="Close (Esc)"
            className="rounded-lg p-2 hover:bg-slate-800">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div key={guide ? 'guide' : 'shortcuts'} className="overflow-y-auto overscroll-contain">
          {guide ? (
            <div className="grid gap-5 p-5 sm:grid-cols-2">
              {SECTIONS.map(section => (
                <section key={section.title}>
                  <h3 className="mb-2 text-sm font-semibold text-blue-700">{section.title}</h3>
                  <ul className="list-disc space-y-2 pl-4 text-sm text-slate-700">
                    {section.items.map(item => <li key={item}>{item.replaceAll('`', '')}</li>)}
                  </ul>
                </section>
              ))}
            </div>
          ) : <ShortcutList />}
        </div>
      </div>
    </dialog>
  )
}
