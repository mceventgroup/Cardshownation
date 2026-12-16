'use client'

import { useEffect,useMemo,useState } from 'react'
import { useEditorStore } from '../../store'
import { getFloorplannerCloudBasePath,getFloorplannerStorageNamespace,WORKSPACE_HEADER } from '../../lib/runtime'
import { publicMap,type PublicMapData } from '../../domain/public-map'
import PublicMap from '../PublicMap'
import QRCode from '../../lib/qr'

const button='inline-block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-blue-900 disabled:opacity-50'
type Sharing={key:string|null;map:PublicMapData|null;staff:{id:string;email:string}[];revision:number;published:number|null}

function Code({url}:{url:string}) {
  const {size,path}=useMemo(()=>{
    const qr=new QRCode(0,0)
    qr.addData(url)
    qr.make()
    const n=qr.getModuleCount()
    let path=''
    for(let y=0;y<n;y++) for(let x=0;x<n;x++) if(qr.isDark(y,x))path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z'
    return {size:n+8,path}
  },[url])
  const box='0 0 '+size+' '+size
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+box+'" width="960" height="960" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+path+'"/></svg>'
  return <div className="flex flex-wrap items-center gap-3">
    <svg aria-label="Public map QR code" width={size*4} height={size*4} viewBox={box} shapeRendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d={path}/></svg>
    <div className="min-w-0 flex-1"><a className="block break-all text-blue-700 underline" target="_blank" href={url} rel="noreferrer">{url}</a>
      <a className={button+' mt-2'} href={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)} download="vendor-map.svg">Download QR code</a></div>
  </div>
}

async function manage(id:string,action:string,options:Record<string,string|number>={},signal?:AbortSignal):Promise<Sharing> {
  const response=await fetch('/api/floorplanner/manage',{method:'POST',cache:'no-store',signal,
    headers:{'Content-Type':'application/json',[WORKSPACE_HEADER]:getFloorplannerStorageNamespace()},
    body:JSON.stringify({id,action,...options})})
  const data=await response.json()
  if(!response.ok)throw new Error(data.error||'Unable to load sharing settings.')
  return data
}

