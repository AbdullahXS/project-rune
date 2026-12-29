/**
 * How large everything is that a finger presses. A new screen is added to START or
 * EDITOR below.
 */
import type { Locator, Page } from "@playwright/test";
import { on, tap } from "./fingers.ts";
import { expect, test } from "./fixtures.ts";
import { canvas, createProject, insertSection, PATTERNS } from "./helpers.ts";

test.use({ actionTimeout: 8_000 });
test.setTimeout(170_000);

const LEAST = 44;
const phone = (page: Page) => (page.viewportSize()?.width ?? 0) <= 640;

/**
 * Everything that can be pressed inside `area` and answers on less than 44 by 44 px. What counts is
 * where a finger is answered, from the middle outwards, not how large the thing is drawn.
 */
export async function tooSmall(area: Locator): Promise<string[]> {
  return area.evaluate(async (root: HTMLElement, least) => {
    const PRESSED =
      "button, a[href], select, label:has(input[type=radio], input[type=checkbox]), " +
      "[role=button], [role=radio], [role=tab], [role=menuitem], [role=option], summary";
    const out: string[] = [];
    const seen = new Set<string>();
    for (const el of root.querySelectorAll<HTMLElement>(PRESSED)) {
      if (el.parentElement?.closest(PRESSED) && root.contains(el.parentElement.closest(PRESSED)))
        continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      if (el.closest("[inert], .sr-only") || (el as HTMLButtonElement).disabled) continue;
      if (el.getAttribute("aria-disabled") === "true") continue;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const answers = (px: number, py: number) => {
        const hit = document.elementFromPoint(px, py);
        return hit !== null && el.contains(hit);
      };
      // Under something else, such as a list that has opened over it.
      if (!answers(x, y)) continue;
      const reach = (dx: number, dy: number) => {
        let n = 0;
        while (n < least && answers(x + dx * (n + 1), y + dy * (n + 1))) n++;
        return n;
      };
      const width = reach(-1, 0) + reach(1, 0) + 1;
      const height = reach(0, -1) + reach(0, 1) + 1;
      if (width >= least - 1 && height >= least - 1) continue;
      const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40);
      const kind = [...el.classList].filter((c) => !c.startsWith("react-aria")).slice(0, 3);
      const line = `${name || "(no name)"} .${kind.join(".")}: ${width}x${height}`;
      if (!seen.has(line)) out.push(line);
      seen.add(line);
    }
    return out;
  }, LEAST);
}

const press = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first().tap();
const more = async (page: Page, item: string | RegExp) => {
  await press(page, "More");
  await page.getByRole("menuitem", { name: item }).tap();
};
const dialog = (page: Page) => page.getByRole("dialog").last();
const closeDialog = async (page: Page) => {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
const inspectorOf = (page: Page) => page.getByRole("complementary", { name: "Inspector" });
const heading = async (page: Page) => {
  await tap(page, await on(canvas(page).locator("h1")));
  await expect(page.locator(".sel-frame")).toBeVisible();
};
const openInspector = async (page: Page) => {
  await heading(page);
  if (!(await inspectorOf(page).isVisible())) await press(page, "Inspector");
};

/** Each place opens from the start page or from the editor, whatever happened to the one before. */
const START: [string, (page: Page) => Promise<Locator>][] = [
  ["start page", async (page) => page.locator("#root")],
  [
    "new project",
    async (page) => {
      await press(page, "New project");
      return dialog(page);
    },
  ],
  [
    "settings",
    async (page) => {
      await more(page, "Settings");
      return dialog(page);
    },
  ],
];
const EDITOR: [string, (page: Page) => Promise<Locator>][] = [
  ["top bar", async (page) => page.locator(".window-bar")],
  ["tool bar", async (page) => page.locator(".toolbar")],
  ["touch bar", async (page) => page.getByRole("toolbar", { name: "Touch" })],
  [
    "quick bar",
    async (page) => {
      await heading(page);
      return page.locator(".quick-bar");
    },
  ],
  [
    "inspector, guided",
    async (page) => {
      await openInspector(page);
      return inspectorOf(page);
    },
  ],
  [
    "inspector, all settings",
    async (page) => {
      await openInspector(page);
      await more(page, "View");
      await page.getByRole("menuitemcheckbox", { name: "Advanced" }).tap();
      // Several can be ticked, so the menus stay until they are sent away.
      for (let i = 0; i < 3 && (await page.getByRole("menu").count()); i++) {
        await page.keyboard.press("Escape");
        await page.waitForTimeout(250);
      }
      await expect(page.getByRole("menu")).toHaveCount(0);
      return inspectorOf(page);
    },
  ],
  [
    "sidebar",
    async (page) => {
      if (!(await page.locator(".panel-left").isVisible())) await press(page, "Sidebar");
      return page.locator(".panel-left");
    },
  ],
  [
    "insert",
    async (page) => {
      await press(page, "Insert");
      return dialog(page);
    },
  ],
  [
    "export",
    async (page) => {
      await press(page, "Export");
      return dialog(page);
    },
  ],
];

test("everything pressed with a finger answers on 44 px", async ({ page }) => {
  const wrong: string[] = [];
  const small: string[] = [];
  const visit = async (places: typeof START) => {
    for (const [name, open] of places) {
      try {
        const area = await open(page);
        await expect(area).toBeVisible();
        await page.waitForTimeout(350);
        const lines = await tooSmall(area);
        small.push(`${name}: ${lines.length}`);
        wrong.push(...lines.map((line) => `${name}: ${line}`));
      } catch (e) {
        small.push(`${name}: not measured`);
        wrong.push(`${name}: not measured. ${String(e).split("\n")[0]}`);
      }
      if (await page.getByRole("dialog").count()) await closeDialog(page).catch(() => {});
      if (await page.getByRole("dialog").count()) await page.reload();
    }
  };
  await page.goto("/studio");
  await expect(page.getByRole("button", { name: "New project" }).first()).toBeVisible();
  await visit(START);
  await createProject(page, "Targets");
  await insertSection(page, PATTERNS.hero);
  await visit(EDITOR);
  const size = phone(page) ? "phone" : "tablet";
  console.log([`SMALL on the ${size}`, ...small, ...wrong].join("\n  "));
  expect(wrong, `${size}, at least ${LEAST} px`).toEqual([]);
});

/** Set RUNE_SHOTS to a folder for pictures of the main screens in both themes. */
test("pictures for looking at", async ({ page }) => {
  const folder = process.env.RUNE_SHOTS;
  test.skip(!folder, "RUNE_SHOTS names no folder");
  const size = phone(page) ? "phone" : "tablet";
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    const shot = async (name: string) => {
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${folder}/${size}-${colorScheme}-${name}.png` });
    };
    await page.goto("/studio");
    await expect(page.getByRole("button", { name: "New project" }).first()).toBeVisible();
    await shot("start");
    await createProject(page, "Pictures");
    await insertSection(page, PATTERNS.hero);
    await tap(page, await on(canvas(page).locator("h1")));
    await shot("editor");
    if (!(await inspector.isVisible())) await page.getByRole("button", { name: "Inspector" }).tap();
    await shot("inspector");
    await page.getByRole("button", { name: "Inspector" }).tap();
    await page.getByRole("button", { name: "Export", exact: true }).first().tap();
    await expect(dialog(page)).toBeVisible();
    await shot("export");
    await closeDialog(page);
  }
});
