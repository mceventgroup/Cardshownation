import { vendorDisplayName } from './vendor-resolution'
import type { DocumentSlice } from './persistence'
import type { BookingChange } from '../domain/operations'
import type { Vendor } from '../domain/types'

const encoder = new TextEncoder()
function bytes(s:string) {return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}
function base64(v:Uint8Array) {
  let s=''
  for(let i=0;i<v.length;i+=8192) s+=String.fromCharCode(...v.subarray(i,i+8192))
  return btoa(s)
}
async function keyFor(secret:string,salt:Uint8Array<ArrayBuffer>) {
  const k=await crypto.subtle.importKey('raw',encoder.encode(secret),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export function download(name:string,content:string,type:string) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([content],{type}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function baseline(v:Vendor) {
  return JSON.stringify([v.orderFingerprint,v.additionalOrderFingerprints,v.tablesNeeded,v.premiumTables,v.premium,v.locked,v.attendance,v.checkedInAt,v.totalCents,v.depositCents,v.cashCents,v.paymentStatus,v.cases,v.casesOut,v.casesReturned])
}
export async function offlineKit(data:DocumentSlice,secret:string) {
  if(secret.length<12) throw new Error('Use a passphrase of 12 or more characters.')
  const seats=new Map<string,string[]>()
  for(const a of Object.values(data.vendorAssignments)) {
    const labels=seats.get(a.vendorId)??[]
    if(data.tables[a.tableId])labels.push(data.tables[a.tableId].label)
    seats.set(a.vendorId,labels)
  }
  const rows=Object.values(data.vendors).map(v=>({
    id:v.id,name:vendorDisplayName(v),before:baseline(v),
    labels:(seats.get(v.id)??[]).join(', '),
    attendance:v.attendance??'waiting',time:v.checkedInAt??0,cases:v.cases,out:v.casesOut??0,returned:v.casesReturned??0,
    due:v.totalCents==null?null:v.totalCents-(v.depositCents??0),cash:v.cashCents??0,status:v.paymentStatus
  }))
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12))
  const key=await keyFor(secret,salt)
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify({title:data.settings.eventName,date:data.settings.eventDate,rows})))
  return offlineHTML.replace('PACKET',JSON.stringify({salt:base64(salt),iv:base64(iv),data:base64(new Uint8Array(cipher))}))
}
export async function offlineChanges(text:string,secret:string,data:DocumentSlice):Promise<BookingChange[]> {
  if(text.length>8000000) throw new Error('Log is too large.')
  const packet=JSON.parse(text)
  const key=await keyFor(secret,bytes(packet.salt))
  const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(packet.iv)},key,bytes(packet.data))
  const {title,date,changes}=JSON.parse(new TextDecoder().decode(decoded))
  if(title!==data.settings.eventName || date!==data.settings.eventDate || !Array.isArray(changes) || changes.length>5000) throw new Error('Open the original show first.')
  const seen=new Set()
  return changes.map(row=>{
    const before=data.vendors[row.id]
    if(!before || vendorDisplayName(before)!==row.name || seen.has(row.id) || baseline(before)!==row.before) throw new Error('This roster changed or the log was already imported. No changes applied.')
    seen.add(row.id)
    if(!['arrived','waiting','no-show'].includes(row.attendance) || ![row.time,row.out,row.returned,row.cash].every(n=>Number.isSafeInteger(n)&&n>=0)
      || row.time>8640000000000000 || (row.attendance==='arrived')!==(row.time>0) || row.out>before.cases || row.returned>row.out || row.cash<(before.cashCents??0)
      || row.cash+(before.depositCents??0)>(before.totalCents??0)) throw new Error('Invalid check-in log.')
    const after:Vendor={...before,attendance:row.attendance,checkedInAt:row.time||undefined,casesOut:row.out,casesReturned:row.returned,cashCents:row.cash}
    if(row.cash && before.totalCents) after.paymentStatus=row.cash+(before.depositCents??0)===before.totalCents?'paid':'partial'
    return {before,after}
  })
}

