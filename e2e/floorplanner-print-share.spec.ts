import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import Papa from 'papaparse'
import { DEFAULT_SETTINGS } from '../apps/web/floorplanner/lib/defaults'

test('print menu downloads the full roster, a separate public directory and files without opening a preview', async ({ page }) => {
  await page.addInitScript(settings => {
    const vendor = { name: 'Bailey Jones', firstName: 'Bailey', lastName: 'Jones', email: 'bailey@example.org',
      category: null, paymentStatus: 'unpaid', notes: 'Private, staff only', premium: false, cases: 0, tablesNeeded: 1 }
    const data = {
      settings: { ...settings, eventName: 'River City Card Show' }, rows: {}, doors: {}, sections: {}, backgroundImages: {},
      room: { segments: [{ id: 'hall', x: 0, y: 0, width: 1200, height: 600 }], circles: [], freehandVertices: null },
      tables: { t1: { id: 't1', roomId: 'R1', x: 210, y: 180, width: 96, height: 44, rotation: 0, shape: 'rectangle',
        tableNumber: 1, displayId: '1', label: '1', labelOverridden: false, rowId: null, sectionId: null, order: 0, premium: false } },
      vendors: {
        v1: { ...vendor, id: 'v1', companyName: 'Cards, Inc.' },
        v2: { ...vendor, id: 'v2', name: 'Pat Gray', firstName: 'Pat', lastName: 'Gray', email: 'pat@example.org', notes: '=1+2' },
      },
      vendorAssignments: { a1: { id: 'a1', tableId: 't1', layoutId: 'draft', vendorId: 'v1', vendorName: 'Cards, Inc.',
        vendorCategory: null, colorOverride: null, notes: null, paymentStatus: 'unpaid', importSessionId: null } },
    }
    localStorage.setItem('floorplanner:e2e-floorplanner:layout', JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data }))
  }, DEFAULT_SETTINGS)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const menu = page.getByRole('menu', { name: 'Print & share' })
  const print = button('Print & share')
  const cookies = button('Essential only')
  await page.addLocatorHandler(cookies, () => cookies.click(), { times: 1 })
  await page.goto('/floorplanner/test-workspace')
  await button('Start Editing').or(print).first().waitFor()
  if (await button('Start Editing').isVisible()) await button('Start Editing').click()
  await print.click()
  await expect(menu).toBeVisible()
  await page.screenshot({ path: 'test-results/print-share-desktop.png' })
  await page.keyboard.press('End')
  await expect(menu.getByRole('menuitem', { name: 'Print case rentals' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(print).toBeFocused()
  await expect(menu).toBeHidden()

  async function download(name: RegExp) {
    await print.click()
    const file = page.waitForEvent('download')
    await menu.getByRole('menuitem', { name }).click()
    await expect(menu).toBeHidden()
    await expect(page.getByRole('dialog', { name: 'Print & share' })).toHaveCount(0)
    return readFile(await (await file).path())
  }
  page.once('dialog', dialog => dialog.accept())
  const staff = await download(/^Vendor CSV/)
  const parsed = Papa.parse(staff.toString(), { header: true, skipEmptyLines: true })
  expect(parsed.errors).toEqual([])
  expect(parsed.data).toEqual([
    expect.objectContaining({ 'First Name': 'Bailey', Company: 'Cards, Inc.', 'Table Number': '1', Notes: 'Private, staff only' }),
    expect.objectContaining({ 'First Name': 'Pat', Company: '', Assigned: '0', Email: 'pat@example.org', Notes: "'=1+2" }),
  ])
  page.once('dialog', dialog => dialog.accept())
  const directory = await download(/^Public directory CSV/)
  expect(Papa.parse(directory.toString(), { skipEmptyLines: true }).data).toEqual([['Public name', 'Table Number'], ['Cards, Inc.', '1']])
  expect((await download(/^Download Floor plan JPG/)).subarray(0, 3).toString('hex')).toBe('ffd8ff')
  expect((await download(/^Download All assignments PDF/)).subarray(0, 5).toString()).toBe('%PDF-')
  await page.setViewportSize({ width: 375, height: 667 })
  await print.click()
  await expect(menu).toBeInViewport({ ratio: 1 })
  expect(await menu.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.screenshot({ path: 'test-results/print-share-phone.png' })
  await menu.getByRole('menuitem', { name: 'Preview Social media image' }).click()
  await expect(page.getByLabel('Headline')).toHaveValue('River City Card Show')
})
