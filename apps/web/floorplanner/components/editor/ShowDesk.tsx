'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditorStore } from '../../store'
import { reviewShow, withTiers, needs, due } from '../../domain/operations'
import type { Vendor } from '../../domain/types'
import { vendorDisplayName } from '../../lib/vendor-resolution'
import { sharedDevice } from '../../lib/desk-storage'
import DeskFiles from './DeskFiles'
import ShareShow from './ShareShow'

const button = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-800 hover:border-blue-600 disabled:opacity-50'
const input = 'mt-1 min-w-0 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900'
const money = (n:number) => '$'+(n/100).toFixed(2)
const tabs = ['Assignments','Check-in','Files & offline','Share & team'] as const
type Row = ReturnType<typeof reviewShow>['rows'][number]
function Booking({row,day}:{row:Row;day:boolean}) {
  const {v,seats,shortP,shortS}=row
  const change = useEditorStore(s=>s.changeBooking)
  const [error,setError]=useState('')
  const [expanded,setExpanded]=useState(false)
  function apply(after:Vendor) {
    const ok=change(v,after)
    setError(ok?'':'Check locks and assigned tables. Release any extra assignments before reducing a booking.')
    return ok
  }
  function save(form:HTMLFormElement) {
    const data=new FormData(form)
    const n=(name:string)=>Number(data.get(name))
    const total=data.get('total')===''?undefined:Math.round(n('total')*100)
    const deposit=Math.round(n('deposit')*100),cash=Math.round(n('cash')*100)
    if ((deposit+cash)>(total??0)) return setError('Enter a total at least as large as the payments received.')
    if(n('returned')>n('pickup') || n('pickup')>n('cases')) return setError('Check the rented, picked up and returned counts.')
    const next={...v,cases:n('cases'),casesOut:n('pickup'),casesReturned:n('returned'),totalCents:total,depositCents:deposit,cashCents:cash}
    next.paymentStatus=total===undefined ? v.paymentStatus : total===0 ? 'comped' : deposit+cash===total ? 'paid' : deposit+cash?'partial':'unpaid'
    const s=n('standard'),p=n('premium')
    if(s+p>5000) return setError('Use at most 5,000 tables per vendor.')
    if(apply(s===needs(v,false)&&p===needs(v,true)?next:withTiers(next,s,p))) setExpanded(false)
  }
  const amount=due(v)
  const name=vendorDisplayName(v)
  return <article className="rounded-xl border border-slate-200 bg-white p-3">
    <div className="flex flex-wrap items-center gap-2">
      <div className="min-w-0 basis-full break-words">
        <strong>{name}</strong>{v.locked && <span className="ml-2 text-xs font-bold text-indigo-700">Locked</span>}
        <p className="text-sm text-slate-600">{seats.length ? 'Tables '+seats.map(t=>t.label).join(', ') : 'No assigned tables'}</p>
        <p className="text-xs text-slate-500">{v.registeredAt==null?'Roster order':new Date(v.registeredAt).toISOString().slice(0,16).replace('T',' ')} · {row.standard}/{needs(v,false)} standard · {row.premium}/{needs(v,true)} premium</p>
        {row.issue && <p className="mt-1 text-xs font-semibold text-amber-800">{[shortS,shortP].map((n,i)=>n?Math.abs(n)+' '+(i?'premium':'standard')+(n>0?' needed':' extra'):'').filter(Boolean).join(' · ')}</p>}
      </div>
      <div className="min-w-36 text-sm">
        <p className={amount?'font-semibold text-amber-800':'text-slate-700'}>{amount==null?v.paymentStatus:money(amount)+' due'}</p>
        <p className="text-xs">{v.cases} rented · {v.casesOut??0} picked up · {v.casesReturned??0} back</p>
        {v.checkedInAt && <p className="text-xs text-teal-800">Arrived {new Date(v.checkedInAt).toLocaleTimeString()}</p>}
      </div>
      {day ? <select aria-label={'Attendance for '+name} className={button} value={v.attendance??'waiting'} onChange={e=>apply({...v,attendance:e.target.value as Vendor['attendance'],checkedInAt:e.target.value==='arrived'?Date.now():undefined})}>
        <option value="waiting">Waiting</option><option value="arrived">Arrived</option><option value="no-show">No-show</option>
      </select> : <button className={button} onClick={()=>apply({...v,locked:!v.locked})}>{v.locked?'Unlock':'Lock'} assignments</button>}
      <button className={button} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Close':'Edit booking'}</button>
    </div>
    {expanded && <form className="mt-3 grid grid-cols-2 gap-2 border-t pt-3 text-xs" onSubmit={e=>{e.preventDefault();save(e.currentTarget)}}>
      {([['standard','Standard',needs(v,false)],['premium','Premium',needs(v,true)],['total','Total ($)',v.totalCents==null?'':v.totalCents/100],['deposit','Deposit / prepaid ($)',(v.depositCents??0)/100],['cash','Cash received ($)',(v.cashCents??0)/100],['cases','Cases rented',v.cases],['pickup','Picked up',v.casesOut??0],['returned','Returned',v.casesReturned??0]] as const).map(([id,label,value])=>
        <label key={id}>{label}<input className={input} type="number" defaultValue={value} required={id!=='total'} name={id}
        readOnly={v.locked && (id==='standard'||id==='premium')} min="0" step={label.includes('$')?0.01:1} max={label.includes('$')?1000000:5000}/></label>)}
      <button className={button+' col-span-2'}>Save booking</button>
      <p className="col-span-2 self-center text-slate-500">Record amounts received only. No charge is made.</p>
    </form>}
    {error && <p role="alert" className="mt-1 text-sm text-red-800">{error}</p>}
  </article>
}

