import { expect, test } from "@playwright/test";

async function openEditor(page: import("@playwright/test").Page, url = "/floorplanner/test-workspace") {
  const essentialCookies = page.getByRole("button", { name: "Essential only" });
  // The cookie dialog may hydrate after the editor, including during the first click.
  await page.addLocatorHandler(essentialCookies, () => essentialCookies.click(), { times: 1 });
  await page.goto(url);
  const startButton = page.getByRole("button", { name: "Start Editing" });
  const projectButton = page.getByRole("button", { name: "Project" });
  await expect.poll(async () => await startButton.isVisible() || await projectButton.isVisible(), {
    timeout: 15_000,
  }).toBe(true);
  if (await startButton.isVisible()) await startButton.click();
  await expect(projectButton).toBeVisible();
}

test('show desk shares the editor with the map and stays usable on a phone', async ({ page }) => {
  await openEditor(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const desk = page.getByRole('complementary', { name: 'Show desk' })
  const canvas = page.locator('.konvajs-content')
  await button('Show desk').click()
  await expect(desk).toBeVisible()
  await expect(button('Export vendor CSV')).toBeDisabled()
  await expect.poll(async () => (await canvas.boundingBox())?.x ?? 0)
    .toBeGreaterThanOrEqual((await desk.boundingBox())!.width - 1)
  await button('Check-in').click()
  await expect(desk.getByLabel('Filter bookings')).toBeVisible()
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 680 })
    await expect(button('Show desk')).toBeInViewport({ ratio: 1 })
    await expect(button('Back to map')).toBeInViewport({ ratio: 1 })
    expect(await desk.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    await button('Back to map').click()
    await expect(desk).toBeHidden()
    await expect(canvas).toBeInViewport()
    await button('Show desk').click()
  }
  await button('Tables').click()
  await expect(desk).toBeHidden()
})

test('two tiers on one order import as one booking and a restored venue has no vendors',async({page})=>{
  await openEditor(page)
  const btn=(name:string)=>page.getByRole('button',{name,exact:true})
  await btn('Vendors').click()
  await expect(btn('Export vendor CSV')).toBeDisabled()
  const dialog=page.getByRole('dialog',{name:'Import vendors'})
  await btn('Import vendors').click()
  await dialog.locator('textarea').fill('Order Number,Billing Company,Billing Email,Item Quantity,Table Type\n21,River,river@example.org,1,Premium\n21,River,river@example.org,2,Standard')
  await btn('Match columns').click()
  await btn('Review vendors').click()
  await btn('Split booking from rows 1 and 2').click()
  await expect(dialog.getByLabel('Quantity row 1')).toHaveValue('3')
  await expect(dialog).toContainText('2 standard')
  await dialog.getByRole('checkbox',{name:/I checked/}).check()
  await btn('Apply import').click()
  await expect(dialog).toContainText('1 vendors added')
  await btn('View roster').click()
  await btn('Show desk').click()
  const desk=page.getByRole('complementary',{name:'Show desk'})
  await expect(desk).toContainText('0/1 premium')
  await expect(desk).toContainText('0/2 standard')
  await btn('Files & offline').click()
  await desk.getByPlaceholder('Venue or version name').fill('Empty venue')
  await btn('Save venue template').click()
  page.once('dialog',d=>d.accept())
  await btn('Use template').click()
  await expect(desk).toBeHidden()
  await btn('Vendors').click()
  await btn('Show desk').click()
  await expect(desk).not.toContainText('River')
  await btn('Files & offline').click()
  await expect(desk).toContainText('before restore')
})

test('owner previews a filtered public map, downloads a QR and revokes links and staff',async({page})=>{
  const {DEFAULT_SETTINGS}=await import('../apps/web/floorplanner/lib/defaults')
  const {publicMap}=await import('../apps/web/floorplanner/domain/public-map')
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const desk=page.getByRole('complementary',{name:'Show desk'})
  const actions:string[]=[]
  const key='abc123'
  let live=false,staff=false
  let map:ReturnType<typeof publicMap>|undefined
  await page.addInitScript(settings=>{
    const t={id:'t1',roomId:'R1',tableNumber:1,displayId:'1',label:'1',labelOverridden:false,x:80,y:80,width:96,height:30,
      rotation:0,shape:'rectangle',rowId:null,sectionId:null,order:1,premium:false}
    localStorage.setItem('floorplanner:e2e-floorplanner:layout',JSON.stringify({version:1,savedAt:new Date().toISOString(),data:{
      tables:{t1:t},rows:{},sections:{},vendors:{},vendorAssignments:{},doors:{},backgroundImages:{},settings,room:null,
    }}))
  },DEFAULT_SETTINGS)
  await page.route('**/api/floorplanner/cloud-session',r=>r.fulfill({json:{available:true,authenticated:true}}))
  await page.route('**/api/floorplanner/cloud-layouts',r=>{
    if(r.request().method()==='GET')return r.fulfill({json:{layouts:[]}})
    const body=r.request().postDataJSON()
    map=publicMap(body.data)
    return r.fulfill({json:{layout:{id:'demo',name:body.name,savedAt:new Date().toISOString(),revision:1,tableCount:1,vendorCount:1}}})
  })
  await page.route('**/api/floorplanner/manage',r=>{
    expect(r.request().headers()['x-floorplanner-workspace']).toBe('e2e-floorplanner')
    const {action}=r.request().postDataJSON()
    actions.push(action)
    if(action==='publish')live=true
    if(action==='unpublish')live=false
    if(action==='grant')staff=true
    if(action==='revoke')staff=false
    return r.fulfill({json:{revision:1,key:live?key:null,map:live?map:null,published:live?1:null,
      staff:staff?[{id:'colleague',email:'staff@example.org'}]:[]}})
  })
  await openEditor(page)
  await button('Vendors').click()
  await button('Import vendors').click()
  const modal=page.getByRole('dialog',{name:'Import vendors'})
  await modal.locator('textarea').fill('Company,Email,Table Number,Quantity,Notes\nRiver Cards,secret@example.org,1,1,CONFIDENTIAL')
  await button('Match columns').click()
  await button('Review vendors').click()
  await modal.getByRole('checkbox',{name:/I checked/}).check()
  await button('Apply import').click()
  await button('View roster').click()
  await button('Project').click()
  await page.getByRole('menuitem',{name:/Open saved show/}).click()
  await button('Copy current show to account').click()
  await expect(page.getByRole('dialog',{name:'Open shows'}).getByRole('status')).toContainText('Saved to your account')
  await button('Close saved shows').click()
  await button('Show desk').click()
  await button('Share & team').click()
  await expect(desk).toContainText('Map is private')
  await expect(desk).toContainText('River Cards')
  await expect(desk).not.toContainText('CONFIDENTIAL')
  await expect(desk).not.toContainText('secret@example.org')
  expect(actions).toEqual(['status'])
  await desk.getByLabel('Find vendor or table').fill('different')
  await expect(desk).toContainText('0 vendors')
  await button('Reset').click()
  page.on('dialog',d=>d.accept())
  await desk.getByPlaceholder('Staff account email').fill('staff@example.org')
  await button('Grant access').click()
  await expect(desk).toContainText('staff@example.org')
  await button('Revoke').click()
  await expect(desk).not.toContainText('staff@example.org')
  await button('Publish vendor map').click()
  await expect(desk.getByLabel('Public map QR code').locator('path')).toHaveAttribute('d',/^M/)
  const download=page.waitForEvent('download')
  await desk.getByText('Download QR code').click()
  expect((await download).suggestedFilename()).toBe('vendor-map.svg')
  await desk.getByText('Published directory & assignment links').click()
  await expect(desk.getByRole('link',{name:'Assignment link'})).toHaveAttribute('href',/\/floor-map\/abc123\?vendor=1$/)
  await button('Take down map').click()
  await expect(desk).toContainText('Map is private')
  expect(actions).toEqual(['status','grant','revoke','publish','unpublish'])
})

test('unconfigured public map and unauthenticated management and store requests fail closed',async({request})=>{
  const data={action:'publish',id:'demo',products:'123',revision:1}
  for(const endpoint of ['manage','registrations']){
    const response=await request.post('/api/floorplanner/'+endpoint,{data})
    expect([401,403]).toContain(response.status())
  }
  const missing=await request.get('/floor-map/19ad8ed2-bc30-4897-bde0-42373c242846')
  expect(missing.status()).toBe(404)
})

