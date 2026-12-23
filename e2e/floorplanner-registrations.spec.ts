import { expect, test } from '@playwright/test'
import { DEFAULT_SETTINGS } from '../apps/web/floorplanner/lib/defaults'

test('next show preserves the previous floor, records a move, and syncs without duplicating seats',async({page})=>{
  test.setTimeout(80000)
  page.setDefaultTimeout(10000)
  await page.addInitScript(settings=>{
    const key='floorplanner:e2e-floorplanner:layout'
    if (localStorage.getItem(key)) return
    const tables:Record<string,unknown>={}, vendors:Record<string,unknown>={}, vendorAssignments:Record<string,unknown>={}
    for (const [i,name] of ['Ace','Blue','City'].entries()) {
      const id='t'+i
      tables[id]={id,x:50+i*72,y:50,width:72,height:30,rotation:0,shape:'rectangle',roomId:'R1',
        tableNumber:i+1,displayId:String(i+1),label:String(i+1),labelOverridden:false,rowId:null,sectionId:null,order:i,premium:false}
      vendors[name]={id:name,name,email:name+'@example.org',tablesNeeded:1,category:'Standard',paymentStatus:'paid',
        notes:null,premium:false,cases:0,attendance:'arrived'}
      vendorAssignments[id]={id,tableId:id,layoutId:'draft',vendorId:name,vendorName:name,vendorCategory:'Standard',
        colorOverride:null,notes:null,paymentStatus:'paid',importSessionId:null}
    }
    localStorage.setItem(key,JSON.stringify({version:1,savedAt:new Date().toISOString(),data:{
      tables,vendors,vendorAssignments,rows:{},sections:{},doors:{},backgroundImages:{},room:null,settings:{...settings,eventName:'December'},
    }}))
  },DEFAULT_SETTINGS)
  const btn=(name:string)=>page.getByRole('button',{name,exact:true})
  await page.addLocatorHandler(btn('Essential only'),()=>btn('Essential only').click())
  await page.goto('/floorplanner/test-workspace')
  await expect(btn('Project').or(btn('Start Editing')).first()).toBeVisible({timeout:35000})
  await page.addLocatorHandler(btn('Start Editing'),()=>btn('Start Editing').click())
  const input='Company Name,Email,Quantity,Move Request\nAce,ace@example.org,1,\nCity,city@example.org,1,Near door\nFresh,fresh@example.org,1,'
  for (const create of [true,false]) {
    await btn('Project').click()
    const title=create?'Create next show':'Sync registrations'
    await page.getByRole('menuitem',{name:new RegExp(title)}).click()
    const dialog=page.getByRole('dialog',{name:title})
    if (create) {
      await dialog.getByLabel('New show name').fill('January')
      await dialog.getByLabel('New show date').fill('2027-01-16')
    }
    await dialog.locator('textarea').fill(input)
    await btn('Match columns').click()
    await btn('Review vendors').click()
    await expect(dialog.getByLabel('Move reason for City')).toHaveValue(create?'Near door':'Prefer west wall')
    if (create) await expect(dialog).toContainText('1 to remove')
    const submit=btn(create?'Create show copy':'Apply sync')
    await expect(submit).toBeDisabled()
    await dialog.getByRole('checkbox',{name:/I checked matches/}).check()
    await submit.click()
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('Staff view',{exact:true})).toBeVisible()
    if (create) {
      await page.getByRole('button',{name:/Move requests 1/}).click()
      await page.getByRole('button',{name:/City.*Near door/}).click()
      await page.getByLabel('Move reason',{exact:true}).fill('Prefer west wall')
    }
    await expect.poll(()=>page.evaluate(()=>{
      const saved=JSON.parse(localStorage.getItem('floorplanner:e2e-floorplanner:layout')!).data
      return [saved.settings.eventName,Object.keys(saved.vendors).length,saved.vendors.City?.moveReason,saved.vendors.Ace?.locked,
        saved.vendorAssignments.t0?.vendorId,saved.vendorAssignments.t2?.vendorId,!!saved.vendorAssignments.t1,!!saved.vendors.Ace?.attendance]
    })).toEqual(['January',3,'Prefer west wall',true,'Ace','City',false,false])
    await page.reload()
    await expect(btn('Project')).toBeVisible()
  }
  await btn('Project').click()
  await page.getByRole('menuitem',{name:/Open saved show/}).click()
  await expect(page.getByRole('dialog',{name:'Open shows'})).toContainText('December')
  await expect(page.getByRole('dialog',{name:'Open shows'})).toContainText('January')
  const original = await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('floorplanner:e2e-floorplanner:'))
    .map(k=>JSON.parse(localStorage.getItem(k)!)).find(r=>r?.data?.settings?.eventName==='December')?.data)
  expect(original.vendors.Blue.attendance).toBe('arrived')
  expect(original.vendorAssignments.t1.vendorId).toBe('Blue')
})