export default function ShowDesk({close,day=false}:{close:()=>void;day?:boolean}) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [tab,setTab]=useState<typeof tabs[number]>(day?'Check-in':'Assignments')
  const [q,search]=useState(''), [filter,setFilter]=useState('All')
  const tables=useEditorStore(s=>s.tables),vendors=useEditorStore(s=>s.vendors),assignments=useEditorStore(s=>s.vendorAssignments)
  const report=useMemo(()=>reviewShow(tables,vendors,assignments),[tables,vendors,assignments])
  const {rows,capacity,held,conflicts}=report
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    el.showModal()
    return () => el.close()
  }, [])
  const tests:Record<string,(r:Row)=>boolean>={
    All:()=>true, 'Needs review':r=>r.issue, Unassigned:r=>!r.seats.length&&!!r.v.tablesNeeded,
    Partial:r=>!!r.seats.length&&r.seats.length<r.v.tablesNeeded,Extra:r=>r.shortS<0||r.shortP<0,
    'Tier mismatch':r=>(r.shortS<0&&r.shortP>0)||(r.shortP<0&&r.shortS>0),
    Locked:r=>!!r.v.locked, Waiting:r=>!r.v.attendance||r.v.attendance==='waiting',
    Arrived:r=>r.v.attendance==='arrived','No-show':r=>r.v.attendance==='no-show',
    'Payment due':r=>due(r.v)!>0||['partial','unpaid'].includes(r.v.paymentStatus),
    'Cases out':r=>(r.v.casesOut??0)>(r.v.casesReturned??0),
  }
  const [page,setPage]=useState(0)
  const filtered=rows.filter(r=>tests[filter](r) && (vendorDisplayName(r.v)+' '+r.seats.map(t=>t.label).join(' ')).toLowerCase().includes(q.trim().toLowerCase()))
  const lastPage=Math.max(0,Math.ceil(filtered.length/50)-1)
  const currentPage=Math.min(page,lastPage)
  const content = (
    <div className="flex h-full flex-col bg-slate-50 text-slate-900">
      <header className="shrink-0 border-b bg-white p-3">
        <div className="flex items-center justify-between"><div><h2 className="text-base font-bold">Show desk</h2><p className="text-xs text-slate-600">{sharedDevice()?'Temporary workspace · save to account before leaving':'Organizer view · contains private data'}</p></div>
        <button className={button + " shrink-0"} onClick={close}>Back to map</button></div>
        <div className="mt-2 grid grid-cols-2 gap-1 xl:flex">{tabs.map(t=><button key={t} aria-pressed={t===tab} className="rounded-lg px-2 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 aria-pressed:bg-blue-700 aria-pressed:text-white" onClick={()=>{setTab(t);setFilter('All');search('');setPage(0)}}>{t}</button>)}</div>
      </header>
      <div key={tab} className="min-h-0 space-y-2 overflow-auto overscroll-contain p-3">
      {tab==='Files & offline'?<DeskFiles close={close}/>:tab==='Share & team'?<ShareShow/>:<>
        <div className="grid grid-cols-2 gap-2">{capacity.map(c=><div key={c.tier} className="rounded-xl border bg-white p-3">
          <div className="text-xs font-semibold uppercase text-slate-500">{c.tier}</div>
          <strong className={c.remaining<0?'text-base text-red-700':'text-base text-teal-800'}>{Math.abs(c.remaining)} {c.remaining<0?'short':'remaining'}</strong>
          <p className="text-xs text-slate-600">{c.open} open · {c.needed} still needed</p></div>)}
          <div className="col-span-2 flex flex-wrap items-center gap-x-2 rounded-xl bg-slate-900 px-3 py-2 text-white"><p className="text-xs uppercase">Check-in</p><strong className="text-xl">{rows.filter(tests.Arrived).length} of {rows.length}</strong>
          <p className="text-xs">{money(rows.reduce((n,r)=>n+(due(r.v)??0),0))} due on entered totals · {rows.filter(tests['Cases out']).length} with cases out</p></div>
        </div>
        <p className="text-sm">{held.length} held · {rows.filter(tests['Needs review']).length} bookings to review · {conflicts} assignment conflicts. Remaining capacity assumes adjacent seats are available.</p>
        {!!held.length && <details><summary className="cursor-pointer text-sm">Review holds</summary>{held.map(t=><span className="mr-3 text-xs" key={t.id}>{t.label} · {t.hold}</span>)}</details>}
        <div className="sticky top-0 z-10 flex gap-2 bg-slate-50 pb-2"><input className={input} placeholder="Find vendor or table" aria-label="Find vendor or table" value={q} onChange={e=>{search(e.target.value);setPage(0)}}/>
        <select className={button+' max-w-[48%]'} aria-label="Filter bookings" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}>{Object.entries(tests).map(([label,f])=><option key={label} value={label}>{label} ({rows.filter(f).length})</option>)}</select></div>
        {!filtered.length && <p className="p-5 text-center text-sm text-slate-500">{rows.length?'No matching bookings.':'Go to Vendors and select Import vendors to load a roster.'}</p>}
        {lastPage>0 && <div className="flex items-center justify-between text-sm">
          <button className={button} disabled={!currentPage} onClick={()=>setPage(currentPage-1)}>Previous</button>
          {currentPage+1} of {lastPage+1} · {filtered.length} bookings
          <button className={button} disabled={currentPage===lastPage} onClick={()=>setPage(currentPage+1)}>Next</button>
        </div>}
        {filtered.slice(currentPage*50,currentPage*50+50).map(r=><Booking key={r.v.id} row={r} day={tab==='Check-in'}/>)}
      </>}
      </div>
    </div>
  )
  return day ? (
    <dialog ref={dialog} onCancel={close} aria-label="Show desk"
      className="m-auto h-[92dvh] w-[96vw] max-w-5xl rounded-2xl bg-slate-50 shadow-xl backdrop:bg-slate-950/60">
      {content}
    </dialog>
  ) : content
}
