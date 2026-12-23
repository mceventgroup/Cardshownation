import { expect, test } from '@playwright/test'
import { DEFAULT_SETTINGS } from '../apps/web/floorplanner/lib/defaults'
import { CATEGORY_STYLES } from '../apps/web/floorplanner/lib/inventory-categories'

test('category map opens, includes mixed booths in each filter, exports the legend and previews publicly', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.addInitScript(settings => {
    const names = ['Sports table','Pokemon table','Mixed table','Magic table']
    const items = ['Raw Sports Cards','Raw Pokemon','Graded Pokemon, Graded Sports Cards','Magic the Gathering']
    const vendors = Object.fromEntries(names.map((name,i)=>['v'+i,{
      id:'v'+i,name,tablesNeeded:1,category:null,inventory:items[i],paymentStatus:'unpaid',notes:'private-note',premium:false,cases:0,
    }]))
    const tables = Object.fromEntries([180,330,480,630,900].map((x,i)=>['t'+i,{
      id:'t'+i,roomId:'R1',x,y:180,width:96,height:44,rotation:0,shape:'rectangle',tableNumber:i+1,displayId:String(i+1),label:String(i+1),labelOverridden:false,rowId:null,sectionId:null,order:i,premium:false,
    }]))
    const vendorAssignments=Object.fromEntries(names.map((name,i)=>['a'+i,{
      id:'a'+i,tableId:'t'+i,layoutId:'draft',vendorId:'v'+i,vendorName:name,vendorCategory:null,colorOverride:null,notes:null,paymentStatus:'unpaid',importSessionId:null,
    }]))
    localStorage.setItem('floorplanner:e2e-floorplanner:layout',JSON.stringify({version:1,savedAt:new Date().toISOString(),data:{
      tables,vendors,vendorAssignments,settings,rows:{},sections:{},doors:{},backgroundImages:{},
      room:{segments:[{id:'hall',x:0,y:0,width:1200,height:600}],circles:[],freehandVertices:null},
    }}))
  },DEFAULT_SETTINGS)
  const cookies=page.getByRole('button',{name:'Essential only'})
  await page.addLocatorHandler(cookies,()=>cookies.click(),{times:1})
  await page.goto('/floorplanner/test-workspace')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  await expect.poll(async()=>await button('Start Editing').isVisible()||await button('Project').isVisible()).toBe(true)
  if(await button('Start Editing').isVisible())await button('Start Editing').click()
  await expect(page.getByText('4 assigned',{exact:true})).toBeVisible()
  await button('Vendors').click()
  await button('Category map').click()
  const legend=page.getByLabel('Category map legend')
  await expect(legend).toContainText('Sports (1)')
  await expect(legend).toContainText('Pokémon (1)')
  await expect(legend).toContainText('Mixed (1)')
  await expect(legend).toContainText('Other TCG (1)')
  await expect(legend).toContainText('Open tables (1)')
  await page.getByLabel('Map category',{exact:true}).selectOption('category:pokemon')
  await expect(legend).toContainText('Pokémon (2)')
  await expect(legend).toContainText('Other vendors (2)')
  await expect(button('Vendors')).toHaveAttribute('aria-current','page')
  await expect(button('Category map')).toHaveAttribute('aria-pressed','true')
  await button('Print & share').click()
  await page.getByRole('menuitem', {name:'Preview Category map'}).click()
  const dialog=page.getByRole('dialog',{name:'Print & share'})
  await expect(dialog.getByLabel('What to print or share')).toHaveValue('category')
  await expect(dialog.getByLabel('Export map category')).toHaveValue('category:pokemon')
  const img=dialog.getByRole('img',{name:'Assignment map preview'})
  const svg=decodeURIComponent((await img.getAttribute('src'))!.split(',')[1])
  expect(svg).toContain('Pokémon (2)')
  expect(svg).toContain(CATEGORY_STYLES.pokemon.color)
  expect(svg).not.toContain('private-note')
  await dialog.getByLabel('Export map category').selectOption('category:all')
  await expect.poll(async()=>decodeURIComponent((await img.getAttribute('src'))!.split(',')[1])).toContain('Mixed (1)')
  const download=page.waitForEvent('download')
  await dialog.getByRole('button',{name:'Download PNG'}).click()
  expect((await download).suggestedFilename()).toMatch(/category.*\.png$/)
  await dialog.getByRole('button',{name:'Close print and share'}).click()
  await button('Category map').click()
  await expect(legend).toBeHidden()
  await button('Show desk').click()
  await button('Share & team').click()
  const desk=page.getByRole('complementary',{name:'Show desk'})
  await desk.getByRole('button',{name:'Category map'}).click()
  const map=desk.getByLabel('Vendor floor map')
  const rectangles=map.locator('g > rect')
  await expect(rectangles.nth(0)).toHaveAttribute('fill',CATEGORY_STYLES.sports.color)
  await expect(rectangles.nth(2)).toHaveAttribute('fill',CATEGORY_STYLES.mixed.color)
  await desk.getByLabel('Map category',{exact:true}).selectOption('category:pokemon')
  await expect(rectangles.nth(0)).toHaveAttribute('fill','#e2e8f0')
  await expect(rectangles.nth(2)).toHaveAttribute('fill',CATEGORY_STYLES.pokemon.color)
  await expect(desk.getByRole('status')).toContainText('2 vendors')
  await expect(desk).not.toContainText('private-note')
})
