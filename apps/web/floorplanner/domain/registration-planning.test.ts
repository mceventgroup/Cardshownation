import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compareRegistrations, readRegistrations, planningKey, type Floor } from './registration-planning'
import { csvImportModule } from './csv-import.impl'
import { convertOrders, detectSource, fingerprintOrders } from './vendor-converter'
import type { Vendor, TableObject, VendorAssignment } from './types'
import { DEFAULT_SETTINGS } from '../lib/defaults'
import { useEditorStore } from '../store'
import { validateDocumentSlice } from '../lib/document-schema'

const vendor = (id:string, name:string, tablesNeeded=1) => ({
  id, name, tablesNeeded,email:name+'@example.com', paymentStatus:'paid', checkedInAt:150,attendance:'arrived',
  totalCents:1500,depositCents:1500, cases:2, premium:false, category:'Standard', notes:'Old note',
} as Vendor)
function fixture():Floor {
  const tables = Object.fromEntries(['t1','t2','t3','t4','t5'].map((id,i)=>[id,{
    id, x:i*72, y:50, width:72,height:30, rotation:0, roomId:'R1',rowId:null,sectionId:null,
    premium:false,label:id,shape:'rectangle',
  } as TableObject]))
  const vendors={a:vendor('a','Ace'),b:vendor('b','Blue',2),c:vendor('c','City')}
  const vendorAssignments=Object.fromEntries(['a','b','b','c'].map((vendorId,i)=>['s'+i,{
    id:'s'+i,vendorId,tableId:'t'+(i+1),notes:'old seat',vendorName:'Old',
  } as VendorAssignment]))
  return {tables,vendors,vendorAssignments}
}
async function orders(body:string) {
  const parsed = csvImportModule.parseCSV('Company Name,Email,Quantity,Category,Move Request,Order ID,Order Status\n'+body)
  const {mapping,provider} = detectSource(parsed.headers)
  const converted = convertOrders(parsed,mapping,{event:'',products:new Set(),inherit:false,oneEach:false,size:''})
  return readRegistrations(await fingerprintOrders(converted,provider))
}
test('new show keeps returning tables, clears desk data, holds movers and leaves new vendors open',async()=>{
  const src=fixture()
  const original=structuredClone(src)
  const {groups,issues}=await orders('Ace,ace@example.com,1,Standard,,10,completed\nCity,city@example.com,1,Standard,Near door,11,completed\nNew,new@example.com,2,Standard,,12,completed')
  assert.deepEqual(issues,[])
  const {next,errors,missing}=compareRegistrations(src,groups,'next')
  assert.deepEqual(errors,[])
  assert.deepEqual(missing.map(m=>m.v.id),['b'])
  assert.deepEqual(Object.keys(next.vendorAssignments),['s0','s3'])
  assert.equal(next.vendorAssignments.s0.notes,null)
  assert.equal(next.vendors.a.locked,true)
  assert.equal(next.vendors.a.totalCents,undefined)
  assert.equal(next.vendors.a.attendance,undefined)
  assert.equal(next.vendors.a.cases,0)
  assert.equal(next.vendors.a.notes,null)
  assert.equal(next.vendors.c.moveReason,'Near door')
  assert.equal(planningKey(next.vendors.c),'move')
  assert.equal(next.vendors.c.locked,false)
  assert.equal(Object.values(next.vendors).filter(v=>v.planningStatus==='new').length,1)
  assert.deepEqual(src,original)
  const saved=validateDocumentSlice(JSON.parse(JSON.stringify({...next,settings:DEFAULT_SETTINGS,room:null,tables:{},vendorAssignments:{},sections:{},rows:{},doors:{},backgroundImages:{},measurements:{}})))
  assert.equal(saved.vendors.c.moveReason,'Near door')
  assert.equal(saved.vendors.a.planningStatus,'returning')
})
test('smaller bookings require exact release choices, larger ones use free neighbors',async()=>{
  const src=fixture()
  const {groups}=await orders('Ace,ace@example.com,2,Standard,,10,completed\nBlue,blue@example.com,1,Standard,,11,completed')
  assert.ok(compareRegistrations(src,groups,'next').errors.length)
  const result=compareRegistrations(src,groups,'next',{2:{release:['s1']}})
  assert.deepEqual(result.errors,[])
  assert.deepEqual(result.rows[0].additions,['t2'])
  assert.equal(result.next.vendorAssignments.s2.tableId,'t3')
  const without=compareRegistrations(src,groups,'next',{2:{release:['s2']}})
  assert.deepEqual(without.rows[0].additions,[])
  assert.equal(without.next.vendors.a.tablesNeeded,2)
})
test('ambiguous contacts, repeated rows and invalid quantities require review',async()=>{
  const src=fixture()
  const {groups,issues}=await orders('Ace,other@example.com,1,Standard,,11,completed\nAce,other@example.com,1,Premium,,12,completed\nBad,bad@example.com,0,Standard,,13,completed')
  assert.equal(issues.length,1)
  assert.equal(groups.length,1)
  assert.equal(compareRegistrations(src,groups,'next').rows[0].problems.length,2)
  const chosen=compareRegistrations(src,groups,'next',{1:{match:'a',combine:true}})
  assert.deepEqual(chosen.errors,[])
  assert.equal(chosen.next.vendors.a.premiumTables,1)
  assert.equal(chosen.next.vendors.a.tablesNeeded,2)
})
test('repeat sync preserves moved seats, payments and resolved requests, cancellations require explicit removal',async()=>{
  const src=fixture()
  const {groups}=await orders('Ace,ace@example.com,1,Standard,Wall,14,completed\nBlue,blue@example.com,2,Standard,,15,cancelled')
  assert.equal(groups.length,1)
  const first=compareRegistrations(src,groups,'sync')
  assert.deepEqual(first.errors,[])
  assert.equal(first.next.vendors.a.totalCents,1500)
  assert.equal(first.next.vendors.a.moveRequested,true)
  assert.equal(first.next.vendors.b.tablesNeeded,2)
  first.next.vendors.a.moveRequested=false
  first.next.vendorAssignments.s0={...first.next.vendorAssignments.s0,tableId:src.tables.t5.id}
  const second=compareRegistrations({...src,...first.next},groups,'sync',{},new Set(['b']))
  assert.deepEqual(second.errors,[])
  assert.equal(second.next.vendors.a.moveRequested,false)
  assert.equal(second.next.vendorAssignments.s0.tableId,'t5')
  assert.equal(second.next.vendors.b,undefined)
  assert.equal(second.next.vendors.a.tablesNeeded,1)
  assert.equal(Object.keys(second.next.vendors).length,2)
  assert.equal(Object.keys(second.next.vendorAssignments).length,2)
})

