import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {db} from '@/lib/db'
import {DEFAULT_SETTINGS} from '@floorplanner/lib/defaults'
import {validateDocumentSlice} from '@floorplanner/lib/document-schema'
import {showDay} from '@floorplanner/domain/inventory'
import {publishLayout,publishedMap,sharing,upsertCloudLayout,setCollaborator,unpublishLayout} from '@floorplanner/lib/server/cloud-layout-store'
import {loadInventory,changeInventory} from '@floorplanner/lib/server/map-inventory'

// Run with tsx --tsconfig apps/web/tsconfig.json against a migrated local test_map database.
// Set MAP_BROWSER_TEST=1, NEXT_PUBLIC_APP_URL and USER_SESSION_SECRET for an isolated local server.
async function check() {
  const url=new URL(process.env.DATABASE_URL!)
  assert.equal(url.hostname,'127.0.0.1')
  assert.equal(url.pathname,'/test_map')
  const id=randomUUID()
  const people=['owner','vendor','guest','staff','other'].map(role=>({id:randomUUID(),email:role+'-'+id+'@example.org',emailVerifiedAt:new Date()}))
  const [host,vendor,guest,staff,other]=people
  const owner={userId:host.id,role:'FAN' as const,maxCloudProjects:1}
  const data=validateDocumentSlice({
    tables:{t:{id:'t',roomId:'R1',tableNumber:1,displayId:'1',label:'1',labelOverridden:false,x:80,y:80,width:96,height:30,
      rotation:0,shape:'rectangle',rowId:null,sectionId:null,order:1,premium:false}},
    vendors:{v:{id:'v',name:'River Cards',email:vendor.email.toUpperCase(),tablesNeeded:1,premium:false,category:null,paymentStatus:'unknown',notes:'CONFIDENTIAL',cases:0}},
    vendorAssignments:{a:{id:'a',tableId:'t',layoutId:id,vendorId:'v',vendorName:'River Cards',vendorCategory:null,
      colorOverride:null,notes:null,paymentStatus:'unknown',importSessionId:null}},
    rows:{},sections:{},doors:{},backgroundImages:{},settings:DEFAULT_SETTINGS,room:null,
  })
  const dates={start:showDay(),end:showDay()}
  const save=(expectedRevision:number|null)=>upsertCloudLayout({id,owner,name:'Test map',data,expectedRevision})
  await db.user.createMany({data:people})
  try {
    let row=await save(null)
    assert(await setCollaborator(id,owner,staff.id,true))
    assert(await publishLayout(id,owner,row.revision,null,dates))
    const token=(await sharing(id,owner))!.public_key!
    const map=(await publishedMap(token))!
    const key=map.tables[0].key
    const listing=async(viewer?:typeof vendor)=>(await loadInventory(token,dates,viewer))!.listings[key]
    const details={games:'Baseball, Pokémon',pokemon:'Pikachu',cards:'Witt Jr. #7',wants:'Royals'}
    const post={token,key,version:(await listing(vendor)).version,action:'save',details}
    assert(await changeInventory(post,guest))
    assert.equal(await changeInventory(post,vendor),null)
    assert(await changeInventory(post,vendor),'stale save')
    const view=await listing()
    assert.equal(view.details?.pokemon,'Pikachu')
    assert.equal(view.counts,undefined)
    assert.doesNotMatch(JSON.stringify([map,view]),/@example|CONFIDENTIAL/i)
    const vote={token,key,version:view.version,action:'respond',verdict:'yes'}
    for(const user of [host,staff,vendor]) assert(await changeInventory(vote,user))
    assert.equal(await changeInventory(vote,guest),null)
    assert.equal(await changeInventory({...vote,verdict:'sold'},guest),null)
    assert.deepEqual((await listing(vendor)).counts,{yes:0,partial:0,no:0,sold:1})
    assert.equal((await listing(guest)).response,'sold')
    data.tables.t.x+=100
    row=await save(row.revision)
    assert(await publishLayout(id,owner,row.revision,token,dates))
    assert.equal((await listing(guest)).response,'sold')
    assert.equal((await listing()).details?.cards,details.cards)
    if(process.env.MAP_BROWSER_TEST==='1'){
      const {runBrowser}=await import('./verify-map-browser')
      await runBrowser(token,vendor,guest)
    }
    const tomorrow=showDay(new Date(Date.now()+86400000))
    assert(await publishLayout(id,owner,row.revision,token,{start:tomorrow,end:tomorrow}))
    assert.equal((await listing(vendor)).details,null)
    assert(await changeInventory(vote,guest))
    const nextShow={start:tomorrow,end:tomorrow}
    const fresh=(await loadInventory(token,nextShow,vendor))!.listings[key]
    assert.equal(await changeInventory({...post,version:fresh.version},vendor),null)
    const preview=(await loadInventory(token,nextShow,guest))!.listings[key]
    assert(await changeInventory({...vote,version:preview.version},guest),'feedback should be closed before a show')
    assert.equal(await changeInventory({...post,version:preview.version,action:'remove'},vendor),null)
    assert.equal((await loadInventory(token,nextShow))!.listings[key],undefined)
    const yesterday=showDay(new Date(Date.now()-86400000))
    const past={start:yesterday,end:yesterday}
    assert(await publishLayout(id,owner,row.revision,token,past))
    const archived=(await loadInventory(token,past,vendor))!.listings[key]
    assert(await changeInventory({...post,version:archived.version},vendor),'closed show')
    data.vendors.v.email=other.email
    row=await save(row.revision)
    assert(await publishLayout(id,owner,row.revision,token,dates))
    assert.equal(await listing(vendor),undefined)
    assert.equal((await listing(other)).details,null)
    assert(await changeInventory(post,vendor))
    assert(await publishLayout(id,owner,row.revision,token))
    assert.equal((await publishedMap(token))?.inventory,undefined)
    assert(await changeInventory(vote,guest))
    await unpublishLayout(id,owner)
    assert.equal(await publishedMap(token),null)
    console.log('Passed publication, permissions, privacy, feedback, moves, date and email changes, opt-out and revocation.')
  } finally {
    await db.personalFloorplan.deleteMany({where:{id}})
    await db.user.deleteMany({where:{id:{in:people.map(p=>p.id)}}})
  }
}
check().finally(()=>db.$disconnect())
