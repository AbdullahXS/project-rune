import type { Page } from "@playwright/test";
import type { RuneDocument } from "@rune/document";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

/** A page on a real thing, and that the thing keeps showing the page as it is now. */

async function stored(page: Page): Promise<RuneDocument> {
  // Saving waits its turn while 3D is drawn without a graphics card.
  await expect(page.locator('.save-state[data-state="saved"]')).toBeVisible({ timeout: 60_000 });
  const docs = await page.evaluate(async () => {
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok, no) => {
        const r = indexedDB.open(name as string);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => no(r.error);
      });
      if (!db.objectStoreNames.contains("documents")) continue;
      return new Promise<unknown[]>((ok) => {
        const r = db.transaction("documents").objectStore("documents").getAll();
        r.onsuccess = () => ok(r.result);
      });
    }
    return [];
  });
  return docs[0] as RuneDocument;
}
const faces = (doc: RuneDocument) =>
  Object.values(doc.assets).flatMap((a) =>
    a.kind === "image" && a.from?.library === "rune-page" ? [a] : [],
  );

test("a page lies on a phone and follows the design", async ({ page, traffic, baseURL }) => {
  test.setTimeout(480_000);
  await createProject(page, "On a phone");
  await insertSection(page, PATTERNS.hero);
  await page.getByRole("button", { name: "Mock-ups", exact: true }).first().click();
  const sheet = page.getByRole("dialog", { name: "Mock-ups" });
  // Found by a word that is not in its name.
  await sheet.getByRole("searchbox", { name: "Search mock-ups" }).fill("billboard");
  await expect(sheet.getByRole("button", { name: "Billboard" })).toBeVisible();
  await sheet.getByRole("searchbox", { name: "Search mock-ups" }).fill("");
  await sheet.getByRole("button", { name: "Laptop by the window", exact: true }).click();
  await expect(sheet.locator(".mock-picture")).toHaveAttribute("data-state", "drawn", {
    timeout: 90_000,
  });
  await sheet.getByRole("button", { name: "Create" }).click();
  await expect(sheet).toBeHidden({ timeout: 60_000 });
  // The film editor is loaded the first time it is needed.
  await expect(page.getByRole("img", { name: "Laptop by the window preview" })).toBeVisible({
    timeout: 60_000,
  });

  const before = await stored(page);
  expect(Object.keys(before.scenes ?? {})).toHaveLength(1);
  expect(faces(before)).toHaveLength(1);

  // Back to the page, a change, and to the film again.
  await page.reload();
  await canvas(page).getByRole("heading").first().click();
  await page.keyboard.press("Delete");
  const film = page.getByRole("region", { name: "Compositions" });
  await film.getByRole("button", { name: "Laptop by the window", exact: true }).click();
  await expect
    .poll(async () => faces(await stored(page))[0]?.storage.sha256, { timeout: 180_000 })
    .not.toBe(faces(before)[0]?.storage.sha256);
  const after = await stored(page);
  expect(faces(after)).toHaveLength(1);
  expect(faces(after)[0]?.id).toBe(faces(before)[0]?.id);
  expect(traffic.foreign(baseURL as string)).toEqual([]);
});

test("a title goes into the film at the playhead, a thing makes a scene", async ({ page }) => {
  test.setTimeout(240_000);
  await createProject(page, "Parts");
  const film = page.getByRole("region", { name: "Compositions" });
  await film.getByRole("button", { name: "New composition" }).click();
  await page.getByRole("textbox", { name: "Seconds" }).fill("12");
  await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
  const time = page.getByRole("textbox", { name: "Current time" });
  await time.fill("3s");
  await time.press("Enter");
  const open = async () => {
    // A website's own panels stand in the bar, those for films behind this button.
    await page.getByRole("button", { name: "More panels" }).click();
    await page.getByRole("menuitem", { name: "Parts", exact: true }).click();
    return page.getByRole("dialog", { name: "Parts" });
  };
  let sheet = await open();
  await sheet.getByRole("searchbox", { name: "Search parts" }).fill("lower third");
  await sheet.getByRole("button", { name: /Name on two plates/ }).click();
  await expect(sheet).toBeHidden();
  let comp = Object.values((await stored(page)).compositions ?? {})[0];
  expect(Math.min(...Object.values(comp?.layers ?? {}).map((l) => l.start))).toBeCloseTo(3, 1);

  sheet = await open();
  await sheet.getByRole("searchbox", { name: "Search parts" }).fill("cactus");
  await sheet.getByRole("button", { name: /Cactus in a pot/ }).click();
  await expect(sheet).toBeHidden();
  const doc = await stored(page);
  comp = Object.values(doc.compositions ?? {})[0];
  expect(Object.values(comp?.layers ?? {}).some((l) => l.type === "scene")).toBe(true);
  expect(Object.values(doc.scenes ?? {})[0]?.name).toBe("Cactus in a pot");
});
