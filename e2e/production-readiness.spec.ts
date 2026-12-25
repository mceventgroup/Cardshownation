import { expect, test } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

test.beforeEach(async ({ context }) => {
  await context.addCookies([{ name: "csn_cookie_consent", value: "essential", url: "http://127.0.0.1:3100" }]);
});

test("public pages have unique metadata, canonicals and branded sharing images", async ({ page, request }) => {
  const titles = new Set<string>();
  for (const path of ["/", "/card-shows", "/about", "/submit-show", "/submit-shows", "/floorplanner", "/legal", "/privacy", "/terms", "/cookies", "/contact", "/accessibility", "/billing-terms"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(200);
    const title = await page.title();
    expect(title).toContain("Card Show Nation");
    expect(titles.has(title), path).toBe(false);
    titles.add(title);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", /\S/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `http://127.0.0.1:3100${path === "/" ? "" : path}`);
    await expect(page.locator('meta[property="og:image"]').first()).toHaveAttribute("content", /\/social-card\.png$/);
    await expect(page.locator('meta[name="twitter:title"]')).toHaveAttribute("content", /\S/);
    await expect(page.locator('meta[name="twitter:image"]').first()).toHaveAttribute("content", /\/social-card\.png$/);
    expect(response?.headers()["x-robots-tag"]).toContain("noindex");
  }
  for (const path of ["/social-card.png", "/favicon.ico", "/apple-touch-icon.png", "/icon-192.png"]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(/image/);
  }
});

test("missing pages and shows return a useful HTTP 404", async ({ page }) => {
  for (const path of ["/audit-page-that-does-not-exist", "/shows/audit-show-that-does-not-exist", "/card-shows/not-a-state"]) {
    const response = await page.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(page.getByRole("heading", { name: "Let’s find your next card show." })).toBeVisible();
    await expect(page.getByRole("link", { name: "Find card shows", exact: true })).toBeVisible();
  }
});

test("fixture and preview indexing is blocked and private APIs require authentication", async ({ request }) => {
  expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /");
  expect(await (await request.get("/sitemap.xml")).text()).not.toContain("<url>");
  for (const path of ["/api/floorplanner/cloud-layouts", "/api/floorplanner/cloud-layouts/other-user-layout", "/api/floorplanner/cloud-session", "/api/floorplanner/shows/other-user-show/cloud-layouts"]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(401);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("API input validation handles bad pagination and JSON bodies", async ({ request }) => {
  for (const query of ["page=abc", "page=-1", "limit=NaN", "page=1.5"]) {
    expect((await request.get(`/api/shows?${query}`)).status()).toBe(400);
  }
  const capped = await request.get("/api/shows?limit=1000");
  expect(capped.status()).toBe(200);
  expect((await capped.json()).limit).toBe(50);
  for (const data of ["null", "[]", '{"lat":91,"lng":0}']) {
    expect((await request.post("/api/shows/nearby", { data, headers: { Origin: "http://127.0.0.1:3100", "Content-Type": "application/json" } })).status()).toBe(400);
  }
  expect((await request.post("/api/shows/nearby", { data: { lat: 38, lng: -97 }, headers: { Origin: "https://other.example" } })).status()).toBe(403);
  expect((await request.post("/api/webhooks/stripe", { data: {} })).status()).toBe(400);
});

test("an unverified checkout URL does not claim payment success", async ({ page }) => {
  await page.goto("/floorplanner?checkout=success&session_id=cs_unverified");
  await expect(page.getByText("We haven’t confirmed an active subscription yet.", { exact: false })).toBeVisible();
  await expect(page.getByText("Payment was received.", { exact: false })).toHaveCount(0);
});

for (const width of [390, 768, 1440]) {
  test(`public layouts and keyboard navigation work at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/", "/card-shows", "/submit-show", "/contact", "/floorplanner"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => ({
        amount: document.documentElement.scrollWidth - window.innerWidth,
        elements: Array.from(document.querySelectorAll("body *")).filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 8).map((element) => ({ tag: element.tagName, className: element.className })),
      }));
      expect(overflow.amount, `${path}: ${JSON.stringify(overflow.elements)}`).toBeLessThanOrEqual(1);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    }
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
    await page.screenshot({ path: `test-results/audit/home-${width}.png`, fullPage: true });
  });
}

test("public submission keeps values after validation errors and confirms a saved submission", async ({ page }) => {
  test.skip(Boolean(process.env.E2E_BASE_URL), "Submission test writes only to the local fixture store.");
  const title = `Audit fixture submission ${Date.now()}`;
  const email = `audit-${Date.now()}@example.com`;
  const fixturePath = resolve("apps/web/data/fixture-submissions.json");
  const original = await readFile(fixturePath, "utf8");
  try {
    await page.goto("/submit-show");
    await page.locator("#showName").fill(title);
    await page.locator("#startDate").fill("2027-06-15");
    await page.locator("#city").fill("Wichita");
    await page.locator("#state").selectOption("KS");
    await page.locator("#venueName").fill("Audit fixture venue");
    await page.locator("#submitterEmail").fill(email);
    // Exercise server validation even if HTML input validation would stop it.
    await page.locator('form[data-analytics-form="submit-show"]').evaluate((form: HTMLFormElement) => { form.noValidate = true; });
    await page.locator("#submitterEmail").fill("invalid-email");
    await page.getByRole("button", { name: "Submit show — free" }).click();
    const alert = page.locator('form[data-analytics-form="submit-show"] [role="alert"]');
    await expect(alert).toContainText("Your entries are still here");
    await expect(alert).toBeFocused();
    await expect(page.locator("#showName")).toHaveValue(title);
    await expect(page.locator("#submitterEmail")).toHaveValue("invalid-email");
    await page.locator("#submitterEmail").fill(email);
    await page.getByRole("button", { name: "Submit show — free" }).click();
    await expect(page).toHaveURL(/\/submit-show\/thank-you$/);
    const records = JSON.parse(await readFile(fixturePath, "utf8")) as Array<{ submitterEmail: string }>;
    expect(records.filter((record) => record.submitterEmail === email)).toHaveLength(1);
  } finally {
    const contents = await readFile(fixturePath, "utf8").catch(() => null);
    if (contents) {
      const records = JSON.parse(contents) as Array<{ submitterEmail: string }>;
      const remaining = records.filter((record) => record.submitterEmail !== email);
      const unchanged = JSON.stringify(remaining) === JSON.stringify(JSON.parse(original));
      await writeFile(fixturePath, unchanged ? original : JSON.stringify(remaining, null, 2));
    }
  }
});

test("selecting a venue closes suggestions until the user edits the name", async ({ page }) => {
  await page.route("**/api/venues/suggestions?*", route => route.fulfill({
    json: { venues: [{ id: "test", name: "Maple Hall", address1: "10 Main St", city: "Wichita", state: "KS" }] },
  }));
  await page.goto("/submit-show");
  const input = page.locator("#venueName");
  const suggestion = page.getByRole("button", { name: /Maple Hall/ });
  await input.fill("Maple");
  await suggestion.click();
  await expect(input).toHaveValue("Maple Hall");
  await expect(page.locator("#city")).toHaveValue("Wichita");
  await expect(suggestion).toHaveCount(0);
  const reopened = await page.waitForRequest("**/api/venues/suggestions?*", { timeout: 750 }).catch(() => null);
  expect(reopened).toBeNull();
  await input.fill("Map");
  await expect(suggestion).toBeVisible();
});
