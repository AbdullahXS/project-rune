import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { createAccount } from "./business-helpers.ts";
import { createProject, waitSaved } from "./helpers.ts";

const OUT = process.env.LOOK_OUT as string;
mkdirSync(OUT, { recursive: true });
const notes: unknown[] = [];
const write = () => writeFileSync(`${OUT}/bread.json`, JSON.stringify(notes, null, 1));

async function search(page: Page, who: string, kind: string, words: string) {
  const sheet = page.getByRole("dialog", { name: "Find" });
  await sheet
    .getByRole("navigation", { name: "Kinds" })
    .getByRole("button", { name: kind, exact: true })
    .click();
  await sheet.getByRole("searchbox", { name: "Search words" }).fill(words);
  const button = sheet.getByRole("button", { name: "Search online" });
  if (!(await button.count())) {
    notes.push({
      who,
      kind,
      words,
      offered: false,
      hint: await sheet.getByText(/^Sign in to search/).allTextContents(),
    });
    write();
    return;
  }
  await button.click();
  const online = sheet.getByRole("region", { name: "Online" });
  await expect(online.locator("section").first()).toBeVisible();
  await expect(online.locator('section[aria-busy="true"]')).toHaveCount(0, { timeout: 60_000 });
  const got = await online.locator("section[aria-label]").evaluateAll((all) =>
    all.map((s) => ({
      source: s.getAttribute("aria-label"),
      results: s.querySelectorAll(".online-item").length,
      failed: s.querySelector(".online-failed")?.textContent ?? null,
      first: [...s.querySelectorAll(".online-item")]
        .slice(0, 2)
        .map((i) => i.getAttribute("title")),
    })),
  );
  notes.push({
    who,
    kind,
    words,
    got,
    hint: await sheet.getByText(/^Sign in to search/).allTextContents(),
  });
  write();
}

for (const who of ["signed out", "signed in"]) {
  test(who, async ({ page }) => {
    test.setTimeout(400_000);
    await page.goto("/");
    if (who === "signed in") {
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Create an account" }).click();
      await createAccount(page, `reader${Date.now()}@example.com`, "Reader");
    }
    await createProject(page, "Sources");
    await page.getByRole("button", { name: "Find", exact: true }).first().click();
    const sheet = page.getByRole("dialog", { name: "Find" });
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(1500);
    await search(page, who, "Pictures", "bread");
    await page.waitForTimeout(6000);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await page.screenshot({ path: `${OUT}/bread-${who.replace(" ", "-")}-${colorScheme}.png` });
    }
    if (who === "signed in") {
      const from = sheet.getByRole("region", { name: "Cleveland Museum of Art" });
      if (await from.locator(".online-item").count()) {
        await from
          .getByRole("button", { name: /^Place / })
          .first()
          .click();
        const ask = page
          .getByRole("dialog")
          .last()
          .getByRole("button", { name: /^(Add|Use|Place|Continue)/ });
        await expect(sheet.getByText(/^Placed /))
          .toBeVisible({ timeout: 90_000 })
          .catch(async () => {
            notes.push({
              placing: await page.getByRole("dialog").last().innerText(),
              ask: await ask.count(),
            });
          });
        await from.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${OUT}/bread-placed.png` });
        await sheet.getByRole("button", { name: "Credits" }).click();
        await page.waitForTimeout(800);
        notes.push({ credits: await sheet.locator(".stock-main").first().innerText() });
        await page.screenshot({ path: `${OUT}/bread-credits.png` });
      }
      write();
      for (const [kind, words] of [
        ["Footage", "bread"],
        ["Sounds", "bakery"],
        ["Illustrations", "bread"],
        ["Textures", "wood"],
      ] as const)
        await search(page, who, kind, words);
      await page.keyboard.press("Escape");
      await waitSaved(page);
      await page.screenshot({ path: `${OUT}/bread-page.png` });
    } else await search(page, who, "Textures", "wood");
    write();
  });
}
