import type { DocumentSlice } from './persistence'
import { getFloorplannerStorageNamespace } from './runtime'
import { DEFAULT_SETTINGS } from './defaults'

export function sharedDevice() {
  return typeof window !== 'undefined' && !!window.location && new URLSearchParams(window.location.search).get('shared') === '1'
}

const memory = new Map<string,string>()
const temporary: Storage = {
  get length(){ return memory.size },
  key(i:number){ return [...memory.keys()][i] ?? null },
  getItem(key:string){ return memory.get(key) ?? null },
  setItem(key:string,value:string){ memory.set(key,value) },
  removeItem(key:string){ memory.delete(key) },
  clear(){ memory.clear() }
}
export function deskStorage() { return sharedDevice() ? temporary : localStorage }

export function venueTemplate(data:DocumentSlice):DocumentSlice {
  return {...data,vendors:{},vendorAssignments:{},backgroundImages:{},settings:{
    ...data.settings,eventName:'New show',eventDate:'',upcomingShow1Date:'',upcomingShow2Date:'',upcomingShow3Date:'',
    upcomingShow1Location:'',upcomingShow2Location:'',upcomingShow3Location:'',
    vendorColorCoding:DEFAULT_SETTINGS.vendorColorCoding,
  }}
}
export interface Snapshot { id:string; time:number; title:string; template:boolean; data:DocumentSlice }
const tempVersions = new Map<string,Snapshot>()
export function clearTemporaryHistory() {
  memory.clear()
  tempVersions.clear()
}
function openHistory() {
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open('floorplanner-history',1)
    req.onupgradeneeded=()=>req.result.createObjectStore('versions')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
export async function versions(action:'save'|'list'|'clear'|'delete', snapshot?:Snapshot) {
  const prefix = getFloorplannerStorageNamespace()+':'
  const filter = (entries:Snapshot[])=>entries.filter(e=>e.id.startsWith(prefix)).sort((a,b)=>b.time-a.time)
  if (sharedDevice()) {
    if (action==='clear') tempVersions.clear()
    if (action==='delete' && snapshot) tempVersions.delete(snapshot.id)
    if (action==='save' && snapshot) tempVersions.set(snapshot.id,snapshot)
    const entries=filter([...tempVersions.values()])
    entries.filter(e=>!e.template).slice(10).forEach(e=>tempVersions.delete(e.id))
    return filter([...tempVersions.values()])
  }
  if (typeof indexedDB==='undefined') {
    if (action==='clear') return []
    throw new Error('Device history is unavailable. Download a show backup.')
  }
  const db = await openHistory()
  return new Promise<Snapshot[]>((resolve,reject)=>{
    const tx=db.transaction('versions','readwrite')
    const store=tx.objectStore('versions')
    const range=IDBKeyRange.bound(prefix,prefix+'\uffff')
    if (action==='clear') store.delete(range)
    if (snapshot?.id.startsWith(prefix)) {
      if (action==='delete') store.delete(snapshot.id)
      if (action==='save') store.put(snapshot,snapshot.id)
    }
    let entries:Snapshot[]=[]
    const read=store.getAll(range)
    read.onsuccess=()=>{
      let count=0
      entries=filter(read.result).filter(e=>{
        if (e.template || ++count<=10) return true
        store.delete(e.id)
        return false
      })
    }
    tx.oncomplete=()=>{db.close();resolve(entries)}
    tx.onabort=()=>{db.close();reject(new Error('Cannot save recovery point on this device. Download a backup.'))}
  })
}
export function checkpoint(data:DocumentSlice,title:string,template=false) {
  return versions('save',{id:getFloorplannerStorageNamespace()+':'+crypto.randomUUID(),time:Date.now(),
    title,template,data:template?venueTemplate(data):data})
}
