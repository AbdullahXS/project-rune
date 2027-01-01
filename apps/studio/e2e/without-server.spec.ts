import { SERVER_WORDS } from "../src/help/words.ts";
import { expect, type Page, test } from "./fixtures.ts";
import { createProject } from "./helpers.ts";

/**
 * As people open Rune, nobody runs a server for it (ADR-0060): no screen speaks of one, and nothing
 * is asked of one. This runs on the build without VITE_RUNE_SERVER.
 */

const MENUS = ["Rune", "File", "Edit", "View", "Insert", "Arrange", "Window", "Help"];

/** Rows on the screen that speak of a server, with the names of what shows only a picture. */
async function speaking(page: Page): Promise<string[]> {
  const text = await page.evaluate(() =>
    [
      document.body.innerText,
      ...[...document.querySelectorAll("[aria-label], [title], [placeholder]")].flatMap((el) =>
        ["aria-label", "title", "placeholder"].map((name) => el.getAttribute(name) ?? ""),
      ),
    ].join("\n"),
  );
  return text.split("\n").filter((row) => SERVER_WORDS.test(row));
}
const quiet = async (page: Page, where: string) => expect(await speaking(page), where).toEqual([]);

const asked = (urls: string[]) =>
  urls.filter((url) => /^\/api(?:\/|$)/.test(new URL(url).pathname));

test("the start page, its menus and its dialogs", async ({ page, traffic }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New project" }).first()).toBeVisible();
  await quiet(page, "start page");
  const more = page.getByRole("button", { name: "More", exact: true });
  await more.click();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible();
  await quiet(page, "More");
  for (const name of ["Settings", "Error log", "Help", "About Rune"]) {
    await page.getByRole("menuitem", { name }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await quiet(page, name);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await more.click();
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New project" }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await quiet(page, "New project");
  expect(asked(traffic.urls)).toEqual([]);
});

test("the editor, its menus, commands and panels", async ({ page, traffic }) => {
  await createProject(page);
  await quiet(page, "editor");
  for (const label of MENUS) {
    await page.getByRole("menubar").getByRole("menuitem", { name: label, exact: true }).click();
    await expect(page.getByRole("menu").first()).toBeVisible();
    await quiet(page, `menu ${label}`);
    await expect(page.getByRole("menuitem", { name: "Contact form" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
  }
  await page.keyboard.press("ControlOrMeta+K");
  const search = page.getByRole("searchbox", { name: "Search commands" });
  for (const word of ["", "share", "comment", "publish", "sign in", "sync"]) {
    await search.fill(word);
    await quiet(page, `commands for "${word}"`);
    await expect(page.getByRole("menuitem", { name: /^(Share|Comment)/ })).toHaveCount(0);
  }
  // Escape empties the field first and closes the commands next.
  await search.fill("");
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await page.getByRole("button", { name: "Insert" }).click();
  await expect(page.getByRole("dialog", { name: "Insert" })).toBeVisible();
  await quiet(page, "Insert");
  expect(asked(traffic.urls)).toEqual([]);
});

for (const hash of ["b/", "b/acme/home", "invite?token=abc", "reset-password?token=abc"]) {
  test(`#/${hash} leads to the start page`, async ({ page, traffic }) => {
    await page.goto(`/#/${hash}`);
    await expect(page.getByRole("button", { name: "New project" }).first()).toBeVisible();
    await quiet(page, hash);
    expect(asked(traffic.urls)).toEqual([]);
  });
}

test("a browser that was used with a server keeps its way to it", async ({ page, traffic }) => {
  await page.addInitScript(() => localStorage.setItem("rune.business.org", "o1"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Organisations" })).toBeVisible();
  expect(asked(traffic.urls)).not.toEqual([]);
});
