'use client'

import { useState,useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { answers,fields,fieldLimit,keys,milestones,type Field,type ShowInventory } from '../domain/inventory'

const button='rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-900 hover:bg-blue-50 disabled:opacity-60'
const badge='rounded-full bg-teal-100 px-2.5 py-1 text-xs font-bold text-teal-900'
function login(show:ShowInventory,selected:string) {
  const path='/floor-map/'+show.token+(selected?'?vendor='+selected:'')
  return <a className="font-semibold text-blue-800 underline" href={'/account/login?from='+encodeURIComponent(path)}>Sign in</a>
}

export function Achievements({show,choose,selected}:{show:ShowInventory;choose:(key:string)=>void;selected:string}) {
  const entries=Object.entries(show.listings)
  const count=entries.filter(([,l])=>l.response).length
  const next=milestones.find(([goal])=>goal>count)
  const ended=show.today>show.dates.end
  return <div className="mb-3 space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
    <div className="flex flex-wrap items-center gap-2">
      <span className="mr-auto font-semibold">{ended?'Past show · Inventory archived':show.today<show.dates.start?'Preview · Feedback opens '+show.dates.start:'Show day · Feedback open'}</span>
      {entries.filter(([,l])=>l.editable).map(([id,l],i,list)=><button key={id} className={button} onClick={()=>choose(id)}>
        {ended?'View':l.details?'Update':'List'} my inventory{list.length>1?' '+(i+1):''}
      </button>)}
    </div>
    {!show.signedIn&&!ended && <p>{login(show,selected)} to earn badges or use your booking email to list inventory.</p>}
    {!show.staff && <details>
      <summary className="cursor-pointer text-sm font-semibold text-blue-900">Collector badges · {count} {count===1?'booth':'booths'} checked{!ended&&next?' · '+(next[0]-count)+' to '+next[1]:''}</summary>
      <div className="my-2 flex flex-wrap gap-2">{milestones.map(([goal,name])=><span key={name} className={count>=goal?badge:'rounded-full border px-2.5 py-1 text-xs text-slate-600'}>{count>=goal?'✓ ':''}{name} · {goal}</span>)}</div>
      <p>Visit a booth and tell us how well its listing matched. Every answer counts equally. Each vendor counts once per show, even across multiple tables.</p>
    </details>}
  </div>
}

export function Booth({show,id,name,close}:{show:ShowInventory;id:string;name:string;close:()=>void}) {
  const listing=show.listings[id]
  const details=listing?.details
  const router=useRouter()
  const [pending,run]=useTransition()
  const [message,set]=useState('')
  const [error,fail]=useState('')
  const ended=show.today>show.dates.end
  const open=!ended&&show.today>=show.dates.start
  function change(action:string,data:Record<string,unknown>,success:string) {
    set('');fail('')
    run(async()=>{
      try {
        const response=await fetch('/api/floor-map/inventory',{method:'POST',headers:{'content-type':'application/json','x-map-request':'1'},
          body:JSON.stringify({action,...data,token:show.token,key:id,version:listing.version})})
        if(!response.ok) {fail((await response.json()).error||'Could not save.');return}
        set(success)
        router.refresh()
      } catch {fail('Could not save. Check your connection and try again.')}
    })
  }
  function field(k:Field) {
    const props={name:k,maxLength:fieldLimit(k),defaultValue:details?.[k],placeholder:fields[k][1],className:'mt-1 block w-full rounded-lg border bg-white p-2 text-sm font-normal'}
    return <label key={k} className="block min-w-0 font-medium">{fields[k][0]}
      {k==='cards'||k==='wants'?<textarea rows={3} {...props}/>:<input {...props}/>}
    </label>
  }
  return <fieldset disabled={pending} className="my-3 min-w-0 space-y-3 rounded-xl border border-blue-200 bg-blue-50/50 p-3 text-sm [overflow-wrap:anywhere]">
    <div className="flex items-center justify-between gap-2"><h3 className="text-base font-bold">{name}</h3><button className={button} onClick={close}>Close</button></div>
    {details?<div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {listing.badges.map(b=><span key={b} className={badge}>{b}</span>)}
        <span className="text-xs text-slate-600">Last confirmed {listing.confirmed}</span>
      </div>
      <dl className="grid gap-2 sm:grid-cols-2">{keys.map(k=>details[k]&&<div key={k}><dt className="font-semibold text-slate-600">{fields[k][0]}</dt><dd className="whitespace-pre-line">{details[k]}</dd></div>)}</dl>
    </div>:<p>No inventory listed for this show.</p>}
    {listing?.editable && <>
      {!ended&&<form key={details?'edit':'new'} className="space-y-3 border-t pt-3" onSubmit={e=>{
        e.preventDefault()
        change('save',{details:Object.fromEntries(new FormData(e.currentTarget))},'Inventory confirmed and published.')
      }}>
        <p><strong>What are you bringing?</strong> Start with one field. Separate items with commas. This goes public immediately. Leave out contact details and links.</p>
        <div className="grid gap-3 sm:grid-cols-2">{keys.slice(0,4).map(field)}</div>
        <details className="space-y-2"><summary className="cursor-pointer font-semibold text-blue-900">Specific cards & want list (optional)</summary>{field('cards')}{field('wants')}</details>
        <button className="rounded-lg bg-blue-800 px-4 py-2 font-semibold text-white">{details?'Update & confirm inventory':'Publish inventory'}</button>
      </form>}
      {details&&<button className={button} onClick={()=>change('remove',{},'Inventory removed.')}>Remove public listing</button>}
      <details><summary className="cursor-pointer font-semibold">Vendor badges & private feedback</summary>
        <p className="my-2">Earn Show Ready by listing inventory, Card Spotlight by naming specific cards, and Confirmed Today by updating on show day. Collector Confirmed requires at least 5 ratings with 80% matched. Sold out is excluded.</p>
        {listing.counts&&Object.entries(listing.counts).map(([key,count])=><span key={key} className="mr-3 inline-block">{answers[key as keyof typeof answers]} · {count}</span>)}
      </details>
    </>}
    {details&&open&&!listing.editable&&!show.staff&&<div className="space-y-2 border-t pt-3">
      <p className="font-semibold">Did the inventory at this booth match the listing?</p>
      {show.signedIn?<><div className="flex flex-wrap gap-2">{Object.entries(answers).map(([value,label])=><button key={value} className={button+' aria-pressed:bg-blue-800 aria-pressed:text-white'} aria-pressed={listing.response===value} onClick={()=>change('respond',{verdict:value},'Thanks for checking this booth.')}>{label}</button>)}</div>
        <p className="text-xs">One editable answer per vendor. Sold out won’t lower their accuracy.</p></>:<p>{login(show,id)} to check this booth.</p>}
    </div>}
    {error&&<p role="alert" className="text-red-800">{error}</p>}
    <p role="status" className="font-semibold text-teal-800">{pending?'Saving…':message}</p>
  </fieldset>
}