test('show desk reviews purchases, locks mixed bookings and imports an encrypted offline shift once',async ({page},testInfo)=>{
  const {pathToFileURL}=await import('node:url')
  const {readFile}=await import('node:fs/promises')
  await openEditor(page)
  const btn=(name:string)=>page.getByRole('button',{name,exact:true})
  const dialog=page.getByRole('dialog',{name:'Import vendors'})
  const desk=page.getByRole('complementary',{name:'Show desk'})
  await btn('Vendors').click()
  async function preview(order:string) {
    await btn('Import vendors').click()
    await dialog.locator('textarea').fill('Order Number,Billing Company,Billing Email,Item Quantity,Table Type,Payment Status,Order Date\n'+order)
    await btn('Match columns').click()
    await btn('Review vendors').click()
  }
  async function apply() {
    await dialog.getByRole('checkbox',{name:/I checked/}).check()
    await btn('Apply import').click()
    await btn('View roster').click()
  }
  const first='841,Sunflower Cards,vendor@example.org,1,Standard,partial,2026-07-01'
  const extra='842,Sunflower Cards,vendor@example.org,1,Premium,partial,2026-07-02'
  await preview(first)
  await apply()
  await preview(extra)
  await dialog.getByLabel('Update Sunflower Cards').check()
  await apply()
  await preview(first+'\n'+extra)
  await expect(dialog.getByText('Duplicate skipped')).toHaveCount(2)
  await expect(btn('Apply import')).toBeDisabled()
  await btn('Close import').click()
  await btn('Show desk').click()
  await expect(desk).toContainText('0/1 standard')
  await expect(desk).toContainText('0/1 premium')
  await btn('Lock assignments').click()
  await btn('Edit booking').click()
  await expect(desk.locator('input[name=standard]')).toHaveAttribute('readonly','')
  for(const [field,value] of [['total','200'],['deposit','80'],['cases','2']])await desk.locator('input[name='+field+']').fill(value)
  await btn('Save booking').click()
  await expect(desk).toContainText('$120.00 due')
  await expect(page.getByRole('navigation',{name:'Floor planner tasks'}).getByRole('button',{name:'Show desk'})).toHaveAttribute('aria-current','page')
  await expect(page.getByRole('dialog',{name:'Show desk'})).toHaveCount(0)
  await expect(page.locator('.konvajs-content')).toBeInViewport()
  await desk.getByLabel('Find vendor or table').fill('no matching vendors')
  await expect(desk).toContainText('No matching bookings')
  page.once('dialog',d=>d.accept())
  const csvDownload=page.waitForEvent('download')
  await btn('Export vendor CSV').click()
  const roster=await csvDownload
  expect(roster.suggestedFilename()).toBe('Private-vendor-roster.csv')
  const Papa=(await import('papaparse')).default
  const report=Papa.parse(await readFile(await roster.path(),'utf8'),{header:true,skipEmptyLines:true})
  expect(report.errors).toEqual([])
  expect(report.data).toEqual([expect.objectContaining({
    Company:'Sunflower Cards', Email:'vendor@example.org', Assigned:'0', 'Still needed':'2',
    'Standard requested':'1', 'Premium requested':'1', 'Balance due ($)':'120.00', Locked:'Yes',
  })])
  await btn('Files & offline').click()
  await desk.getByPlaceholder('Venue or version name').fill('Ballroom')
  await btn('Save venue template').click()
  await expect(desk.getByText('Ballroom',{exact:true})).toBeVisible()
  const pass='test-fixture-only'
  await desk.getByLabel('Kit passphrase').fill(pass)
  const ready=page.waitForEvent('download')
  await btn('Download offline kit').click()
  const file=testInfo.outputPath('shift.html')
  await (await ready).saveAs(file)
  const html=await readFile(file,'utf8')
  expect(html).not.toContain('Sunflower Cards')
  expect(html).not.toContain(pass)
  const offline=await page.context().newPage()
  await offline.goto(pathToFileURL(file).href)
  await offline.locator('#pass').fill(pass)
  await offline.locator('#unlock').click()
  await expect(offline.locator('main')).toContainText('Sunflower Cards')
  await offline.locator('select').selectOption('arrived')
  await offline.getByLabel('Total cash').fill('120')
  await offline.getByLabel('Picked up').fill('2')
  await offline.getByLabel('Returned').fill('1')
  const received=offline.waitForEvent('download')
  await offline.locator('#save').click()
  const log=testInfo.outputPath('shift.json')
  await (await received).saveAs(log)
  expect(await readFile(log,'utf8')).not.toContain('Sunflower Cards')
  await offline.close()
  page.once('dialog',dialog=>dialog.accept())
  for(const expected of ['Log applied','already imported']){
    await desk.getByLabel('Kit passphrase').fill(pass)
    await desk.locator('input[type=file]').setInputFiles(log)
    await expect(desk.getByRole('status')).toContainText(expected)
  }
  await btn('Check-in').click()
  await expect(desk.getByLabel('Attendance for Sunflower Cards')).toHaveValue('arrived')
  await expect(desk).toContainText('$0.00 due')
  await expect(desk).toContainText('2 picked up')
  await expect(desk).toContainText('1 back')
})

test('temporary workspace discards device drafts and versions on reload',async({page})=>{
  const url='/floorplanner/test-workspace?shared=1'
  await openEditor(page,url)
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const desk=page.getByRole('complementary',{name:'Show desk'})
  await button('Vendors').click()
  await button('Import vendors').click()
  const modal=page.getByRole('dialog',{name:'Import vendors'})
  await modal.locator('textarea').fill('Company,Email,Quantity\nTemporaryCo,t@example.org,1')
  await button('Match columns').click()
  await button('Review vendors').click()
  await modal.getByRole('checkbox',{name:/I checked/}).check()
  await button('Apply import').click()
  await button('View roster').click()
  await button('Show desk').click()
  await expect(desk).toContainText('TemporaryCo')
  await button('Files & offline').click()
  await desk.getByPlaceholder('Venue or version name').fill('Private test')
  await button('Save recovery point').click()
  await expect(desk).toContainText('Private test')
  await button('Back to map').click()
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('TemporaryCo')
  await openEditor(page,url)
  await button('Vendors').click()
  await button('Show desk').click()
  await expect(desk).not.toContainText('TemporaryCo')
  await button('Files & offline').click()
  await expect(desk).not.toContainText('Private test')
})

async function seedNumberingGrid(page: import("@playwright/test").Page, size: number) {
  const { DEFAULT_SETTINGS } = await import('../apps/web/floorplanner/lib/defaults');
  await page.addInitScript(({ settings, size }) => {
    const key = 'floorplanner:e2e-floorplanner:layout';
    if (localStorage.getItem(key)) return;
    const tables = Object.fromEntries(Array.from({ length: size * size }, (_, index) => [`t${index}`, {
      id: `t${index}`, x: 50 + index % size * 100, y: 50 + Math.floor(index / size) * 100,
      width: 20, height: 20, rotation: 0, shape: 'rectangle', roomId: 'R1', tableNumber: index + 1,
      displayId: String(index + 1), label: String(index + 1), labelOverridden: false, rowId: null,
      sectionId: 'a', order: index, premium: false,
    }]));
    localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data: {
      tables, rows: {}, sections: { a: { id: 'a', name: 'Section A', color: '#22c55e', order: 0 } },
      vendors: {}, vendorAssignments: {}, doors: {}, backgroundImages: {}, settings, room: null,
    } }));
  }, { settings: DEFAULT_SETTINGS, size });
}

test('perimeter and snake routes preview separately and persist after applying', async ({ page }) => {
  await seedNumberingGrid(page, 5);
  const openZones = async () => {
    await openEditor(page);
    await page.getByRole('button', { name: 'Venue', exact: true }).click();
    await page.getByRole('button', { name: 'Zones', exact: true }).click();
  };
  await openZones();
  const direction = page.getByRole('combobox', { name: 'Numbering Direction' });
  await direction.selectOption('perimeter-snake');
  await page.getByRole('button', { name: 'Preview All Sections' }).click();
  const labels = page.getByRole('img', { name: 'Proposed table numbering path' }).locator('text');
  await expect(labels.nth(6)).toHaveText('A17');
  await expect(labels.nth(13)).toHaveText('A20');
  await expect(labels.nth(11)).toHaveText('A22');
  await page.getByLabel('Preview direction').selectOption('snake');
  await expect(page.getByLabel('Starting table')).toBeDisabled();
  await expect(labels.nth(6)).toHaveText('A09');
  await page.getByLabel('Preview direction').selectOption('perimeter-snake');
  await page.getByRole('button', { name: 'Apply numbering' }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('floorplanner:e2e-floorplanner:layout')!).data.tables.t13.displayId)).toBe('A20');
  await openZones();
  await expect(direction).toHaveValue('perimeter-snake');
  await expect(page.getByLabel('Saved numbering for Section A')).toContainText('Perimeter + snake rows');
});