const offlineHTML=String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'">
<title>Card Show Nation · Offline check-in</title>
<style>body{font:16px system-ui;background:#f1f5f9;color:#162b47;max-width:900px;margin:auto;padding:18px}header{position:sticky;top:0;background:#f1f5f9;padding:12px 0}article{background:white;border-radius:12px;padding:14px;margin-bottom:8px}input,button,select{font:inherit;border:1px solid #aac0d2;padding:10px;border-radius:8px;margin:4px}button{background:#17489d;color:white}small{display:block}strong{display:block}input[type=number]{width:78px}</style>
<h1>Offline check-in</h1><div id="gate"><input type="password" autocomplete="off" id="pass" placeholder="Kit passphrase"><button id="unlock">Unlock</button></div>
<header hidden id="controls"><input id="search" placeholder="Vendor or table"><button id="save">Download check-in log</button><button id="lock">Close</button><small>Keep this file open. Download a fresh encrypted log after changes. Import the latest log once in Show desk.</small></header><p id="notice" role="status"></p><main></main>
<script>
const packet=PACKET, el=id=>document.getElementById(id),utf=new TextEncoder(),decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
let kit,key,dirty=false
function render(){
 const root=document.querySelector('main');root.replaceChildren()
 for(const r of kit.rows){
  if(!(r.name+' '+r.labels).toLowerCase().includes(el('search').value.toLowerCase()))continue
  const card=document.createElement('article');root.append(card)
  const label=document.createElement('strong');label.textContent=r.name+' · '+(r.labels||'Unplaced');card.append(label)
  const status=document.createElement('select');for(const s of ['waiting','arrived','no-show'])status.add(new Option(s,s));status.value=r.attendance;card.append(status)
  status.onchange=()=>{r.attendance=status.value;r.time=r.attendance==='arrived'?Date.now():0;r.changed=dirty=true;el('notice').textContent='Download the latest log to keep changes.'}
  const note=document.createElement('small')
  function field(text,k,max,min,scale){
   const l=document.createElement('label');l.textContent=text;const i=document.createElement('input');i.type='number';i.min=min/scale;i.max=max/scale;i.step=1/scale;i.value=r[k]/scale;l.append(i);card.append(l)
   i.onchange=()=>{const n=Math.round(Number(i.value)*scale);if(!i.value||!i.validity.valid||n<min||n>max||(k==='out'&&n<r.returned)||(k==='returned'&&n>r.out)){i.value=r[k]/scale;el('notice').textContent='Invalid count or payment. Previous value kept.';return}r[k]=n;r.changed=dirty=true;el('notice').textContent='Download the latest log to keep changes.';sync()}
  }
  function sync(){note.textContent=(r.due===null?'Payment: '+r.status:'Due $'+((r.due-r.cash)/100).toFixed(2))+' · '+r.cases+' cases booked'}
  if(r.due!==null){r.start??=r.cash;field('Total cash $','cash',r.due,r.start,100)}
  if(r.cases){field('Picked up','out',r.cases,0,1);field('Returned','returned',r.cases,0,1)}
  sync();card.append(note)
 }
}
el('unlock').onclick=async()=>{
 try{
 const k=await crypto.subtle.importKey('raw',utf.encode(el('pass').value),'PBKDF2',false,['deriveKey']);el('pass').value=''
 key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:decode(packet.salt),iterations:600000,hash:'SHA-256'},k,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 kit=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(packet.iv)},key,decode(packet.data))))
 document.querySelector('h1').textContent=kit.title;el('gate').hidden=true;el('controls').hidden=false;el('notice').textContent='';render()
 }catch{el('notice').textContent='Unable to unlock. Check your passphrase and use Chrome or Edge.'}
}
el('search').oninput=render
el('save').onclick=async()=>{
 const changes=kit.rows.filter(r=>r.changed);if(!changes.length){el('notice').textContent='No changes yet.';return}
 const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,utf.encode(JSON.stringify({title:kit.title,date:kit.date,changes}))))
 let data='';for(let i=0;i<cipher.length;i+=8192)data+=String.fromCharCode(...cipher.subarray(i,i+8192))
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({salt:packet.salt,iv:btoa(String.fromCharCode(...iv)),data:btoa(data)})]));a.download='check-in-'+Date.now()+'.json';a.click();dirty=false;setTimeout(()=>URL.revokeObjectURL(a.href),5000);el('notice').textContent='Check Downloads for your log.'
}
el('lock').onclick=()=>location.reload()
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=true}}
</script></html>`