test('sync is one undo step and a locked vendor cannot lose a seat',async()=>{
  const src=fixture()
  src.vendors.a.locked=true
  const {groups}=await orders('Blue,blue@example.com,2,Standard,Wall,15,completed')
  const {next,errors}=compareRegistrations(src,groups,'sync',{},new Set(['a','c']))
  assert.deepEqual(errors,[])
  assert.equal(next.vendors.a.locked,true)
  assert.equal(next.vendorAssignments.s0.vendorId,'a')
  const before={vendors:src.vendors,vendorAssignments:src.vendorAssignments}
  useEditorStore.setState({...useEditorStore.getInitialState(),...src})
  const get=useEditorStore.getState
  assert.ok(get().dispatch({type:'SYNC_REGISTRATIONS',before,after:next,timestamp:1}))
  assert.equal(get().vendors.c,undefined)
  assert.equal(get().vendors.b.moveRequested,true)
  get().undo()
  assert.deepEqual(get().vendors,before.vendors)
  assert.deepEqual(get().vendorAssignments,before.vendorAssignments)
  get().redo()
  assert.deepEqual(get().vendors,next.vendors)
  assert.deepEqual(get().vendorAssignments,next.vendorAssignments)
})

test('a tier change requires releasing incompatible seats and never takes a held table',async()=>{
  const src=fixture()
  src.tables.t5.premium=true
  src.tables.t5.hold='Sponsor'
  const {groups}=await orders('City,city@example.com,1,Premium,,31,completed')
  assert.ok(compareRegistrations(src,groups,'next').errors.length)
  const result=compareRegistrations(src,groups,'next',{1:{release:['s3']}})
  assert.deepEqual(result.errors,[])
  assert.equal(result.next.vendors.c.premium,true)
  assert.deepEqual(result.next.vendorAssignments,{})
  src.vendors.c.locked=true
  assert.match(compareRegistrations(src,groups,'sync',{1:{release:['s3']}}).errors.join(' '),/Unlock/)
})
