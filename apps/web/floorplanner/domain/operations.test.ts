import test from 'node:test'
import assert from 'node:assert/strict'
import { csvImportModule as csv } from './csv-import.impl'
import { splitPairs,combineSplit,vendorReports,convertOrders,detectSource,fingerprintOrders,previewSource } from './vendor-converter'
import { autoAssignVendors } from './auto-assign'
import { registrationTime } from './registration'
import { reviewShow,withTiers,needs,due } from './operations'
import { reconcile } from './reconcile'
import { directory,publicMap } from './public-map'
import { useEditorStore } from '../store'
import { validateDocumentSlice } from '../lib/document-schema'
import { venueTemplate } from '../lib/desk-storage'
import { extractDocumentSlice } from '../lib/persistence'
import { registrations,productIds } from '../lib/server/kcs-registrations'
import type { TableObject,TableId,Vendor,VendorId } from './types'

const get=useEditorStore.getState
function venue() {
  const tables:Record<string,TableObject>={}
  for(let i=0;i<6;i++){
    const id=('t'+i) as TableId
    tables[id]={id,x:i*80,y:0,width:80,height:30,premium:i>=4,roomId:'one',tableNumber:i+1,
      displayId:String(i+1),label:String(i+1),labelOverridden:false,rotation:0,shape:'rectangle',rowId:null,sectionId:null,order:i}
  }
  useEditorStore.setState({...useEditorStore.getInitialState(),tables})
  return tables
}
function booking(id:string,registeredAt?:number):Vendor {
  return {id:id as VendorId,name:id,tablesNeeded:1,registeredAt,cases:0,premium:false,category:'Standard',notes:null,paymentStatus:'unknown'}
}

async function orders(rows:string,quantity='Item Quantity') {
  const source=csv.parseCSV('Order Number,Order Status,Billing Company,Billing Email,'+quantity+',Table Type,Payment Status,Order Date,Refund Amount\n'+rows)
  const {provider,mapping}=detectSource(source.headers)
  return fingerprintOrders(convertOrders(source,mapping,{event:'',products:new Set(),inherit:false,oneEach:false,size:''}),provider)
}
const original='31,completed,Sunflower,s@example.org,2,Standard,partial,2026-01-01,0'
async function initial() {
  venue()
  const {parsed,mapping}=previewSource(await orders(original))
  get().startImportSession(parsed,mapping)
  assert.ok(get().applyImport())
  return Object.values(get().vendors)[0]
}
function changes(lines:Awaited<ReturnType<typeof orders>>){
  return reconcile(lines,get().vendors,get().tables,get().vendorAssignments)
}

test('registration times compare ISO, local and Excel times with undated bookings last',()=>{
  assert.equal(registrationTime('1/2/2026 12:10 PM'),Date.UTC(2026,0,2,12,10))
  assert.equal(registrationTime('2026-01-02T06:10:00-0600'),Date.UTC(2026,0,2,12,10))
  assert.equal(registrationTime('25569.5'),43200000)
  assert.equal(registrationTime('02/29/2025'),undefined)
  const tables=venue()
  tables.t0.hold='Sponsor'
  const a=booking('a'),b=booking('b',4),c=booking('c',2),d=booking('d',2)
  const result=autoAssignVendors(tables,{a,b,c,d},{})
  assert.deepEqual(result.assignments.map(x=>[x.vendorId,x.tableId]),[['c','t1'],['d','t2'],['b','t3']])
  assert.deepEqual(result.unassignedVendors,[a])
})

test('split allocation reserves both tiers together and rolls back if either tier is unavailable',()=>{
  const tables=venue()
  tables.t4.hold='Internal'
  const a=withTiers(booking('a'),2,2),b=withTiers(booking('b'),2,1)
  const assigned=autoAssignVendors(tables,{a,b},{})
  assert.deepEqual(assigned.assignments.map(x=>x.tableId),['t0','t1','t5'])
  assert.deepEqual(assigned.unassignedVendors,[a])
  assert.equal(reviewShow(tables,{a,b},{}).capacity[1].remaining,-2)
  assert.equal(autoAssignVendors(tables,{b:{...b,locked:true}},{}).assignments.length,0)
})

test('additional purchases require consent, preserve both order fingerprints and undo atomically',async()=>{
  const v=await initial()
  const added='32,completed,Sunflower,s@example.org,1,Premium,partial,2026-01-02,0'
  const [proposal]=changes(await orders(added))
  assert.equal(get().vendors[v.id].tablesNeeded,2)
  assert.ok(get().applyImport([proposal.change!]))
  const next=get().vendors[v.id]
  assert.equal(needs(next,true),1)
  assert.equal(needs(next,false),2)
  assert.deepEqual(changes(await orders(original+'\n'+added)),[])
  assert.equal(get().applyImport([proposal.change!]),false)
  get().undo()
  assert.equal(get().vendors[v.id].tablesNeeded,2)
  get().redo()
  assert.equal(get().vendors[v.id].tablesNeeded,3)
  assert.equal(changes(await orders(original))[0].change,undefined)
  const data=validateDocumentSlice(extractDocumentSlice(get()))
  assert.equal(data.vendors[v.id].premiumTables,1)
  assert.equal(data.vendors[v.id].registeredAt,Date.UTC(2026,0,1))
})