test('section numbering follows inward rings and keeps the chosen direction after reassignment and reload', async ({ page }) => {
  await seedNumberingGrid(page, 3);
  const savedLabels = () => page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('floorplanner:e2e-floorplanner:layout')!).data;
    return Array.from({ length: 9 }, (_, index) => data.tables[`t${index}`].displayId);
  });
  await openEditor(page);
  await page.getByRole('button', { name: 'Venue', exact: true }).click();
  await page.getByRole('button', { name: 'Zones', exact: true }).click();
  await page.getByRole('button', { name: 'Preview All Sections', exact: true }).click();
  await expect(page.getByRole('img', { name: 'Proposed table numbering path' })).toBeVisible();
  await expect.poll(savedLabels).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  await page.getByRole('combobox', { name: 'Starting table', exact: true }).selectOption('t2');
  await expect(page.getByRole('combobox', { name: 'Starting table', exact: true }).locator('option[value="t4"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(savedLabels).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
  await page.getByRole('button', { name: 'Preview All Sections', exact: true }).click();
  await page.getByRole('combobox', { name: 'Starting table', exact: true }).selectOption('t2');
  await page.screenshot({ path: 'test-results/numbering-preview.png' });
  await page.getByRole('button', { name: 'Apply numbering', exact: true }).click();
  await expect.poll(savedLabels).toEqual(['A07', 'A08', 'A01', 'A06', 'A09', 'A02', 'A05', 'A04', 'A03']);
  await expect(page.getByLabel('Saved numbering for Section A')).toContainText('Start: A01');
  await page.getByRole('combobox', { name: 'Numbering Direction' }).selectOption('ccw');
  await page.getByRole('button', { name: 'Preview All Sections', exact: true }).click();
  await page.getByRole('combobox', { name: 'Starting table', exact: true }).selectOption('');
  await page.getByRole('button', { name: 'Apply numbering', exact: true }).click();
  const ccw = ['A01', 'A08', 'A07', 'A02', 'A09', 'A06', 'A03', 'A04', 'A05'];
  await expect.poll(savedLabels).toEqual(ccw);
  await page.getByRole('button', { name: '+ New Section', exact: true }).click();
  await page.getByRole('button', { name: /^Section A\s*\(9\)$/ }).click();
  await page.getByRole('button', { name: /^Section B\s*\(0\)$/ }).first().click();
  await expect.poll(savedLabels).toEqual(ccw.map(label => label.replace('A', 'B')));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(savedLabels).toEqual(ccw);
  await openEditor(page);
  await page.getByRole('button', { name: 'Venue', exact: true }).click();
  await page.getByRole('button', { name: 'Zones', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Numbering Direction' })).toHaveValue('ccw');
  await expect.poll(savedLabels).toEqual(ccw);
  await expect(page.getByLabel('Saved numbering for Section A')).toContainText('Counter clockwise');
  await page.getByRole('checkbox', { name: /Lock table numbers/ }).check();
  await page.getByRole('button', { name: /^Section A\s*\(9\)$/ }).click();
  await page.getByRole('button', { name: /^Section B\s*\(0\)$/ }).first().click();
  await expect.poll(savedLabels).toEqual(ccw);
  await page.getByRole('button', { name: 'Preview All Sections', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Apply numbering', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('floorplanner:e2e-floorplanner:layout')!).data.settings.numberingLocked)).toBe(true);
  await openEditor(page);
  await page.getByRole('button', { name: 'Venue', exact: true }).click();
  await page.getByRole('button', { name: 'Zones', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Lock table numbers/ })).toBeChecked();
  await expect.poll(savedLabels).toEqual(ccw);
});

test("floor planner project and vendor workflows stay understandable", async ({ page }) => {
  await openEditor(page);

  await expect(page.getByText("Saved on this device", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Project", exact: true }).click();
  await page.getByRole("menuitem", { name: /Open saved show/ }).click();

  const projects = page.getByRole("dialog", { name: "Open shows" });
  await expect(projects.getByRole("textbox", { name: "Search saved shows" })).toBeVisible();
  await expect(projects.getByText(/Device copies stay in this browser for your signed-in workspace\. On shared computers/)).toBeVisible();
  await projects.getByRole("button", { name: "Close saved shows" }).click();

  await page.getByRole("button", { name: "Vendors", exact: true }).click();
  await page.getByText('Add vendor', { exact: true }).click();
  await page.getByRole("textbox", { name: "Vendor name" }).fill("River City Cards");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByText("River City Cards", { exact: true }).click();

  await expect(page.getByText("Assigning: River City Cards")).toBeVisible();
  await expect(page.getByRole("button", { name: "Assign selection (0)" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Auto-assign open booths" })).toBeVisible();
  await page.getByRole("button", { name: "Tables", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select", exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole("button", { name: "Vendors", exact: true }).click();
  await expect(page.getByText("Assigning: River City Cards")).toBeHidden();
});

test('inventory filters combine with premium and a vacant table accepts a tier mismatch without a prompt', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  const { DEFAULT_SETTINGS } = await import('../apps/web/floorplanner/lib/defaults');
  await page.addInitScript(settings => {
    const vendors = Object.fromEntries([
      ['alpha', 'Raw Pokemon, Graded Pokémon'], ['beta', 'Graded Sports Cards'], ['mixed', 'Pokémon, Sports Memorabilia'],
    ].map(([id, inventory]) => [id, { id, name: id, inventory, tablesNeeded: 1, premium: id !== 'alpha',
      category: null, paymentStatus: 'unknown', notes: null, cases: 0 }]));
    const t = { id:'t', roomId:'R1', tableNumber:1, displayId:'1', label:'1', labelOverridden:false,
      x:80, y:80, width:96, height:30, rotation:0, shape:'rectangle', rowId:null, sectionId:null, order:1, premium:false };
    localStorage.setItem('floorplanner:e2e-floorplanner:layout', JSON.stringify({version:1, savedAt:new Date().toISOString(),
      data:{tables:{t}, rows:{}, sections:{}, vendors, vendorAssignments:{}, doors:{}, backgroundImages:{}, settings, room:null}}));
  }, DEFAULT_SETTINGS);
  await openEditor(page);
  await page.getByRole('button', {name:'Vendors', exact:true}).click();
  const panel = page.getByLabel('Vendor assignment panel', {exact:true});
  const results = panel.getByLabel('Vendor results').getByRole('button');
  await panel.getByRole('checkbox', {name:'Pokémon'}).check();
  await expect(results).toHaveCount(2);
  await panel.getByRole('checkbox', {name:'Premium only'}).check();
  await expect(results).toHaveCount(1);
  await expect(results).toContainText('Pokémon, Sports Memorabilia');
  await panel.getByRole('checkbox', {name:'Sports'}).check();
  await expect(results).toHaveCount(2);
  await panel.getByRole('checkbox', {name:'Pokémon'}).uncheck();
  await panel.getByRole('button', {name:'Full roster'}).click();
  const dialog = page.getByRole('dialog', {name:'Full vendor roster'});
  await expect(dialog.getByRole('checkbox', {name:'Sports', exact:true})).toBeChecked();
  await dialog.getByRole('button', {name:'Back to map'}).click();
  await results.filter({hasText:'Graded Sports Cards'}).click();
  const prompts: string[] = [];
  page.on('dialog', async d => { prompts.push(d.message()); await d.dismiss(); });
  await page.keyboard.press('0');
  const canvas = page.locator('.konvajs-content');
  await canvas.click();
  await expect(page.getByText(/Assigned.*Standard table for premium/)).toBeVisible();
  await expect(results.filter({hasText:'Graded Sports Cards'})).toContainText('1/1 assigned');
  await expect(page.getByText('Graded Sports Cards', {exact:true}).last()).toBeVisible();
  await page.getByRole('button', {name:'Undo', exact:true}).click();
  await expect(results.filter({hasText:'Graded Sports Cards'})).toContainText('0/1 assigned');
  expect(prompts).toEqual([]);
});

test('reviewing an assigned vendor highlights separated tables without changing bookings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 920 });
  const { DEFAULT_SETTINGS } = await import('../apps/web/floorplanner/lib/defaults');
  await page.addInitScript(settings => {
    const vendors = Object.fromEntries(['River', 'Hill'].map((name, i) => [name, {
      id: name, name, tablesNeeded: i ? 1 : 2, premium: false, category: null, paymentStatus: 'unknown', notes: null, cases: 0,
    }]));
    const tables = Object.fromEntries(Array.from({ length: 5 }, (_, i) => ['t' + i, {
      id:'t' + i, roomId:'R1', tableNumber:i+1, displayId:String(i+1), label:String(i+1), labelOverridden:false,
      x:80+i*120, y:80, width:96, height:30, rotation:0, shape:'rectangle', rowId:null, sectionId:null, order:i, premium:false,
    }]));
    const vendorAssignments = Object.fromEntries(['River','Hill','River'].map((name,i) => ['a'+i,{
      id:'a'+i, tableId:'t'+i, layoutId:'draft', vendorId:name, vendorName:name, vendorCategory:null,
      colorOverride:null, notes:null, paymentStatus:'unknown', importSessionId:null,
    }]));
    localStorage.setItem('floorplanner:e2e-floorplanner:layout', JSON.stringify({version:1, savedAt:new Date().toISOString(),
      data:{tables, rows:{}, sections:{}, vendors, vendorAssignments, doors:{}, backgroundImages:{}, settings, room:null}}));
  }, DEFAULT_SETTINGS);
  await openEditor(page);
  const button = (name: string) => page.getByRole('button', {name, exact:true});
  await button('Vendors').click();
  const vendors = page.getByLabel('Vendor results');
  const river = vendors.getByRole('button', {name:/River/});
  const dialogs: string[] = [];
  page.on('dialog', async d => { dialogs.push(d.message()); await d.dismiss(); });
  await river.click();
  const highlighted = page.getByText(/River.*2 highlighted.*1, 3/);
  await expect(highlighted).toBeVisible();
  await expect(button('Edit assignments')).toBeVisible();
  const canvas = page.locator('.konvajs-content');
  // Count yellow table interiors along a horizontal line through this fixture.
  const highlightedRuns = () => canvas.locator('canvas').evaluateAll(nodes => nodes.reduce((total, node) => {
    const el = node as HTMLCanvasElement;
    const context = el.getContext('2d')!;
    const line = context.getImageData(0, Math.floor(el.height/2), el.width, 1).data;
    let count = 0, last = -100;
    for (let i = 0; i < line.length; i += 4) {
      if (line[i] === 253 && line[i+1] === 224 && line[i+2] === 71) {
        if (i / 4 - last > 32) count++;
        last = i / 4;
      }
    }
    return total + count;
  }, 0));
  await expect.poll(highlightedRuns).toBe(2);
  await canvas.click();
  await expect(river).toContainText('2/2 assigned');
  expect(dialogs).toEqual([]);
  await vendors.getByRole('button', {name:/Hill/}).click();
  await expect.poll(highlightedRuns).toBe(1);
  await button('Done').click();
  await expect.poll(highlightedRuns).toBe(0);
  await button('Full roster').click();
  await button('Show tables for River').click();
  await expect(highlighted).toBeVisible();
  await button('Edit assignments').click();
  await expect(highlighted).toBeHidden();
  await expect(button('Show tables')).toBeVisible();
  await button('Show tables').click();
  await page.keyboard.press('Escape');
  await expect.poll(highlightedRuns).toBe(0);
});

test('vendor sidebar preserves filters and sorting while the map stays full height', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { DEFAULT_SETTINGS } = await import('../apps/web/floorplanner/lib/defaults');
  await page.addInitScript(settings => {
    const vendors = Object.fromEntries([
      ['alpha', 'Alpha Cards', 2, false], ['beta', 'Beta Cards', 3, true],
      ['gamma', 'Gamma Cards', 1, false], ['delta', 'Delta Cards', 1, true], ['echo', 'Echo Cards', 1, false],
    ].map(([id, name, tablesNeeded, premium]) => [id, { id, name, tablesNeeded, premium, category: null, paymentStatus: 'unknown', notes: null, cases: 0 }]));
    const tables = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`t${i}`, {
      id: `t${i}`, x: 100 + i % 4 * 100, y: 100 + Math.floor(i / 4) * 100, width: 72, height: 30,
      rotation: 0, shape: 'rectangle', roomId: 'R1', tableNumber: i + 1, displayId: `B${i + 1}`, label: `B${i + 1}`,
      labelOverridden: false, rowId: null, sectionId: null, order: i, premium: i < 3 || i === 6,
    }]));
    const vendorAssignments = Object.fromEntries(['beta', 'gamma', 'echo', 'echo'].map((id, i) => [`a${i}`, {
      id: `a${i}`, tableId: `t${[0, 3, 7, 8][i]}`, layoutId: 'draft', vendorId: id, vendorName: vendors[id].name,
      vendorCategory: null, colorOverride: null, notes: null, paymentStatus: 'unknown', importSessionId: null,
    }]));
    localStorage.setItem('floorplanner:e2e-floorplanner:layout', JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data: {
      tables, rows: {}, sections: {}, vendors, vendorAssignments, doors: {}, backgroundImages: {}, settings, room: null,
    } }));
  }, DEFAULT_SETTINGS);
  await openEditor(page);
  const canvas = page.locator('.konvajs-content');
  const originalHeight = (await canvas.boundingBox())!.height;
  await page.getByRole('button', { name: 'Vendors', exact: true }).click();
  await expect.poll(async () => (await canvas.boundingBox())!.height).toBe(originalHeight);
  const panel = page.getByLabel('Vendor assignment panel', { exact: true });
  const results = panel.getByLabel('Vendor results', { exact: true });
  await expect(panel.getByRole('button', { name: 'All 5', exact: true })).toBeVisible();
  await panel.getByRole('button', { name: 'Open 3', exact: true }).click();
  await expect(results.getByRole('button')).toHaveCount(3);
  await panel.getByRole('button', { name: 'Partial 1', exact: true }).click();
  await expect(results.getByRole('button')).toHaveCount(1);
  await expect(results.getByRole('button')).toContainText('Beta Cards');
  await panel.getByRole('button', { name: 'Assigned 2', exact: true }).click();
  await expect(results.getByRole('button')).toHaveCount(2);
  await panel.getByRole('button', { name: 'Open 3', exact: true }).click();
  await panel.getByRole('checkbox', { name: 'Premium only' }).check();
  await panel.getByRole('combobox', { name: 'Sort vendors' }).selectOption('need:desc');
  await expect(results.getByRole('button').first()).toContainText('Beta Cards');
  await expect(results.getByRole('button')).toHaveCount(2);
  await results.getByRole('button').first().click();
  const originalWidth = (await canvas.boundingBox())!.width;
  await page.getByRole('button', { name: 'Focus map', exact: true }).click();
  await expect(panel).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Vendor to assign', exact: true })).toHaveValue('beta');
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(originalWidth);
  await page.getByRole('button', { name: 'Show vendor filters' }).click();
  await expect(panel.getByRole('button', { name: 'Open 2', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('checkbox', { name: 'Premium only' })).toBeChecked();
  await expect(panel.getByRole('combobox', { name: 'Sort vendors' })).toHaveValue('need:desc');
  await panel.getByRole('button', { name: 'Full roster' }).click();
  const dialog = page.getByRole('dialog', { name: 'Full vendor roster' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Select vendor Beta Cards' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Back to map' }).click();
  await page.getByRole('button', { name: 'Tables', exact: true }).click();
  await page.getByRole('button', { name: 'Vendors', exact: true }).click();
  await expect(panel.getByRole('combobox', { name: 'Sort vendors' })).toHaveValue('need:desc');
  await panel.getByRole('textbox', { name: 'Search vendors' }).fill('Beta');
  await expect(results.getByRole('button')).toHaveCount(1);
  await panel.getByRole('textbox', { name: 'Search vendors' }).fill('');
  await panel.getByRole('checkbox', { name: 'Premium only' }).uncheck();
  page.once('dialog', dialog => dialog.accept());
  await panel.getByRole('button', { name: 'Auto-assign open booths' }).click();
  await expect(panel.getByRole('button', { name: 'Open 0', exact: true })).toBeVisible();
  await expect(results).toContainText('No vendors match');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Open 3', exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/vendor-sidebar.png' });
});

test('shortcuts open beside Review and keep the current tool and room lock intact', async ({ page }) => {
  await openEditor(page);
  const tasks = page.getByRole('navigation', { name: 'Floor planner tasks' });
  const shortcuts = tasks.getByRole('button', { name: 'Keyboard shortcuts' });
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  const lock = page.getByRole('button', { name: 'Lock room' });
  await page.getByRole('button', { name: 'Add table', exact: true }).click();
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const review = (await tasks.getByRole('button', { name: 'Review' }).boundingBox())!;
    const button = (await shortcuts.boundingBox())!;
    expect(button.x).toBeCloseTo(review.x + review.width);
    expect(button.y).toBe(review.y);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    await shortcuts.click();
    await expect(dialog.getByText('Lock or unlock room dragging')).toBeVisible();
    expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press('l');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(shortcuts).toBeFocused();
    await expect(lock).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'Add table', exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await page.keyboard.press('?');
  await dialog.getByRole('button', { name: 'Planner guide' }).click();
  await page.getByRole('dialog', { name: 'Planner guide' }).getByRole('button', { name: 'Close' }).click();
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Hall');
  await page.keyboard.press('l');
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
});

test('room lock follows left-hand panels, undo, redo and reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openEditor(page);
  const lock = page.getByRole('button', { name: 'Lock room' });
  const checkbox = page.getByRole('checkbox', { name: 'Lock room' });
  const panel = page.getByRole('complementary');
  const canvas = page.locator('.konvajs-content');
  await lock.click();
  await expect(lock).toHaveText('Room locked');
  for (const name of ['Vendors', 'Review', 'Venue']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(panel).toBeVisible();
    expect((await panel.boundingBox())!.x).toBe(0);
    await expect.poll(async () => (await canvas.boundingBox())?.x).toBe((await panel.boundingBox())!.width);
    await expect(lock).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(checkbox).toBeChecked();
  await checkbox.uncheck();
  await expect(lock).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Control+z');
  await expect(checkbox).toBeChecked();
  await page.keyboard.press('Control+Shift+Z');
  await expect(checkbox).not.toBeChecked();
  await page.keyboard.press('l');
  await expect(checkbox).toBeChecked();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved on this device', { exact: true }).first()).toBeVisible();
  await openEditor(page);
  await expect(lock).toHaveAttribute('aria-pressed', 'true');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.getByRole('button', { name: 'Vendors', exact: true }).click();
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())!.x).toBe(0);
  await page.getByRole('button', { name: 'Close panel' }).click();
  await expect(panel).toBeHidden();
});

