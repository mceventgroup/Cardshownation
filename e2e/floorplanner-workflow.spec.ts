import { expect, test } from "@playwright/test";

async function openEditor(page: import("@playwright/test").Page) {
  await page.goto("/floorplanner/test-workspace");
  const essentialCookies = page.getByRole("button", { name: "Essential only" });
  const startButton = page.getByRole("button", { name: "Start Editing" });
  const projectButton = page.getByRole("button", { name: "Project" });
  await expect.poll(async () => (
    await essentialCookies.isVisible() || await startButton.isVisible() || await projectButton.isVisible()
  ), {
    timeout: 15_000,
  }).toBe(true);
  if (await essentialCookies.isVisible()) await essentialCookies.click();
  await expect.poll(async () => await startButton.isVisible() || await projectButton.isVisible(), {
    timeout: 15_000,
  }).toBe(true);
  if (await startButton.isVisible()) await startButton.click();
  await expect(projectButton).toBeVisible();
}

test('section numbering follows inward rings and keeps the chosen direction after reassignment and reload', async ({ page }) => {
  const { DEFAULT_SETTINGS } = await import('../apps/web/floorplanner/lib/defaults');
  await page.addInitScript(settings => {
    const key = 'floorplanner:e2e-floorplanner:layout';
    if (localStorage.getItem(key)) return;
    const tables = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`t${index}`, {
      id: `t${index}`, x: 50 + index % 3 * 100, y: 50 + Math.floor(index / 3) * 100,
      width: 20, height: 20, rotation: 0, shape: 'rectangle', roomId: 'R1', tableNumber: index + 1,
      displayId: String(index + 1), label: String(index + 1), labelOverridden: false, rowId: null,
      sectionId: 'a', order: index, premium: false,
    }]));
    localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), data: {
      tables, rows: {}, sections: { a: { id: 'a', name: 'Section A', color: '#22c55e', order: 0 } },
      vendors: {}, vendorAssignments: {}, doors: {}, backgroundImages: {}, settings, room: null,
    } }));
  }, DEFAULT_SETTINGS);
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
  await expect(projects.getByText("Device copies stay in this browser. Cloud autosave keeps account shows available on your other devices.")).toBeVisible();
  await projects.getByRole("button", { name: "Close saved shows" }).click();

  await page.getByRole("button", { name: "Vendors", exact: true }).click();
  await page.getByText('Add or import vendors', { exact: true }).click();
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
      labelOverridden: false, rowId: null, sectionId: null, order: i, premium: false,
    }]));
    const vendorAssignments = Object.fromEntries(['beta', 'gamma', 'echo', 'echo'].map((id, i) => [`a${i}`, {
      id: `a${i}`, tableId: `t${i}`, layoutId: 'draft', vendorId: id, vendorName: vendors[id].name,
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
  await page.getByText('Add or import vendors', { exact: true }).click();
  for (const name of ['Alpha Cards', 'Beta Collectibles']) {
    await page.getByRole('textbox', { name: 'Vendor name' }).fill(name);
    await page.getByRole('button', { name: 'Add', exact: true }).click();
  }
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Auto-assign open booths' }).click();
  await page.getByRole('button', { name: 'Print & share', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Print & share' });
  await expect(dialog.getByRole('combobox', { name: 'What to print or share' })).toHaveValue('floor');
  await dialog.getByRole('combobox', { name: 'What to print or share' }).selectOption('vendor');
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
  await page.getByText('Add or import vendors', { exact: true }).click();
  await page.getByRole('textbox', { name: 'Vendor name' }).fill('River City Cards');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Auto-assign open booths' }).click();
  await page.getByRole('button', { name: 'Case rentals', exact: true }).click();
  await page.getByRole('spinbutton', { name: 'Cases for River City Cards' }).fill('3');
  await expect(page.getByText('3 cases reserved')).toBeVisible();
  await page.getByRole('button', { name: 'Print & share', exact: true }).click();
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
