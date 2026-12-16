// Run against a disposable local MariaDB database after a non-staging Next build.
import assert from 'node:assert/strict'
import { randomUUID, randomBytes, createHash, createHmac } from 'node:crypto'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { once } from 'node:events'
import { db } from '../apps/web/lib/db'
import { hashPassword } from '../apps/web/lib/passwords'
import { DEFAULT_SETTINGS } from '../apps/web/floorplanner/lib/defaults'
import { persistFlyerAsset } from '../apps/web/lib/flyer-storage'
import sharp from 'sharp'

const base='http://127.0.0.1:3449'
const random=()=>randomBytes(32).toString('hex')
const headers:Record<string,string>={origin:base}
const id=randomUUID(), email=id+'@example.invalid', pass=random()
const path='/api/floorplanner/cloud-layouts'
const env:NodeJS.ProcessEnv={...process.env,NODE_ENV:'production',CSN_STAGING:'0',NEXT_PUBLIC_APP_URL:base,
  USER_SESSION_SECRET:random(),PROMOTER_SESSION_SECRET:random(),FLOORPLANNER_SESSION_SECRET:random(),
  CRON_SECRET:random(),STRIPE_WEBHOOK_SECRET:random(),STRIPE_SECRET_KEY:['sk','test',random()].join('_'),
  STRIPE_FLOORPLANNER_MONTHLY_PRICE_ID:'price_'+id,STRIPE_FLOORPLANNER_YEARLY_PRICE_ID:'price_year_'+id,
  RESEND_API_KEY:'',DISCORD_BOT_TOKEN:'',DISCORD_UPCOMING_SHOWS_CHANNEL_ID:''}