test('task tabs and canvas tools stay pinned while scrolling to the footer', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: 'Venue', exact: true }).click();
  const tasks = page.getByRole('navigation', { name: 'Floor planner tasks' });
  const tools = page.getByRole('toolbar', { name: 'Canvas navigation' });
  const project = page.getByRole('button', { name: 'Project', exact: true });
  for (const width of [1916, 390]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const controls = [project, tasks, tools];
    const positions = await Promise.all(controls.map(control => control.boundingBox()));
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(page.getByRole('navigation', { name: 'Legal and support links' })).toBeInViewport();
    for (const [index, control] of controls.entries()) {
      expect((await control.boundingBox())!.y).toBe(positions[index]!.y);
    }
    await project.click();
    await expect(page.getByRole('menuitem', { name: /Open saved show/ })).toBeInViewport();
    await page.keyboard.press('Escape');
    await tools.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('complementary', { name: 'Settings' })).toBeVisible();
    const closePanel = page.getByRole('button', { name: 'Close panel' });
    const toolRow = (await tools.boundingBox())!;
    await expect.poll(async () => (await closePanel.boundingBox())!.y).toBeGreaterThanOrEqual(toolRow.y + toolRow.height);
    await closePanel.click();
    await tools.getByRole('button', { name: 'Room', exact: true }).click();
  }
});

