import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

const PAYLOAD =
  '<script>window.__pwned=1;alert("xss")</script><img src=x onerror="window.__pwned=2">';

test("script text from the inspector renders as inert text", async ({ page }) => {
  await createProject(page, "Safety");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const h1 = frame.locator("h1").first();
  await h1.click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill(PAYLOAD);

  await expect(h1).toHaveText(PAYLOAD); // literal characters, not markup
  await expect(frame.locator("script")).toHaveCount(0);
  await expect(frame.locator("img[onerror]")).toHaveCount(0);
  // Let any (erroneously) injected handler run, then check nothing executed.
  await page.waitForTimeout(300);
  expect(
    await frame.locator("html").evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
  ).toBeUndefined();
  expect(
    await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
  ).toBeUndefined();

  // It survives a reload as text, too.
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await page.reload();
  await expect(frame.locator("h1").first()).toHaveText(PAYLOAD);
  await expect(frame.locator("script")).toHaveCount(0);
});

test("script typed during inline edit never becomes an element or runs", async ({ page }) => {
  await createProject(page, "Safety inline");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const h1 = frame.locator("h1").first();
  await h1.dblclick();
  await page.keyboard.press("Control+A");
  await page.keyboard.type("<script>window.__pwned=1</script>Hi", { delay: 5 });
  await page.keyboard.press("Enter");
  await expect(frame.locator("[data-rune-editing]")).toHaveCount(0);
  await expect(frame.locator("script")).toHaveCount(0);
  await expect(h1).not.toContainText("<script");
  await page.waitForTimeout(200);
  expect(
    await frame.locator("html").evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
  ).toBeUndefined();
});

test("javascript: link addresses are rejected", async ({ page }) => {
  await createProject(page, "Safety links");
  await insertSection(page, PATTERNS.nav);
  const frame = canvas(page);
  await frame.getByRole("link").first().click();
  const href = page.getByRole("combobox", { name: "Link address" });
  await href.fill("javascript:window.__pwned=1");
  await expect(page.getByRole("alert").first()).toBeVisible(); // the field explains the rejection
  await expect(frame.locator('a[href^="javascript" i]')).toHaveCount(0);
  await frame.getByRole("link").first().click();
  await page.waitForTimeout(200);
  expect(
    await frame.locator("html").evaluate(() => (window as unknown as { __pwned?: number }).__pwned),
  ).toBeUndefined();
});

test("the canvas iframe carries a script-blocking CSP", async ({ page }) => {
  await createProject(page, "Safety CSP");
  await insertSection(page, PATTERNS.hero);
  const frame = canvas(page);
  const meta = frame.locator('meta[http-equiv="Content-Security-Policy"]');
  await expect(meta).toHaveCount(1);
  const csp = (await meta.getAttribute("content")) ?? "";
  expect(csp).toContain("default-src 'none'");
  expect(csp).toContain("script-src 'none'");

  // The policy is actually enforced: a script element added to the frame does not run.
  const ran = await frame.locator("html").evaluate((html) => {
    const doc = html.ownerDocument;
    const s = doc.createElement("script");
    s.textContent = "window.__csp = 1";
    doc.head.append(s);
    return (doc.defaultView as unknown as { __csp?: number }).__csp;
  });
  expect(ran).toBeUndefined();
});