function Owner({id,ready,revision}:{id:string;ready:boolean;revision:number}) {
  const defaultDate=useEditorStore(s=>s.settings.eventDate)
  const [inventory,enable]=useState<boolean>()
  const [first,start]=useState<string>()
  const [last,end]=useState<string>()
  const [info,set]=useState<Sharing>()
  const enabled=inventory??!!info?.map?.inventory
  const day=first??info?.map?.inventory?.start??defaultDate
  const finalDay=last??info?.map?.inventory?.end??day
  const [error,message]=useState('')
  const [busy,wait]=useState(false)
  const [email,edit]=useState('')
  const [reload,refresh]=useState(0)
  useEffect(()=>{
    const controller=new AbortController()
    wait(true)
    message('')
    // Let an immediate unmount cancel the request before it reaches the server.
    queueMicrotask(()=>{
      if(controller.signal.aborted)return
      manage(id,'status',{},controller.signal).then(set).catch(e=>{if(!controller.signal.aborted)message(e.message)})
        .finally(()=>{if(!controller.signal.aborted)wait(false)})
    })
    return ()=>controller.abort()
  },[id,reload])
  async function act(action:string,prompt:string,options:Record<string,string|number>={}) {
    if(!confirm(prompt))return
    wait(true)
    message('')
    try {
      set(await manage(id,action,options))
      if(action==='publish'||action==='unpublish') {enable(undefined);start(undefined);end(undefined)}
      edit('')
    } catch(e) {message(e instanceof Error?e.message:'Check your connection.')}
    finally{wait(false)}
  }
  const url=info?.key?window.location.origin+'/floor-map/'+info.key:''
  return <fieldset disabled={busy} className="space-y-3 rounded-xl border bg-white p-4 text-sm">
    <button className={button} onClick={()=>refresh(reload+1)}>{busy?'Checking…':'Refresh sharing status'}</button>
    {error && <p role="alert">{error}</p>}
    {info && <>
      <h3 className="font-semibold">Staff with editing access</h3>
      <p>Staff must have a verified account with planner access. They can open this show from saved account layouts, see private records and edit them. Save and reopen the latest copy between shifts. If another person saves first, reopen their version before reapplying your edits.</p>
      {info.staff.map(s=><p key={s.id}>{s.email} <button className={button} onClick={()=>void act('revoke','Remove cloud access for '+s.email+'? Existing downloads and device copies will remain.',{staff:s.id})}>Revoke</button></p>)}
      <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void act('grant','Allow '+email+' to see and edit this private show, including vendor contact details and payments?',{email})}}>
        <input type="email" autoComplete="off" className="rounded-lg border p-2" placeholder="Staff account email" value={email} onChange={e=>edit(e.target.value)} required/>
        <button className={button}>Grant access</button>
      </form>
      <h3 className="border-t pt-3 font-semibold">{url?'Published revision '+info.published:'Map is private'}</h3>
      <p>Anyone with a map or assignment link can browse the full published directory. Each assignment link highlights one vendor. Publishing takes a snapshot. Review names, including personal names, labels, and broad inventory categories in the preview below. Only category labels, not raw booking inventory, appear on the category map.</p>
      <div className="space-y-2 rounded-lg bg-slate-50 p-3">
        <label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={enabled} onChange={e=>enable(e.target.checked)}/> Enable vendor inventory and guest achievements</label>
        {enabled && <>
          <p>Check vendor emails before publishing. Vendors with a matching verified account can post directly to the public map. Emails stay private. Changing the first day or assigned email starts a new listing.</p>
          <div className="flex flex-wrap gap-3">
            <label>First day <input className="rounded border p-1" type="date" value={day} onChange={e=>{start(e.target.value);end(e.target.value)}}/></label>
            <label>Last day <input className="rounded border p-1" type="date" min={day} value={finalDay} onChange={e=>end(e.target.value)}/></label>
          </div>
          <p>Guest feedback runs on these dates only, up to 7 days in Central time.</p>
        </>}
      </div>
      <button className={button} disabled={!ready||revision!==info.revision||(enabled&&(!day||!finalDay||finalDay<day))} onClick={()=>void act('publish','Publish this map, vendor names and broad inventory categories for anyone with the link? '+(enabled?'Vendors can publish inventory immediately.':'Vendor listings will be hidden.'),enabled?{revision,start:day,end:finalDay}:{revision})}>{url?'Update published map':'Publish vendor map'}</button>
      {(!ready||revision!==info.revision) && <p>Save your changes to your account or reopen the latest revision, then refresh sharing status.</p>}
      {url && info.map && <>
        <button className={button+' ml-2'} onClick={()=>void act('unpublish','Take down the map and invalidate all assignment links and QR codes?')}>Take down map</button>
        <Code url={url}/>
        <details><summary className="cursor-pointer font-semibold">Published directory & assignment links</summary>
          <PublicMap map={info.map} url={url}/></details>
      </>}
    </>}
  </fieldset>
}

export default function ShareShow() {
  const tables=useEditorStore(s=>s.tables),vendors=useEditorStore(s=>s.vendors),assignments=useEditorStore(s=>s.vendorAssignments)
  const settings=useEditorStore(s=>s.settings)
  const map=useMemo(()=>publicMap({tables,vendors,vendorAssignments:assignments,settings}),[tables,vendors,assignments,settings])
  const id=useEditorStore(s=>s.activeCloudLayoutId)
  const revision=useEditorStore(s=>s.activeCloudLayoutRevision)
  const saved=useEditorStore(s=>!!s.lastCloudSyncHash&&s.currentDocumentHash===s.lastCloudSyncHash)
  return <div className="space-y-3">
    {id && revision && getFloorplannerCloudBasePath()==='/api/floorplanner' ?
      <Owner key={id} id={id} revision={revision} ready={saved&&!!map.tables.length}/> :
      <p className="rounded-xl border bg-white p-4 text-sm">Save this show to your planner account to publish the map, create a QR code or grant staff access.</p>}
    <h3 className="font-semibold">Private preview of your current edits</h3>
    <PublicMap map={map}/>
  </div>
}