async function request(url:string, init:RequestInit={}, status=200) {
  const response=await fetch(base+url,{...init,redirect:'manual',headers:{...headers,...init.headers}})
  assert.equal(response.status,status,url+' returned '+response.status)
  return response
}
function remember(response:Response) {
  const values=response.headers.getSetCookie().map(c=>c.split(';')[0])
  assert.ok(values.length)
  headers.cookie=[headers.cookie,...values].filter(Boolean).join('; ')
}
async function run() {
  const url=new URL(process.env.DATABASE_URL!)
  assert.equal(url.protocol,'mysql:')
  assert.equal(url.hostname,'127.0.0.1')
  assert.equal(url.pathname,'/csn_rehearsal')
  assert.equal(process.env.CSN_DATA_MODE,'database')
  assert.equal(await db.user.count(),0)
  assert.equal(await db.show.count(),0)
  assert.ok(!process.env.CSN_FLYER_DIRECTORY)
  const server=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'start','-H','127.0.0.1','-p','3449'],
    {cwd:resolve('apps/web'),env,stdio:['ignore','pipe','pipe'],windowsHide:true})
  const ready=new Promise<void>((done,fail)=>{
    const timeout=setTimeout(()=>fail(Error('Server timed out')),30000)
    server.stdout.on('data',chunk=>{if(chunk.toString().includes('Ready in')){clearTimeout(timeout);done()}})
    server.once('exit',()=>{clearTimeout(timeout);fail(Error('Local server exited'))})
  })
  const content=await sharp({create:{width:16,height:16,channels:3,background:'#'+id.slice(0,6)}}).webp().toBuffer()
  const hash=createHash('sha256').update(content).digest('hex')
  try {
    await ready
    const actual=await persistFlyerAsset('qa.webp',content)
    assert.equal(actual,await persistFlyerAsset('qa2.webp',content))
    for(const row of await db.flyerAsset.findMany({select:{hash:true}})){
      const bytes=await (await request('/uploads/flyers/'+row.hash+'.webp')).arrayBuffer()
      assert.equal(createHash('sha256').update(Buffer.from(bytes)).digest('hex'),row.hash)
    }
    console.log('PASS flyer write, deduplication and HTTP SHA-256 checks:',await db.flyerAsset.count())
    await db.user.create({data:{id,email,role:'FAN',emailVerifiedAt:new Date(),passwordHash:await hashPassword(pass)}})
    const login=await (await request('/login')).text()
    const action=login.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1]
    assert.ok(action,'missing server action')
    const form=new FormData()
    form.set(action,'');form.set('email',email);form.set('password',pass);form.set('from','/floorplanner')
    const response=await request('/login',{method:'POST',body:form},303)
    assert.equal(response.headers.get('location'),'/floorplanner')
    remember(response)
    headers['x-floorplanner-workspace']='account-'+id
    const session='/api/floorplanner/cloud-session'
    await request(session,{},401)
    console.log('PASS password login and no access before grant')
    async function stripe(status:string, expect=200, duplicate=false) {
      const eventId='evt_'+id+status
      const payload=JSON.stringify({id:eventId,type:'customer.subscription.updated',data:{object:{
        id:'sub_'+id,customer:'cus_'+id,status,cancel_at_period_end:false,metadata:{csnUserId:id,csnProduct:'floorplanner'},
        items:{data:[{price:{id:env.STRIPE_FLOORPLANNER_MONTHLY_PRICE_ID},current_period_end:Math.floor(Date.now()/1000)+86400}]}
      }}})
      const t=Math.floor(Date.now()/1000)
      const sig=createHmac('sha256',expect===400?random():env.STRIPE_WEBHOOK_SECRET!).update(t+'.'+payload).digest('hex')
      const r=await request('/api/webhooks/stripe',{method:'POST',body:payload,headers:{'stripe-signature':'t='+t+',v1='+sig,'Content-Type':'application/json'}},expect)
      if(duplicate) assert.equal((await r.json()).duplicate,true)
    }
    await stripe('active',400)
    await stripe('active')
    await stripe('active',200,true)
    remember(await request(session))
    console.log('PASS signed synthetic Stripe subscription, duplicate handling and activation')
    const data={settings:{...DEFAULT_SETTINGS,eventName:'Private QA',wallSetback:4/37},tables:{},rows:{},sections:{},vendors:{},vendorAssignments:{},room:null,doors:{},backgroundImages:{}}
    const save=(revision:number|null,status=200)=>request(path,{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({id,name:'Private QA',data,expectedRevision:revision})},status)
    assert.equal((await (await save(null)).json()).layout.revision,1)
    assert.equal((await (await request(path+'/'+id)).json()).layout.data.settings.wallSetback,4/37)
    data.settings.wallSetback=8/37
    assert.equal((await (await save(1)).json()).layout.revision,2)
    data.settings.wallSetback=1
    await save(1,409)
    const reloaded=(await (await request(path+'/'+id)).json()).layout
    assert.equal(reloaded.revision,2)
    assert.equal(reloaded.data.settings.wallSetback,8/37)
    assert.equal(reloaded.data.settings.eventName,'Private QA')
    await request(path,{headers:{'x-floorplanner-workspace':'account-'+randomUUID()}},401)
    await stripe('canceled')
    await request(path,{},401)
    console.log('PASS layout create, edit, conflict, reload, workspace isolation and cancellation')
    await db.user.update({where:{id},data:{floorplannerAccessGranted:true}})
    await request(path)
    await db.user.update({where:{id},data:{sessionVersion:{increment:1}}})
    await request(path,{},401)
    console.log('PASS manual grant and session invalidation')
    delete headers.cookie
    const date=new Date('2020-01-01T00:00:00Z')
    await db.show.create({data:{id,title:'Test',slug:id,status:'APPROVED',city:'Test',state:'KS',categories:[],startDate:date,endDate:date}})
    for(const job of ['expire-shows','moderation-digest','import-health']){
      const endpoint='/api/cron/'+job
      await request(endpoint,{},401)
      const jobData=await (await request(endpoint,{headers:{authorization:'Bearer '+env.CRON_SECRET}})).json()
      if(job==='expire-shows') assert.equal(jobData.expired,1)
      else assert.equal(jobData.failed,0)
      console.log('PASS local cron',job,'with external delivery disabled')
    }
  } finally {
    if(server.exitCode===null){const exit=once(server,'exit');server.kill();await exit}
    await db.personalFloorplan.deleteMany({where:{ownerUserId:id}})
    await db.billingWebhookEvent.deleteMany({where:{id:{startsWith:'evt_'+id}}})
    await db.floorplannerSubscription.deleteMany({where:{userId:id}})
    await db.user.deleteMany({where:{id}})
    await db.show.deleteMany({where:{id}})
    await db.flyerAsset.deleteMany({where:{hash}})
  }
}
run().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>db.$disconnect())