test("phone keeps tabs and placement tools visible with a dismissible inspector", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openEditor(page);
  const canvas = page.locator('.konvajs-content');
  await expect(page.getByRole("button", { name: "Add row", exact: true })).toBeVisible();
  await expect(page.getByRole("complementary")).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole("button", { name: "Venue", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Room" })).toBeVisible();
  await page.getByRole("button", { name: "Close panel" }).click();
  await expect(page.getByRole("complementary")).toBeHidden();
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(390);
  await page.getByRole('button', { name: 'More floor planner options' }).click();
  await page.getByRole('menuitem', { name: 'Presentation view' }).click();
  await page.getByRole('button', { name: 'Show tools', exact: true }).click();
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(390);
  await page.getByRole('button', { name: 'Back to editor' }).click();
  await expect(page.getByRole('button', { name: 'Tables', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('placement is single-use unless repeated and a task switch cancels it', async ({ page }) => {
  await openEditor(page);
  const canvas = page.locator('.konvajs-content');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(page.viewportSize()!.width);
  await button('Add table').click();
  await canvas.click({ position: { x: 200, y: 180 } });
  await expect(button('Select')).toHaveAttribute('aria-pressed', 'true');
  await expect(button('Edit table')).toBeVisible();
  await canvas.click({ position: { x: 370, y: 180 } });
  await expect(page.getByText('1 total', { exact: true })).toBeVisible();
  await button('Add row').click();
  await page.getByRole('spinbutton', { name: 'Tables', exact: true }).fill('3');
  await page.getByRole('checkbox', { name: 'Repeat' }).check();
  await canvas.click({ position: { x: 200, y: 260 } });
  await canvas.click({ position: { x: 200, y: 340 } });
  await expect(page.getByText('7 total', { exact: true })).toBeVisible();
  await expect(button('Add row')).toHaveAttribute('aria-pressed', 'true');
  await button('Vendors').click();
  await expect(button('Select')).toHaveAttribute('aria-pressed', 'true');
  await canvas.click({ position: { x: 200, y: 440 } });
  await expect(page.getByText('7 total', { exact: true })).toBeVisible();
  await page.keyboard.press('r');
  await expect(button('Tables')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('checkbox', { name: 'Repeat' })).not.toBeChecked();
  await button('Add row').click();
  await expect(button('Select')).toHaveAttribute('aria-pressed', 'true');
  await button('Undo').click();
  await expect(page.getByText('4 total', { exact: true })).toBeVisible();
});

test("navigation switches cleanly between moving the view and placing tables", async ({ page }) => {
  await openEditor(page);
  const navigation = page.getByRole("toolbar", { name: "Canvas navigation" });
  await expect(navigation).toBeVisible();
  await navigation.getByRole("button", { name: "Hand", exact: true }).click();
  await expect(navigation.getByRole("button", { name: "Hand", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Add table/ }).click();
  await expect(navigation.getByRole("button", { name: "Hand", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("Click the floor to add a table. Esc to cancel.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(navigation.getByRole("button", { name: "Select", exact: true })).toHaveAttribute("aria-pressed", "true");
  const initialZoom = await page.getByTestId("canvas-zoom").textContent();
  await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(page.getByTestId("canvas-zoom")).not.toHaveText(initialZoom!);
  await page.getByRole("button", { name: "Fit room", exact: true }).click();
  await page.keyboard.press("h");
  await expect(navigation.getByRole("button", { name: "Hand", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(navigation.getByRole("button", { name: "Hand", exact: true })).toHaveAttribute("aria-pressed", "false");
});


test("vertical rows place the requested count and measurements survive reload", async ({ page }) => {
  await openEditor(page);
  await page.getByRole('button', { name: /^Add row/ }).click();
  await page.getByRole('spinbutton', { name: 'Tables', exact: true }).fill('10');
  await page.getByRole('combobox', { name: 'Orientation', exact: true }).selectOption('vertical');
  const canvas = page.locator('.konvajs-content');
  await canvas.click({ position: { x: 400, y: 200 } });
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('menuitem', { name: /Download backup/ }).click();
  const download = await downloadPromise;
  const { readFile } = await import('node:fs/promises');
  const payload = JSON.parse(await readFile((await download.path())!, 'utf8'));
  const tables = Object.values(payload.data.tables) as Array<{ x: number; y: number; displayId: string }>;
  expect(tables).toHaveLength(10);
  expect(new Set(tables.map(table => table.x)).size).toBe(1);
  expect(new Set(tables.map(table => table.y)).size).toBe(10);
  expect(tables.every(table => /^\d+$/.test(table.displayId))).toBe(true);
  await page.getByRole('button', { name: /^Measure/ }).click();
  await page.getByRole('spinbutton', { name: /Exact distance/ }).fill('20');
  await canvas.click({ position: { x: 200, y: 250 } });
  await canvas.click({ position: { x: 200, y: 450 } });
  await expect(page.getByText('Mark 1: 20′', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByText('Mark 1: 20′', { exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByText('Mark 1: 20′', { exact: true })).toBeVisible();
  // Wait for the debounced local save before navigating.
  await expect.poll(() => page.evaluate(() => {
    const layout = JSON.parse(localStorage.getItem('floorplanner:e2e-floorplanner:layout') ?? '{}');
    return Object.keys(layout.data?.measurements ?? {}).length;
  })).toBe(1);
  await page.reload();
  const start = page.getByRole('button', { name: 'Start Editing' });
  await start.click();
  await page.getByRole('button', { name: /^Measure/ }).click();
  await expect(page.getByText('Mark 1: 20′', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Fit room', exact: true }).click();
  await page.screenshot({ path: 'test-results/floorplanner-measurements.png' });
  await page.getByRole('button', { name: 'Print & share', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Preview Floor plan' }).click();
  const imageDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PNG' }).click();
  await (await imageDownload).saveAs('test-results/floorplanner-measurements-export.png');
  await page.getByRole('button', { name: 'Close print and share' }).click();
  await page.getByRole('button', { name: 'Remove measurement 1' }).click();
  await expect(page.getByText('Mark 1: 20′', { exact: true })).toBeHidden();
});


test('large shows refit when panels change and keep manual zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const { DEFAULT_SETTINGS } = await import('../apps/web/floorplanner/lib/defaults');
  await page.addInitScript((settings) => {
    const tables = Object.fromEntries(Array.from({ length: 150 }, (_, i) => ['t'+i, {
      id: 't'+i, roomId: 'R1', x: 96 + (i % 18) * 108, y: 96 + Math.floor(i / 18) * 120,
      width: 96, height: 30, rotation: 0, shape: 'rectangle', tableNumber: i+1, displayId: String(i+1),
      label: String(i+1), labelOverridden: false, rowId: null, sectionId: null, order: i, premium: false,
    }]));
    localStorage.setItem('floorplanner:e2e-floorplanner:layout', JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data: {
      tables, rows: {}, sections: {}, vendors: {}, vendorAssignments: {}, doors: {}, backgroundImages: {},
      settings, room: { segments: [{ id: 'hall', x: 0, y: 0, width: 2160, height: 1224 }], circles: [], freehandVertices: null },
    } }));
  }, DEFAULT_SETTINGS);
  await openEditor(page);
  const canvas = page.locator('.konvajs-content');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  const zoom = async () => parseInt((await page.getByTestId('canvas-zoom').innerText()), 10);
  await expect(page.getByText('150 total', { exact: true })).toBeVisible();
  await expect.poll(async () => (await canvas.boundingBox())?.width).toBe(1366);
  await expect.poll(async () => (await canvas.boundingBox())?.height).toBeGreaterThan(600);
  await click('Fit room');
  const fitted = await zoom();
  expect(fitted).toBeGreaterThan(42);
  await click('Vendors');
  await expect.poll(zoom).toBeLessThan(fitted);
  await click('Focus map');
  await expect.poll(zoom).toBe(fitted);
  await click('Zoom in');
  const manual = await zoom();
  await click('Venue');
  await expect(page.getByRole('complementary', { name: 'Room' })).toBeVisible();
  await expect.poll(async () => (await canvas.boundingBox())!.width).toBeLessThan(1366);
  expect(await zoom()).toBe(manual);
  await click('Tables');
  await click('Add row');
  await page.getByRole('spinbutton', { name: 'Tables', exact: true }).fill('80');
  await canvas.click({ position: { x: 500, y: 500 } });
  await expect(page.getByText(/This full row will not fit/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add row', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await click('Cancel');
  await expect(page.getByText('150 total', { exact: true })).toBeVisible();
});

test('a vertical row near the bottom wall shifts to fit without losing tables', async ({ page }) => {
  const { DEFAULT_SETTINGS } = await import('../apps/web/floorplanner/lib/defaults');
  await page.addInitScript((settings) => {
    localStorage.setItem('floorplanner:e2e-floorplanner:layout', JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data: {
      tables: {}, rows: {}, sections: {}, vendors: {}, vendorAssignments: {}, doors: {}, backgroundImages: {},
      settings, room: { segments: [{ id: 'hall', x: 0, y: 0, width: 1200, height: 1200 }], circles: [], freehandVertices: null },
    } }));
  }, DEFAULT_SETTINGS);
  await openEditor(page);
  await page.getByRole('button', { name: /^Add row/ }).click();
  await page.getByRole('spinbutton', { name: 'Tables', exact: true }).fill('10');
  await page.getByRole('combobox', { name: 'Orientation', exact: true }).selectOption('vertical');
  await page.locator('.konvajs-content').click({ position: { x: 400, y: 450 } });
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('menuitem', { name: /Download backup/ }).click();
  const { readFile } = await import('node:fs/promises');
  const payload = JSON.parse(await readFile((await (await downloaded).path())!, 'utf8'));
  const tables = Object.values(payload.data.tables) as Array<{ y: number; height: number }>;
  expect(tables).toHaveLength(10);
  expect(Math.min(...tables.map(table => table.y))).toBeGreaterThanOrEqual(39);
  expect(Math.max(...tables.map(table => table.y + table.height))).toBeLessThanOrEqual(1161);
});


test('Save updates one show and New show preserves the previous plan', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Saturday Show');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('menuitem', { name: /Open saved show/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Open shows' });
  await expect(dialog.getByText('Saturday Show', { exact: true })).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Close saved shows' }).click();
  await page.getByRole('button', { name: /^Add table/ }).click();
  await page.locator('.konvajs-content').click({ position: { x: 400, y: 250 } });
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('menuitem', { name: /^New show/ }).click();
  await expect(page.getByRole('textbox', { name: 'Floor plan title' })).toHaveValue('Untitled show');
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Sunday Show');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('menuitem', { name: /Open saved show/ }).click();
  await dialog.getByRole('textbox', { name: 'Search saved shows' }).fill('Saturday');
  await expect(dialog.getByText(/1 table/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Open Saturday Show from device' }).click();
  await expect(page.getByRole('textbox', { name: 'Floor plan title' })).toHaveValue('Saturday Show');
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('menuitem', { name: /Open saved show/ }).click();
  await expect(dialog.getByText('Sunday Show', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/saved-shows.png' });
});

test('account saves keep their destination after reload and repeated Save updates that show', async ({ page }) => {
  const requests: Array<{ id: string | null; expectedRevision: number | null; data: unknown }> = [];
  let revision = 0;
  let holdSave = false;
  let finishSave: (() => void) | undefined;
  await page.route('**/api/floorplanner/cloud-session', route => route.fulfill({ json: { available: true, authenticated: true } }));
  await page.route('**/api/floorplanner/cloud-layouts', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { layouts: [] } });
    const body = route.request().postDataJSON();
    requests.push(body);
    if (holdSave) await new Promise<void>(resolve => { finishSave = resolve; });
    return route.fulfill({ json: { layout: { id: 'saved-account-show', name: body.name, revision: ++revision, savedAt: new Date().toISOString(), tableCount: 0, vendorCount: 0 } } });
  });
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Account Show');
  await page.getByRole('button', { name: 'Project', exact: true }).click();
  await page.getByRole('menuitem', { name: /Open saved show/ }).click();
  await page.getByRole('button', { name: 'Copy current show to account' }).click();
  await expect(page.getByRole('dialog', { name: 'Open shows' }).getByRole('status')).toContainText('Saved to your account');
  await page.getByRole('button', { name: 'Close saved shows' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Start Editing' }).click();
  await page.clock.install({ time: new Date('2026-09-08T12:00:00Z') });
  await page.clock.pauseAt(new Date('2026-09-08T12:00:01Z'));
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Account Show Updated');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[0].id).toBeNull();
  expect(requests[1].id).toBe('saved-account-show');
  expect(requests[1].expectedRevision).toBe(1);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
  holdSave = true;
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Sent version');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => requests.length).toBe(3);
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Newer unsaved version');
  finishSave!();
  await expect(page.getByText('Cloud autosave pending', { exact: true })).toBeVisible();
});


test('cloud autosave creates once and saves newer edits after an in-flight request', async ({ page }) => {
  const requests: Array<{ id: string | null; name: string; expectedRevision: number | null }> = [];
  let release: (() => void) | undefined;
  let hold = false;
  await page.route('**/api/floorplanner/cloud-session', route => route.fulfill({ json: { available: true, authenticated: true } }));
  await page.route('**/api/floorplanner/cloud-layouts', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { layouts: [] } });
    const body = route.request().postDataJSON();
    requests.push(body);
    if (hold) await new Promise<void>(resolve => { release = resolve; });
    await route.fulfill({ json: { layout: { id: 'auto-show', name: body.name, revision: requests.length, savedAt: new Date().toISOString(), tableCount: 0, vendorCount: 0 } } });
  });
  await openEditor(page);
  await page.clock.install();
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Autosaved Show');
  await page.clock.fastForward(4000);
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.getByText('Saved to your account', { exact: true })).toBeVisible();
  expect(requests[0].id).toBeNull();
  hold = true;
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Second version');
  await page.clock.fastForward(6000);
  await expect.poll(() => requests.length).toBe(2);
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('Third version');
  hold = false;
  release!();
  await expect(page.getByText('Cloud autosave pending', { exact: true })).toBeVisible();
  await page.clock.fastForward(6000);
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[1].id).toBe('auto-show');
  expect(requests[2].id).toBe('auto-show');
  expect(requests[2].name).toBe('Third version');
  expect(requests[2].expectedRevision).toBe(2);
});

test('cloud autosave pauses on revision conflict without overwriting or looping', async ({ page }) => {
  let saves = 0;
  await page.route('**/api/floorplanner/cloud-session', route => route.fulfill({ json: { available: true, authenticated: true } }));
  await page.route('**/api/floorplanner/cloud-layouts', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { layouts: [] } });
    saves++;
    if (saves > 1) return route.fulfill({ status: 409, json: { code: 'revision-conflict', error: 'Changed on another device', currentLayout: null } });
    return route.fulfill({ json: { layout: { id: 'conflict-show', name: 'First version', revision: 1, savedAt: new Date().toISOString(), tableCount: 0, vendorCount: 0 } } });
  });
  await openEditor(page);
  await page.clock.install();
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('First version');
  await page.clock.fastForward(4000);
  await expect.poll(() => saves).toBe(1);
  await expect(page.getByText('Saved to your account', { exact: true })).toBeVisible();
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('My edits');
  await page.clock.fastForward(6000);
  await expect(page.getByRole('alert').filter({ hasText: 'Cloud autosave paused' })).toContainText('changed on another device');
  await page.clock.fastForward(60000);
  expect(saves).toBe(2);
  await expect(page.getByRole('textbox', { name: 'Floor plan title' })).toHaveValue('My edits');
});

test('vendor sharing downloads real PDFs and images and prints one page per vendor', async ({ page, context }) => {
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('River City Show');
  await page.getByRole('button', { name: /^Add row/ }).click();
  await page.getByRole('spinbutton', { name: 'Tables', exact: true }).fill('5');
  await page.locator('.konvajs-content').click({ position: { x: 400, y: 250 } });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Vendors', exact: true }).click();
  await page.getByText('Add vendor', { exact: true }).click();
  for (const name of ['Alpha Cards', 'Beta Collectibles']) {
    await page.getByRole('textbox', { name: 'Vendor name' }).fill(name);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  }
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Auto-assign open booths' }).click();
  await page.getByRole('button', { name: 'Print & share', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Preview One vendor’s assignment' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print & share' });
  await expect(dialog.getByRole('combobox', { name: 'What to print or share' })).toHaveValue('vendor');
  await dialog.getByRole('combobox', { name: 'Vendor to share' }).selectOption({ label: 'Alpha Cards (1 tables)' });
  await expect(dialog.getByRole('textbox', { name: 'Message for email or Facebook' })).toHaveValue(/Alpha Cards.*River City Show/s);
  const previewSvg = decodeURIComponent((await dialog.getByAltText('Assignment map preview').getAttribute('src'))!.split(',').slice(1).join(','));
  expect(previewSvg).toContain('Alpha Cards');
  expect(previewSvg).not.toContain('Beta Collectibles');
  expect(previewSvg).toContain('Your tables');
  expect(previewSvg).toContain('fill="#2563eb"');
  await page.screenshot({ path: 'test-results/print-share-preview.png' });
  const { readFile } = await import('node:fs/promises');
  const pdfDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const pdf = await pdfDownload;
  await pdf.saveAs('test-results/vendor-assignment.pdf');
  const bytes = await readFile((await pdf.path())!);
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
  const imageDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PNG', exact: true }).click();
  const image = await imageDownload;
  await image.saveAs('test-results/vendor-assignment.png');
  expect((await readFile((await image.path())!)).subarray(1, 4).toString()).toBe('PNG');
  expect(image.suggestedFilename()).toMatch(/\.png$/);
  const jpgDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download JPG', exact: true }).click();
  const jpg = await jpgDownload;
  expect(jpg.suggestedFilename()).toMatch(/\.jpg$/);
  expect((await readFile((await jpg.path())!)).subarray(0, 3).toString('hex')).toBe('ffd8ff');
  await dialog.getByRole('combobox', { name: 'What to print or share' }).selectOption('all');
  const batchDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PDF', exact: true }).click();
  const batch = await batchDownload;
  expect((await readFile((await batch.path())!)).toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(2);
  // Observe the native print request without racing Chrome's own PDF renderer.
  await page.evaluate(() => {
    const open = window.open.bind(window);
    window.open = (...args) => {
      const popup = open(...args);
      if (popup) popup.print = () => { popup.document.documentElement.dataset.printRequested = 'true' };
      return popup;
    };
  });
  const popupPromise = page.waitForEvent('popup');
  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  const popup = await popupPromise;
  await expect(popup.locator('section')).toHaveCount(2);
  await expect(popup.locator('section').first()).toContainText('Alpha Cards');
  await expect(popup.locator('section').first()).not.toContainText('Beta Collectibles');
  await expect(popup.locator('section').last()).toContainText('Beta Collectibles');
  await expect(popup.locator('html')).toHaveAttribute('data-print-requested', 'true');
  const printed = await popup.pdf({ preferCSSPageSize: true });
  expect(printed.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(2);
  await popup.evaluate(() => { (window as any).printCalls = 0; window.print = () => { (window as any).printCalls++ }; });
  await popup.getByRole('button', { name: 'Print / Save PDF' }).click();
  expect(await popup.evaluate(() => (window as any).printCalls)).toBe(1);
  await popup.close();
  await dialog.getByRole('combobox', { name: 'What to print or share' }).selectOption('map');
  const fullSvg = decodeURIComponent((await dialog.getByAltText('Assignment map preview').getAttribute('src'))!.split(',').slice(1).join(','));
  expect(fullSvg).toContain('Vendor directory');
  expect(fullSvg).toContain('Alpha Cards');
  expect(fullSvg).toContain('Beta Collectibles');
  const fullImage = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PNG' }).click();
  await (await fullImage).saveAs('test-results/full-map-directory.png');
  const fullPdf = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PDF' }).click();
  const fullDownload = await fullPdf;
  expect((await readFile((await fullDownload.path())!)).toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);

});

test('show preparation offers separate JPEGs, table signs, social graphics, and case rentals', async ({ page }) => {
  await openEditor(page);
  await page.getByRole('textbox', { name: 'Floor plan title' }).fill('River City Card Show');
  await page.getByRole('button', { name: /^Add row/ }).click();
  await page.getByRole('spinbutton', { name: 'Tables', exact: true }).fill('3');
  await page.locator('.konvajs-content').click({ position: { x: 400, y: 250 } });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Vendors', exact: true }).click();
  await page.getByText('Add vendor', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Vendor name' }).fill('River City Cards');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Auto-assign open booths' }).click();
  await page.getByRole('button', { name: 'Case rentals', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Cases for River City Cards' }).fill('3');
  await expect(page.getByText('3 cases reserved')).toBeVisible();
  await page.getByRole('button', { name: 'Print & share', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Preview Table flyers' }).click();
  const dialog = page.getByRole('dialog', { name: 'Print & share' });
  const choice = dialog.getByRole('combobox', { name: 'What to print or share' });
  const { readFile } = await import('node:fs/promises');
  for (const mode of ['floor', 'directory', 'social']) {
    await choice.selectOption(mode);
    if (mode === 'social') await dialog.getByRole('textbox', { name: 'Headline' }).fill('Meet us at River City');
    const downloaded = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download JPG', exact: true }).click();
    const file = await downloaded;
    expect((await readFile((await file.path())!)).subarray(0, 3).toString('hex')).toBe('ffd8ff');
    await file.saveAs(`test-results/show-kit-${mode}.jpg`);
  }
  await page.screenshot({ path: 'test-results/show-kit-social-preview.png' });
  await choice.selectOption('flyers');
  await expect(dialog.getByRole('button', { name: 'Print classic vendor flyers' })).toBeVisible();
  const downloaded = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PDF', exact: true }).click();
  expect((await readFile((await (await downloaded).path())!)).toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
  await dialog.getByRole('button', { name: 'Close print and share' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Cases for River City Cards' })).toHaveValue('3');
});

test('vendor import reviews store orders, blocks repeats, and applies one undoable change', async ({ page }) => {
  await openEditor(page)
  const button = (name: string) => page.getByRole('button', { name, exact:true })
  await button('Vendors').click()
  const dialog = page.getByRole('dialog',{name:'Import vendors'})
  const source = 'order_number,billing_first_name,billing_last_name,billing_company,billing_email,item_name,item_quantity,status,event_name,table_type\n' +
    '401,Avery,Lee,Prairie Sports,avery@example.com,Table booking,2,processing,Wichita,Standard\n' +
    '402,Jordan,Diaz,River City,jordan@example.com,Table booking,1,on-hold,Wichita,Premium\n' +
    '403,Morgan,Reed,Maple,reed@example.com,Table booking,1,cancelled,Wichita,Standard\n' +
    '404,Casey,Smith,North Hall,casey@example.com,Table booking,3,completed,Topeka,Standard\n' +
    '405,Jordan,Diaz,River City,jordan@example.com,Case rental,2,completed,Wichita,Premium'
  async function preview() {
    await button('Import vendors').click()
    await dialog.locator('input[type=file]').setInputFiles({name:'woo.csv',mimeType:'text/csv',buffer:Buffer.from(source)})
    await button('Match columns').click()
    await expect(dialog.getByLabel('Public company')).toHaveValue('billing_company')
    await dialog.getByLabel('Select one show').selectOption('Wichita')
    await dialog.getByRole('checkbox',{name:/Table booking/}).check()
    await button('Review vendors').click()
    await expect(dialog.getByLabel('Public name row 1')).toHaveValue('Prairie Sports')
    await expect(dialog.getByLabel('Include record 3')).toBeDisabled()
    await expect(button('Apply import')).toBeDisabled()
  }
  await preview()
  await dialog.getByRole('checkbox',{name:/I checked/}).check()
  await dialog.getByLabel('Payment row 2').selectOption('partial')
  await expect(button('Apply import')).toBeDisabled()
  await dialog.getByRole('checkbox',{name:/I checked/}).check()
  await button('Apply import').click()
  await expect(dialog).toContainText('2 vendors added · 3 tables requested · 0 placed')
  await button('View roster').click()
  await expect(page.getByLabel('Vendor results',{exact:true})).toContainText('River City')
  await preview()
  await expect(dialog.getByText('Duplicate skipped')).toHaveCount(2)
  await expect(dialog).toContainText('No new vendors to import')
  await button('Close import').click()
  await button('Undo').click()
  await expect(page.getByLabel('Vendor results',{exact:true})).not.toContainText('River City')
})

test('phone grid supports creating a vendor without assigning a missing table', async ({page}) => {
  await page.setViewportSize({width:390,height:844})
  await openEditor(page)
  const button = (name: string) => page.getByRole('button', {name,exact:true})
  await button('Vendors').click()
  await button('Import vendors').click()
  const dialog = page.getByRole('dialog',{name:'Import vendors'})
  const download = page.waitForEvent('download')
  await button('Place later').click()
  expect((await download).suggestedFilename()).toBe('Vendor-Import.csv')
  await button('Spreadsheet view').click()
  await dialog.getByLabel('Company row 1').fill('Elm Cards')
  await dialog.getByLabel('Table Number row 1').fill('1-2')
  await dialog.getByLabel('Quantity row 1').fill('2')
  await button('Match columns').click()
  await button('Review vendors').click()
  await dialog.getByLabel('Resolve row 1').selectOption('create-unplaced')
  await expect(dialog).toContainText('zero assignments')
  await dialog.getByRole('checkbox',{name:/I checked/}).check()
  await button('Apply import').click()
  await expect(dialog).toContainText('2 tables requested · 0 placed')
  await button('View roster').click()
  await expect(page.getByLabel('Vendor results',{exact:true})).toContainText('Elm Cards')
})

test('Excel preview keeps source data out of saved shows and prevents a renamed order replay', async ({page}) => {
  const {zipSync,strToU8} = await import('fflate')
  // Generate a small XLSX locally to exercise the browser reader with no customer records.
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const data = [['Order ID','Company','Email','Item','Item Qty','Variation','Other'],
    ['private-ref-557','North Cards','north@example.com','Reservation','2','Premium','unmapped-value']]
  const sheet = data.map((row,i) => '<row r="'+(i+1)+'">'+row.map((cell,j)=>
    '<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t>'+cell+'</t></is></c>').join('')+'</row>').join('')
  const book = zipSync({
    'xl/workbook.xml':strToU8('<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Bookings" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml':strToU8('<worksheet xmlns="'+ns+'"><dimension ref="A1:G2"/><sheetData>'+sheet+'</sheetData></worksheet>'),
  })
  await openEditor(page)
  const button = (name: string) => page.getByRole('button',{name,exact:true})
  const dialog = page.getByRole('dialog',{name:'Import vendors'})
  await button('Vendors').click()
  await button('Import vendors').click()
  await dialog.locator('input[type=file]').setInputFiles({name:'orders.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(book)})
  await expect(dialog).toContainText('First worksheet')
  await button('Match columns').click()
  await dialog.getByRole('checkbox',{name:/Reservation/}).check()
  await button('Review vendors').click()
  await expect(dialog.getByLabel('Tier row 1')).toHaveValue('Premium')
  await expect(dialog.getByLabel('Quantity row 1')).toHaveValue('2')
  const saved = () => page.evaluate(() => JSON.stringify(localStorage))
  expect(await saved()).not.toContain('North Cards')
  await dialog.getByRole('checkbox',{name:/I checked/}).check()
  await button('Apply import').click()
  await button('View roster').click()
  await expect.poll(saved).toContain('North Cards')
  expect(await saved()).not.toMatch(/private-ref-557|unmapped-value/)
  await openEditor(page)
  await button('Vendors').click()
  await button('Import vendors').click()
  await dialog.locator('textarea').fill('Order ID,Company,Email,Item,Item Qty\nPRIVATE-REF-557,South Cards,south@example.com,Reservation,4')
  await button('Match columns').click()
  await dialog.getByRole('checkbox',{name:/Reservation/}).check()
  await button('Review vendors').click()
  await expect(dialog).toContainText('Duplicate skipped')
  await expect(dialog).toContainText('Order matches North Cards')
  await expect(button('Apply import')).toBeDisabled()
  await button('Close import').click()
  expect(await saved()).not.toContain('South Cards')
})

test('clearing a shared device removes drafts and assets only for the open workspace', async ({page}) => {
  await openEditor(page)
  const other = 'floorplanner:account-other:layout'
  await page.evaluate(async key => {
    localStorage.setItem(key,'other')
    localStorage.setItem('floorplanner:e2e-floorplanner:layouts:orphan','private')
    await new Promise<void>((resolve,reject) => {
      const req = indexedDB.open('floorplanner-plan-drafts',1)
      req.onupgradeneeded = () => req.result.createObjectStore('drafts')
      req.onsuccess = () => {
        const tx = req.result.transaction('drafts','readwrite')
        tx.objectStore('drafts').put('review','e2e-floorplanner:current:new')
        tx.objectStore('drafts').put('keep','account-other:current:new')
        tx.oncomplete = () => {req.result.close();resolve()}
        tx.onerror = () => reject(tx.error)
      }
    })
  },other)
  await page.getByRole('textbox',{name:'Floor plan title'}).fill('Shared device draft')
  await expect.poll(()=>page.evaluate(()=>JSON.stringify(localStorage))).toContain('Shared device draft')
  await page.getByRole('button',{name:'Project',exact:true}).click()
  await page.getByRole('menuitem',{name:/Open saved show/}).click()
  page.once('dialog',dialog=>dialog.accept())
  await page.getByRole('button',{name:'Clear this workspace from this device'}).click()
  await expect(page).toHaveURL(/\/floorplanner$/)
  expect(await page.evaluate(key=>localStorage.getItem(key),other)).toBe('other')
  expect(await page.evaluate(()=>JSON.stringify(localStorage))).not.toContain('floorplanner:e2e-floorplanner')
  const keys = await page.evaluate(()=>new Promise<IDBValidKey[]>(resolve=>{
    const req=indexedDB.open('floorplanner-plan-drafts',1)
    req.onsuccess=()=>{
      const read=req.result.transaction('drafts').objectStore('drafts').getAllKeys()
      read.onsuccess=()=>{req.result.close();resolve(read.result)}
    }
  }))
  expect(keys).toEqual(['account-other:current:new'])
})

test('an old tab covers an open preview until the original account is verified again', async ({page}) => {
  let valid = true
  await page.route('**/api/floorplanner/cloud-session',route => {
    const matches = route.request().headers()['x-floorplanner-workspace'] === 'account-fixture'
    return valid && matches ? route.fulfill({ json:{available:false,authenticated:false} }) :
      route.fulfill({status:401,json:{error:'Sign in again'}})
  })
  await openEditor(page, '/floorplanner/test-workspace?privacy=1')
  const button = (name: string) => page.getByRole('button',{name,exact:true})
  await button('Vendors').click()
  await button('Import vendors').click()
  const dialog = page.getByRole('dialog',{name:'Import vendors'})
  await dialog.locator('textarea').fill('Company,Quantity\nCards,2')
  await button('Match columns').click()
  await button('Review vendors').click()
  await expect(dialog.getByLabel('Public name row 1')).toHaveValue('Cards')
  valid = false
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})))
  const cover = page.getByRole('dialog',{name:'Check planner access'})
  await expect(cover).toContainText('Planner hidden')
  await page.keyboard.press('Escape')
  await expect(cover).toBeVisible()
  await expect(dialog).toBeHidden()
  valid = true
  await button('Retry').click()
  await expect(cover).toBeHidden()
  await expect(dialog.getByLabel('Public name row 1')).toHaveValue('Cards')
})
