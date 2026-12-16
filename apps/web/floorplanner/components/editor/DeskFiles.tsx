'use client'
import { useState,useEffect } from 'react'
import { useEditorStore,forgetDeviceWorkspace } from '../../store'
import { checkpoint,versions,sharedDevice,type Snapshot } from '../../lib/desk-storage'
import { extractDocumentSlice } from '../../lib/persistence'
import { validateDocumentSlice } from '../../lib/document-schema'
import { download,offlineKit,offlineChanges } from '../../lib/offline-kit'
import { vendorDisplayName } from '../../lib/vendor-resolution'
const btn='rounded-lg border bg-white px-3 py-2 font-semibold hover:border-blue-600'
const panel='space-y-3 rounded-xl border bg-white p-4 text-sm'
const input='w-full rounded-lg border p-2 sm:w-64'
const get=useEditorStore.getState
export default function DeskFiles({close}:{close:()=>void}) {
  const [list,setList]=useState<Snapshot[]>([])
  const [title,name]=useState('')
  const [error,setError]=useState('')
  const [pass,secret]=useState('')
  const [busy,setBusy]=useState(false)
  const shared=sharedDevice()
  useEffect(()=>{void versions('list').then(setList).catch(()=>setError('Device history unavailable.'))},[])
  async function run(fn:()=>Promise<void>) {
    setBusy(true);setError('')
    try {await fn()} catch(e){setError(e instanceof Error?e.message:'Could not complete this action.')}
    finally{setBusy(false)}
  }
  async function restore(s:Snapshot) {
    if(!confirm('Open a new local copy? The current show will be saved as a recovery point.'))return
    const state=get()
    const data=validateDocumentSlice(s.data)
    await checkpoint(extractDocumentSlice(state),state.settings.eventName+' · before restore')
    if(get().documentGeneration!==state.documentGeneration || get().currentDocumentHash!==state.currentDocumentHash)
      throw new Error('Show changed. Try again.')
    get().loadDocumentSlice(data,{source:'browser',label:s.title})
    get().saveCurrentLayout()
    close()
  }
  return <fieldset className="space-y-3" disabled={busy}>
    {error && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">{error}</p>}
    <section className={panel}><h3 className="font-bold">Offline check-in</h3>
      <p>Before leaving, download the encrypted kit and open it in Chrome. Keep it open during the show. Bring back the latest log once, using the same passphrase. A conflicting update stops the entire import.</p>
      <input className={input} type="password" autoComplete="new-password" aria-label="Kit passphrase" placeholder="Passphrase · 12+ characters" value={pass} onChange={e=>secret(e.target.value)}/>
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn} onClick={()=>void run(async()=>{
          download('offline-check-in.html',await offlineKit(extractDocumentSlice(get()),pass),'text/html')
          secret('');setError('Check Downloads. Keep your passphrase separate from the kit.')
        })}>Download offline kit</button>
        <label className="text-xs">Import encrypted log <input type="file" accept=".json" className="max-w-60" onChange={e=>{
          const file=e.target.files?.[0];e.target.value=''
          if(file)void run(async()=>{
            const state=get()
            if(file.size>8000000)throw new Error('Choose the check-in log.')
            const changes=await offlineChanges(await file.text(),pass,extractDocumentSlice(state))
            if(!changes.length||!confirm('Apply check-in, case and cash records for '+changes.length+' vendors?\n'+changes.slice(0,10).map(c=>vendorDisplayName(c.before)).join(', ')))return
            if(get().documentGeneration!==state.documentGeneration || get().importSession || !get().applyImport(changes))throw new Error('Show changed. No changes imported.')
            secret('');setError('Log applied. Undo reverses the import.')
          })
        }}/></label>
      </div>
    </section>
    <section className={panel}><h3 className="font-bold">Venue templates & recovery</h3>
      <p>Templates copy the venue, holds and tables without vendors, dates or background images. This {shared?'temporary tab':'workspace on this device'} keeps the last 10 recovery points, including automatic copies before bulk changes.</p>
      <div className="flex flex-wrap gap-2"><input className={input} value={title} onChange={e=>name(e.target.value)} maxLength={100} placeholder="Venue or version name"/>
      {[true,false].map(t=><button key={String(t)} className={btn} onClick={()=>void run(async()=>{
        setList(await checkpoint(extractDocumentSlice(get()),title.trim()||get().settings.eventName,t));name('')
      })}>{t?'Save venue template':'Save recovery point'}</button>)}</div>
      {list.map(s=><div className="flex flex-wrap items-center gap-2 border-t pt-2" key={s.id}>
        <div className="min-w-32 flex-1"><strong>{s.title}</strong><p className="text-xs text-slate-500">{s.template?'Template':'Version'} · {new Date(s.time).toLocaleString()} · {Object.keys(s.data.tables).length} tables</p></div>
        <button className={btn} onClick={()=>void run(()=>restore(s))}>{s.template?'Use template':'Restore copy'}</button>
        <button className={btn} onClick={()=>void run(async()=>{if(confirm('Remove this saved copy?'))setList(await versions('delete',s))})}>Remove</button>
      </div>)}
    </section>
    <section className={panel}><h3 className="font-bold">Shared device</h3>
      <p>Temporary mode starts in a separate tab with no existing device drafts. Device copies and recovery points only live in that tab. Verify your account save before closing it. Downloads and older drafts remain.</p>
      {shared?<button className={btn} onClick={()=>void run(async()=>{
        if(confirm('End this temporary workspace and discard unsynced edits?')){await forgetDeviceWorkspace();location.replace('/floorplanner')}
      })}>End temporary workspace</button>:<a className={btn+' inline-block'} href="?shared=1" target="_blank" rel="noopener noreferrer">Open temporary workspace</a>}
      <p>Sign out when finished.</p>
    </section>
  </fieldset>
}
