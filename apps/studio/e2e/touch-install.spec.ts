/** Rune on the home screen. Runs on the built app, which has the service worker. */
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test.use({ baseURL: "http://127.0.0.1:5181" });

test("it can be installed, and starts at /studio without a network", async ({ page, context }) => {
  await page.goto("/studio");
  const link = page.locator("link[rel=manifest]");
  const url = await link.evaluate((el: HTMLLinkElement) => el.href);
  const manifest = await (await page.request.get(url)).json();
  expect(manifest).toMatchObject({ id: "/studio", start_url: "/studio", display: "standalone" });
  for (const icon of manifest.icons) {
    const size = await page.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return `${img.naturalWidth}x${img.naturalHeight}`;
    }, icon.src);
    if (icon.sizes !== "any") expect(size).toBe(icon.sizes);
  }
  // What Chrome itself has against installing it.
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== "in-incognito")).toEqual(
    [],
  );
  // The bars around it take the ground of the theme.
  const bars = page.locator("meta[name=theme-color]");
  for (const [colorScheme, colour] of [
    ["light", "#ffffff"],
    ["dark", "#000000"],
  ] as const) {
    await page.emulateMedia({ colorScheme });
    await page.reload();
    await expect(bars).toHaveAttribute("content", colour);
  }

  await createProject(page, "On the train");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.goto("/studio");
  await expect(page.getByText("On the train").first()).toBeVisible();
  await page.getByText("On the train").first().tap();
  await expect(canvas(page).locator("h1").first()).toBeVisible();
});