test('cancellation and refund reductions require complete evidence and respect locks',async()=>{
  const v=await initial()
  const cancelled=await orders(original.replace('completed','cancelled'))
  const refund=original.replace('2,Standard','1,Standard').replace(/,0$/,',50')
  assert.equal(changes(cancelled)[0].change?.after.tablesNeeded,0)
  assert.equal(changes(await orders(refund))[0].change,undefined)
  assert.equal(changes(await orders(refund,'Quantity (- Refund)'))[0].change?.after.tablesNeeded,1)
  assert.ok(get().changeBooking(v,{...v,locked:true}))
  assert.equal(changes(cancelled)[0].change,undefined)
  const [update]=changes(await orders(original.replace('partial','paid')))
  assert.ok(get().applyImport([update.change!]))
  assert.equal(get().vendors[v.id].paymentStatus,'paid')
  assert.equal(get().vendors[v.id].locked,true)
})

test('locked assignments and holds survive removal and CSV import',()=>{
  venue()
  const id='t1' as TableId
  assert.ok(get().dispatch({type:'SET_TABLE_HOLD',timestamp:0,changes:[{id,before:undefined,after:'Guest'}]}))
  get().startImportSession('Company,Table Number,Quantity\nVendor,1,1')
  assert.ok(get().applyImport())
  const v=Object.values(get().vendors)[0]
  const assignments=get().vendorAssignments
  assert.ok(get().changeBooking(v,{...v,locked:true}))
  get().removeVendor(v.id)
  get().clearVendors()
  get().startImportSession('Company,Table Number,Quantity\nSomeone,2,1')
  assert.equal(get().applyImport(),false)
  assert.deepEqual(get().vendorAssignments,assignments)
  assert.equal(get().tables[id].hold,'Guest')
})

test('public maps use an allowlist and templates strip roster, assignments, date and images',()=>{
  venue()
  get().startImportSession('Company,Table Number,Quantity,Email,Notes\nBusiness,1-2,2,test@example.org,SECRET')
  assert.ok(get().applyImport())
  const v=Object.values(get().vendors)[0]
  assert.ok(get().changeBooking(v,{...v,totalCents:12000,cashCents:2100,attendance:'arrived',checkedInAt:99}))
  const data=extractDocumentSlice(get())
  const map=publicMap(data)
  assert.deepEqual(directory(map),[{key:'1',name:'Business',labels:['1','2']}])
  assert.doesNotMatch(JSON.stringify(map),/SECRET|email|@|vendorId|arrival|arrived|payment|12000|2100/)
  assert.ok(!JSON.stringify(map).includes(v.id))
  const template=venueTemplate(data)
  assert.equal(Object.keys(template.tables).length,6)
  assert.deepEqual(template.vendors,{})
  assert.deepEqual(template.vendorAssignments,{})
  assert.deepEqual(template.backgroundImages,{})
  assert.equal(template.settings.eventDate,'')
  assert.equal(due(validateDocumentSlice(data).vendors[v.id]),9900)
})

test('a reviewed two-line order keeps both tier counts in the planner and staff CSV',async()=>{
  venue()
  const lines=await orders(original+'\n'+original.replace('2,Standard','1,Premium'))
  const start=previewSource(lines)
  get().startImportSession(start.parsed,start.mapping)
  const pairs=splitPairs(lines,get().importSession!.rows,[])
  assert.equal(pairs.length,1)
  const combined=previewSource(combineSplit(lines,pairs[0]))
  get().startImportSession(combined.parsed,combined.mapping)
  assert.ok(get().applyImport())
  const state=get()
  const report=vendorReports(state.tables,state.vendors,state.vendorAssignments).staff
  assert.equal(report.length,2)
  assert.equal(report[1][report[0].indexOf('Premium requested')],'1')
  assert.equal(report[1][report[0].indexOf('Standard requested')],'2')
  assert.equal(autoAssignVendors(state.tables,state.vendors,{}).assignments.length,3)
  get().startImportSession(start.parsed,start.mapping)
  assert.equal(get().applyImport(),false)
})

test('store pull is read only, scoped, paginated and rejects an incomplete response',async()=>{
  assert.deepEqual(productIds('41, 52, 41'),[41,52])
  assert.deepEqual(productIds('41;52'),[])
  const fixture={id:898,number:'31',date_created:'2026-01-01',date_paid:'2026-01-02',status:'completed',
    billing:{first_name:'First',last_name:'Last',company:'Business',email:'test@example.org',address_1:'SECRET'},
    refunds:[],line_items:[{id:12,product_id:41,quantity:2,name:'Table',meta_data:[{key:'pa_table-type',value:'Premium'}]},
      {id:13,product_id:99,quantity:1,name:'OTHER'}]}
  const credentials={key:'sample',secret:'fixture'}
  let calls=0
  const result=await registrations([41,52],credentials,async (url,init)=>{
    calls++
    assert.equal(new URL(String(url)).host,'kansascardshow.com')
    assert.equal(init?.redirect,'error')
    assert.equal(init?.method,'GET')
    return Response.json([fixture],{headers:{'x-wp-totalpages':'2'}})
  })
  assert.equal(calls,4)
  assert.equal(result.count,1)
  assert.doesNotMatch(result.csv,/OTHER|SECRET|sample/)
  const source=csv.parseCSV(result.csv)
  const {provider,mapping}=detectSource(source.headers)
  const [row]=await fingerprintOrders(convertOrders(source,mapping,{event:'',products:new Set(['Table']),size:'',inherit:false,oneEach:false}),provider)
  assert.equal(row.orderFingerprint,(await orders(original))[0].orderFingerprint)
  assert.equal(row.data.vendorCategory,'Premium')
  assert.equal(row.data.paymentStatus,'paid')
  assert.equal(row.data.companyName,'Business')
  await assert.rejects(registrations([41],credentials,async()=>Response.json([fixture])))
})
