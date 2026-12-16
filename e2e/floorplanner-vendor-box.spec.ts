import { expect, test } from '@playwright/test'
import { DEFAULT_SETTINGS } from '../apps/web/floorplanner/lib/defaults'

test('vendor box selection clears only the drawn area and Delete never removes tables', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort())
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.addInitScript(settings => {
    const names = ['Inside and outside', 'Inside only', 'Locked']
    const vendors = Object.fromEntries(names.map((name, i) => ['v'+i, {
      id: 'v'+i, name, tablesNeeded: i === 0 ? 2 : 1, category: null,
      paymentStatus: 'unpaid', notes: null, premium: false, cases: 0, locked: i === 2,
    }]))
    const tables = Object.fromEntries([180, 330, 480, 900].map((x, i) => ['t'+i, {
      id: 't'+i, roomId: 'R1', x, y: 180, width: 96, height: 30,
      rotation: 0, shape: 'rectangle', tableNumber: i+1, displayId: String(i+1),
      label: String(i+1), labelOverridden: false, rowId: null, sectionId: null, order: i, premium: false,
    }]))
    const vendorAssignments = Object.fromEntries([0, 1, 2, 0].map((v, i) => ['a'+i, {
      id:'a'+i, tableId:'t'+i, layoutId:'draft', vendorId:'v'+v, vendorName:names[v],
      vendorCategory:null, colorOverride:null, notes:null, paymentStatus:'unpaid', importSessionId:null,
    }]))
    localStorage.setItem('floorplanner:e2e-floorplanner:layout', JSON.stringify({
      version: 1, savedAt: new Date().toISOString(),
      data: { tables, vendors, vendorAssignments, settings, rows: {}, sections: {}, doors: {}, backgroundImages: {},
        room: { segments: [{ id:'hall', x:0, y:0, width:1200, height:600 }], circles:[], freehandVertices:null } },
    }))
  }, { ...DEFAULT_SETTINGS, roomLocked: false })
  const cookies = page.getByRole('button', { name: 'Essential only' })
  await page.addLocatorHandler(cookies, () => cookies.click(), { times: 1 })
  await page.goto('/floorplanner/test-workspace')
  const start = page.getByRole('button', {name:'Start Editing'})
  await expect.poll(async () => await start.isVisible() || await page.getByRole('button', {name:'Project', exact:true}).isVisible()).toBe(true)
  if (await start.isVisible()) await start.click()
  await expect(page.getByText('4 assigned', { exact: true })).toBeVisible()
  const button = (name:string) => page.getByRole('button', {name, exact:true})
  await button('Vendors').click()
  await button('Box select vendors').click()
  const canvas = page.locator('.konvajs-content')
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(1366)
  await button('Fit room').click()
  const box = (await canvas.boundingBox())!
  const scale = Math.min((box.width - 48)/1200, (box.height - 48)/600)
  const x = (n:number) => box.x + (box.width - 1200*scale)/2 + n*scale
  const y = (n:number) => box.y + (box.height - 600*scale)/2 + n*scale
  const draw = async () => {
    await page.mouse.move(x(140), y(140))
    await page.mouse.down()
    await page.mouse.move(x(620), y(260), {steps:10})
    await page.mouse.up()
  }
  await draw()
  const clear = button('Clear selected assignments (2)')
  await expect(clear).toBeEnabled()
  await expect(page.getByText('1 locked — kept')).toBeVisible()
  page.once('dialog', d => d.dismiss())
  await clear.click()
  await expect(page.getByText('4 assigned', { exact:true })).toBeVisible()
  page.once('dialog', d => d.accept())
  await page.keyboard.press('Delete')
  await expect(page.getByText('2 assigned', { exact:true })).toBeVisible()
  await expect(page.getByText('4 total', { exact:true })).toBeVisible()
  await button('Undo').click()
  await expect(page.getByText('4 assigned', { exact:true })).toBeVisible()
  await draw()
  page.once('dialog', d => d.accept())
  await clear.click()
  await expect(page.getByText('2 assigned', { exact:true })).toBeVisible()
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('floorplanner:e2e-floorplanner:layout')!).data)
  await expect.poll(async () => Object.keys((await read()).vendorAssignments).sort()).toEqual(['a2','a3'])
  const data = await read()
  expect(Object.keys(data.vendors).sort()).toEqual(['v0','v1','v2'])
  expect(Object.values(data.tables as Record<string, {x:number}>).map(t => t.x)).toEqual([180,330,480,900])
  expect(data.room.segments[0].x).toBe(0)
})
