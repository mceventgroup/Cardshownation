'use client'

import { useState } from 'react'

interface Props {
  onStart: (skipNextTime: boolean) => void
  onOpenHelp: (skipNextTime: boolean) => void
}

const STEPS = [
  { title: 'Set up the venue', detail: 'Use Venue to set room dimensions, doors, and table defaults.' },
  { title: 'Build the layout', detail: 'Choose Add table or Add row, then click the floor. Turn on Repeat to place more.' },
  { title: 'Edit and number', detail: 'Select tables, then choose Edit or Numbering under Tables.' },
  { title: 'Assign vendors', detail: 'Use Vendors to import your list, assign tables, and reserve cases.' },
  { title: 'Check the layout', detail: 'Open Review to check spacing and find open tables.' },
  { title: 'Save and print', detail: 'Save your show and use Print & share for maps, lists, and signs.' },
]

export default function FirstRunModal({ onStart, onOpenHelp }: Props) {
  const [skipNextTime, setSkipNextTime] = useState(false)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 px-4">
      <div role="dialog" aria-modal="true" aria-label="Start Here" className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="border-b border-slate-200 px-6 py-5">
          <h2 className="text-2xl font-semibold text-slate-900">Start Here</h2>
          <p className="mt-2 text-sm text-slate-500">
            This tool works best when you set up the room, spacing, and table labels in the right order.
          </p>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
            <div className="text-sm font-semibold uppercase tracking-wide text-slate-700">Recommended First-Time Flow</div>
            <div className="mt-3 grid gap-2 text-sm text-slate-700 sm:grid-cols-2">
              {STEPS.map((step, index) => (
                <div key={step.title} className="flex gap-3 rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">{index + 1}</span>
                  <span>
                    <span className="block font-semibold text-slate-800">{step.title}</span>
                    <span className="mt-0.5 block text-xs leading-5 text-slate-500">{step.detail}</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-3 rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={skipNextTime}
              onChange={e => setSkipNextTime(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span>Don&apos;t show this again on startup.</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 px-6 py-4">
          <button
            onClick={() => onOpenHelp(skipNextTime)}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Open Cheat Sheet
          </button>
          <button
            onClick={() => onStart(skipNextTime)}
            className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Start Editing
          </button>
        </div>
      </div>
    </div>
  )
}
