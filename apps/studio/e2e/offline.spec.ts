import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS, waitSaved } from "./helpers.ts";

test.use({ baseURL: "http://127.0.0.1:5181" });

test("after one visit the app opens, edits and saves with the network off", async ({
  page,
  context,
}) => {
  await createProject(page, "Offline");
  await insertSection(page, PATTERNS.hero);
  await waitSaved(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });

  await context.setOffline(true);
  await page.reload();
  const frame = canvas(page);
  await expect(frame.locator("h1").first()).toBeVisible();
  await frame.locator("h1").first().click();
  await page.getByRole("textbox", { name: "Text", exact: true }).fill("Edited offline");
  await waitSaved(page);
  await page.reload();
  await expect(frame.locator("h1").first()).toHaveText("Edited offline");

  // Parts loaded on demand are cached too.
  await page.getByRole("button", { name: "Design system" }).click();
  await expect(page.getByRole("complementary", { name: "Design system" })).toBeVisible();
  await page.goto("/");
  await page.getByRole("button", { name: "New project" }).first().click();
  await expect(page.getByRole("dialog", { name: "New project" })).toBeVisible();

  // The design engine composes without a network, in its own worker.
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("button", { name: "Design from your words" }).click();
  await dialog.getByRole("textbox", { name: "Title", exact: true }).fill("No network");
  await expect(
    dialog.getByRole("radiogroup", { name: "Compositions" }).getByRole("radio").first(),
  ).toBeAttached({ timeout: 30_000 });

  const cached = await page.evaluate(async () => {
    const out: string[] = [];
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) out.push(request.url);
    }
    return out;
  });
  expect(cached.length).toBeGreaterThan(3);
  expect(cached.filter((url) => new URL(url).pathname.startsWith("/api"))).toEqual([]);
});
