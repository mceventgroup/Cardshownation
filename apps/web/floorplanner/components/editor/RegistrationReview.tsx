'use client'

import { useMemo, useState } from 'react'
import { useEditorStore } from '../../store'
import { vendorDisplayName } from '../../lib/vendor-resolution'
import { needs } from '../../domain/operations'
import type { Vendor, VendorAssignment } from '../../domain/types'
import type { OrderLine } from '../../domain/vendor-converter'
import { compareRegistrations, readRegistrations, planningColors, type PlanningMode, type Choices, type Decision } from '../../domain/registration-planning'

const field = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm'
const action = field + ' font-semibold hover:bg-slate-100'
const badge = 'inline-flex items-center rounded-md px-2 py-1 text-xs font-semibold'
const labels = { returning:'Same booking', changed:'Changed', move:'Move requested', new:'New', review:'Check match' }
const describe = (v:Vendor) => [needs(v,false) && needs(v,false)+' standard',needs(v,true) && needs(v,true)+' premium'].filter(Boolean).join(' + ')
function toggle<T>(set:Set<T>,id:T) {
  const next = new Set(set)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

export default function RegistrationReview({lines,mode,name,date,close,back}:{
  lines:OrderLine[], mode:PlanningMode, name:string, date:string, close:()=>void, back:()=>void
}) {
  const [floor] = useState(()=>useEditorStore.getState())
  const [choices,setChoices] = useState<Choices>({})
  const [excluded,setExcluded] = useState(new Set<number>())
  const [removals,setRemovals] = useState(new Set<string>())
  const [query,setQuery] = useState('')
  const [filter,setFilter] = useState('all')
  const [error,setError] = useState('')
  const [confirmed,setConfirmed] = useState(false)
  const [page,setPage] = useState(0)
  const [editing,setEditing] = useState<number>()
  const sync = mode === 'sync'
  const {groups,issues} = useMemo(()=>readRegistrations(lines.filter(l=>!excluded.has(l.record))),[lines,excluded])
  const plan = useMemo(()=>compareRegistrations(floor,groups,mode,choices,removals),[floor,groups,mode,choices,removals])
  const remove = plan.missing.filter(m=>m.remove)
  const blocked = lines.filter(l=>l.blocked || l.excluded)
  const original = useMemo(()=>Object.values(floor.vendors).sort((a,b)=>a.name.localeCompare(b.name)),[floor])
  const table = (a:VendorAssignment)=>floor.tables[a.tableId]?.label || '?'
  const matches = (v:Vendor)=>[v.name,v.email,v.firstName,v.lastName].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const visible = plan.rows.filter(r=>matches(r.result) && (filter==='all' || filter===r.kind || (filter==='issues' && r.problems.length)))
  const last = Math.max(0,Math.ceil(visible.length/30)-1)
  const current = Math.min(page,last)
  const count = Object.keys(plan.next.vendorAssignments).length
  function change(record:number,patch:Decision) {
    setConfirmed(false)
    setChoices({...choices,[record]:{...choices[record],...patch}})
  }
  function apply() {
    const state = useEditorStore.getState()
    if (state.documentGeneration!==floor.documentGeneration || state.tables!==floor.tables ||
      state.vendorAssignments!==floor.vendorAssignments || state.vendors!==floor.vendors || state.settings!==floor.settings)
      return setError('The plan changed. Go back and review the current assignments.')
    if (!confirmed || issues.length || plan.errors.length) return
    try {
      if (sync) {
        const before = {vendors:floor.vendors,vendorAssignments:floor.vendorAssignments}
        if (!state.dispatch({type:'SYNC_REGISTRATIONS',before,after:plan.next,timestamp:Date.now()}))
          return setError('Could not update the roster. Review the bookings again.')
      } else state.createNextShow(name,date,plan.next)
      useEditorStore.getState().setWorkspaceTab('vendors')
      useEditorStore.setState({planningMap:true,showInventoryKey:null})
      close()
    } catch { setError('Could not save this plan. Check device storage and back up the original before retrying.') }
  }
  const problemCount = plan.rows.filter(r=>r.problems.length).length
  const cards: [string,string,number][] = [
    ['all','Registrations',plan.rows.length],
    ...Object.entries(labels).filter(([k])=>k!=='review').map(([k,l]):[string,string,number]=>[k,l,plan.rows.filter(r=>r.kind===k).length]),
    ['issues','Needs review',problemCount],
  ]
  return <div className="space-y-4">
    <header className="space-y-1">
      <h3 className="break-words text-lg font-bold">{sync ? floor.settings.eventName : name} · {sync ? floor.settings.eventDate : date}</h3>
      <p>{plan.total} tables requested · {count} assigned · {Object.values(floor.tables).filter(t=>!t.hold).length-count} available</p>
      <p className="text-xs text-slate-600">{sync ? 'Use a complete export. This replaces matched quantities and keeps desk payments, check-ins and manual placements. Undo reverses the sync.' :
        'A separate device copy will open. Fully placed, unchanged bookings are locked. New vendors start unassigned. Save to your account for cloud access.'}</p>
    </header>
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {cards.map(([k,title,n])=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);setPage(0);setQuery('')}}
        className="rounded-xl border border-slate-200 p-2 text-left text-xs aria-pressed:border-blue-600 aria-pressed:bg-blue-50">
        {title}<strong className="block text-xl tabular-nums">{n}</strong></button>)}
    </div>
    {!!blocked.length && <details open className="rounded-xl bg-amber-50 p-3 text-amber-950">
      <summary className="cursor-pointer font-semibold">{blocked.length} excluded order rows · check refunds and cancellations</summary>
      {blocked.map(l=><p key={l.record}>Row {l.record} · {l.data.companyName || l.data.vendorName} · {l.status} · {l.blocked}</p>)}
      <p>Check the list below before releasing any tables. A refund may be partial.</p>
    </details>}
    {!!plan.missing.length && <details open className="rounded-xl border border-rose-200 bg-rose-50 p-3">
      <summary className="cursor-pointer font-semibold text-rose-900">{plan.missing.length} without a match · {remove.length} to remove</summary>
      <p className="my-1 text-xs">{sync ? 'Keep missing vendors by default. Unlock protected bookings in Show desk before removing.' :
        'These spots will open in the copy only. Check for alternate names or missing orders before confirming.'}</p>
      <div className="grid max-h-44 gap-1 overflow-auto sm:grid-cols-2">
        {plan.missing.map(({v,assigned,remove})=><label key={v.id} className="flex items-center gap-2 break-words rounded-lg bg-white/80 px-2 py-1.5 text-xs">
          {sync && <input type="checkbox" aria-label={'Remove '+v.name} checked={remove} disabled={v.locked} onChange={()=>{setRemovals(toggle(removals,v.id));setConfirmed(false)}}/>}
          {sync && (v.locked ? 'Locked · ' : remove ? 'Release · ' : 'Keep · ')}{vendorDisplayName(v)} · {assigned.map(table).join(', ') || 'No tables'}
        </label>)}
      </div>
    </details>}
    <details open={!!issues.length || !!excluded.size} className="rounded-lg border p-3 text-xs">
      <summary className="cursor-pointer font-semibold">Source rows · {issues.length} invalid · {excluded.size} manually excluded</summary>
      <div className="max-h-52 overflow-auto">
        {lines.filter(l=>!l.blocked).map(l=><label className="flex items-center gap-2 py-1" key={l.record}>
          <input type="checkbox" checked={!excluded.has(l.record)} onChange={()=>{
            setExcluded(toggle(excluded,l.record));setChoices({});setRemovals(new Set());setConfirmed(false)
          }}/>
          Row {l.record} · {l.data.companyName || l.data.vendorName} · {l.data.quantity} {l.data.vendorCategory} · {l.status}
          <strong className="text-red-700">{issues.find(i=>i.record===l.record)?.message}</strong>
        </label>)}
      </div>
      Changing included rows resets your review choices.
    </details>
    <input type="search" className={field+' w-full'} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}} placeholder="Find a registration by company, contact or email" aria-label="Find a registration"/>
    <div className="divide-y rounded-xl border">
      {!visible.length && <p className="p-4">No registrations in this view.</p>}
      {visible.slice(current*30,current*30+30).map(row=>{
        const {old,result:v,records,assigned,over,match,problems,kind} = row
        const key = records[0]
        const choice = choices[key] ?? {}
        return <article className="space-y-2 p-3" key={key}>
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-44 flex-1 break-words">
              <strong>{v.name}</strong>
              <p className="text-xs text-slate-600">{[v.firstName,v.lastName,v.email].filter(Boolean).join(' ')}</p>
              <p className="text-xs text-slate-600">Rows {records.join(', ')} · {v.paymentStatus}</p>
            </div>
            <div className="min-w-44 flex-1">
              <span className={badge} style={{backgroundColor:planningColors[kind as keyof typeof planningColors] || '#fde68a'}}>{labels[kind as keyof typeof labels]}</span>
              <p className="mt-1">{old && describe(old)+' → '}{describe(v)}</p>
              <p className="text-xs text-slate-600">{row.kept.length ? 'Keep '+row.kept.map(table).join(', ') : 'No tables kept'}{v.locked && ' · Locked'}</p>
            </div>
            <div className="space-y-1 text-xs">
              <button className="block font-semibold text-blue-800 underline" onClick={()=>setEditing(editing===key?undefined:key)}>{old ? 'Matched '+old.name : 'Choose match'}</button>
              <label className="flex items-center gap-1"><input type="checkbox" checked={!!v.moveRequested}
                onChange={e=>change(key,{move:e.target.checked})}/>Move requested</label>
            </div>
          </div>
          {(!match || editing===key) && <select className={field+' w-full'} aria-label={'Match '+v.name} value={match}
            onChange={e=>change(key,{match:e.target.value,release:[],move:undefined,reason:undefined})}>
            <option value="">Choose a vendor</option><option value="+">New vendor</option>
            {[...row.candidates,...original.filter(o=>!row.candidates.includes(o))].map(o=><option key={o.id} value={o.id}>{o.name} · {o.email || 'No email'} · {describe(o)}</option>)}
          </select>}
          {records.length>1 && <label className="block"><input type="checkbox" checked={!!choice.combine} onChange={e=>change(key,{combine:e.target.checked})}/> Combine rows {records.join(', ')} as one booking. Exclude duplicate exports above.</label>}
          {v.moveRequested && <input className={field+' w-full'} aria-label={'Move reason for '+v.name} placeholder="Preferred location or reason (staff only)" maxLength={300}
            value={choice.reason ?? v.moveReason ?? ''} onChange={e=>change(key,{reason:e.target.value})}/>}
          {!!over.length && <div className="flex flex-wrap gap-3 rounded-lg bg-amber-50 p-2">Release
            {assigned.filter(a=>over.includes(!!floor.tables[a.tableId]?.premium)).map(a=><label key={a.id}>
              <input type="checkbox" checked={!!choice.release?.includes(a.id)}
                onChange={()=>change(key,{release:[...toggle(new Set(choice.release),a.id)]})}/> {table(a)} {floor.tables[a.tableId]?.premium && '(premium)'}</label>)}
          </div>}
          {(!!row.additions.length || choice.expand===false) && <label className="block"><input type="checkbox" checked={choice.expand!==false} onChange={e=>change(key,{expand:e.target.checked})}/> Add adjacent tables {row.additions.join(', ')}</label>}
          {v.tablesNeeded>row.kept.length+row.additions.length && <p className="text-xs font-medium text-blue-800">{v.tablesNeeded-row.kept.length-row.additions.length} to place manually</p>}
          {problems.map(p=><p key={p} className="text-xs font-semibold text-amber-900">{p}</p>)}
        </article>
      })}
    </div>
    {last>0 && <div className="flex items-center justify-between"><button className={action} disabled={!current} onClick={()=>setPage(current-1)}>Previous</button>{current+1} / {last+1}<button className={action} disabled={current===last} onClick={()=>setPage(current+1)}>Next</button></div>}
    <footer className="sticky -bottom-5 space-y-2 border-t bg-white py-3">
      {(error || issues.length>0 || plan.errors.length>0) && <p className="text-sm font-medium text-red-700" role="alert">{error || issues[0]?.message || plan.errors[0]}</p>}
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        I checked matches, quantities, exclusions and {remove.length} removals for {sync ? floor.settings.eventName : name}.</label>
      <div className="flex flex-wrap justify-between gap-2"><button className={action} onClick={back}>Back</button>
        <button className={action} onClick={()=>floor.saveLayoutToFile()}>Back up show</button>
        <button className="rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50" disabled={!confirmed || !!issues.length || !!plan.errors.length} onClick={apply}>{sync?'Apply sync':'Create show copy'}</button>
      </div>
    </footer>
  </div>
}
