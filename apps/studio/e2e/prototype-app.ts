/** One prototype that is clicked through in the preview and at its published address. */
import { expect, type FrameLocator, type Page } from "@playwright/test";
import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { importProject } from "./import-project.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;
export const PHONE = { width: 390, height: 844 };

/**
 * "Trips" is longer than a phone; "Lisbon" lies behind it and "Filter" is a sheet from below. When
 * `complete`, it also begins with Trips instead of the first page, has a bar that stays, a push to
 * Lisbon, a sheet on hovering, and Lisbon leads back by itself.
 */
function prototype(complete: boolean) {
  const base = createDocument({ name: "Travel", kind: "ui", ids: sequentialIds() });
  const cover = base.pageOrder[0] as string;
  /** Elements of a frame lie on the sheet that fills it, as when they are drawn. */
  const sheet = (parentId: string, id: string, height: number, backgroundColor = "#ffffff") =>
    op("node.insert", {
      parentId,
      node: {
        type: "section",
        id,
        style: { base: { position: "relative", minHeight: height, backgroundColor } },
      },
    });
  const button = (parentId: string, id: string, label: string, top: number, more = {}) =>
    op("node.insert", {
      parentId,
      node: {
        type: "button",
        id,
        props: { label },
        style: { base: { position: "absolute", left: 20, top, width: 200, height: 44 } },
        ...more,
      },
    });
  const push = { kind: "push", from: "right", duration: 600 };
  const rise = { kind: "slide", from: "bottom", duration: 250 };
  const rule = (action: object) => [{ actions: [action] }];
  const made = commit(
    base,
    [
      op("page.update", { pageId: cover, name: "Cover", artboard: PHONE }),
      sheet(base.pages[cover]?.rootId as string, "n_coversh01", 844),
      button("n_coversh01", "n_cover00001", "Cover", 200),
      op("page.add", {
        pageId: "p_trips001",
        name: "Trips",
        slug: "trips",
        rootId: "n_tripsrt01",
        artboard: { width: 390, height: 1400 },
      }),
      op("page.add", {
        pageId: "p_detail01",
        name: "Lisbon",
        slug: "lisbon",
        rootId: "n_detail001",
        artboard: PHONE,
      }),
      op("page.add", {
        pageId: "p_sheet001",
        name: "Filter",
        slug: "filter",
        rootId: "n_sheetrt01",
        artboard: { width: 390, height: 300 },
      }),
      sheet("n_tripsrt01", "n_tripssh01", 1400),
      sheet("n_detail001", "n_detailsh1", 844),
      sheet("n_sheetrt01", "n_sheetsh01", 300, "#dfeee8"),
      button("n_sheetsh01", "n_apply00001", "Apply", 40),
      op("page.setOverlay", { pageId: "p_sheet001", overlay: { position: "bottom" } }),
      button(
        "n_tripssh01",
        "n_go00000001",
        "Lisbon",
        200,
        complete
          ? { interactions: { click: rule({ do: "go", href: "/lisbon", transition: push }) } }
          : {},
      ),
      button("n_tripssh01", "n_filter0001", "Filter", 300, {
        interactions: { hover: rule({ do: "open", pageId: "p_sheet001", transition: rise }) },
      }),
      button("n_tripssh01", "n_bar0000001", "Search", 780, complete ? { stays: true } : {}),
      button("n_detailsh1", "n_lisbon0001", "Lisbon in May", 200),
      op("node.setInteractions", {
        nodeId: "n_detail001",
        interactions: { delay: { after: 1800, rules: rule({ do: "back" }) } },
      }),
      ...(complete
        ? [
            op("settings.update", {
              prototype: { startPageId: "p_trips001", device: PHONE },
            }),
          ]
        : []),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(`${made.error.opType}: ${made.error.message}`);
  return made.doc;
}

export async function openPrototype(page: Page, complete = false) {
  await importProject(page, prototype(complete));
  await expect(page.locator(".canvas-frame-box").first()).toBeVisible();
}

export interface Walk {
  page: Page;
  /** Where the screens are drawn. */
  screen: Page | FrameLocator;
  /** How far the screen is scrolled. */
  scrolled: () => Promise<number>;
  /** Called when a screen has changed: how long the transition was, 0 without one. */
  moved: () => Promise<number>;
  shot: (name: string) => Promise<unknown>;
}

/** What a person does with it, the same in both places. */
export async function walkThrough({ page, screen, scrolled, moved, shot }: Walk) {
  const button = (name: string) => screen.getByRole("button", { name, exact: true });
  // It begins with its starting screen, not with the first page.
  await expect(button("Search")).toBeVisible();
  await expect(button("Cover")).toHaveCount(0);

  // It scrolls, and the bar stays in place.
  const bar = await button("Search").boundingBox();
  const first = (await button("Lisbon").boundingBox())!;
  await page.mouse.move(first.x + 30, first.y - 60);
  await page.mouse.wheel(0, 150);
  await expect.poll(scrolled).toBeGreaterThan(100);
  expect((await button("Search").boundingBox())?.y).toBeCloseTo(bar?.y ?? -1, 0);
  expect((await button("Lisbon").boundingBox())?.y).toBeLessThan(first.y - 50);
  await shot("scrolled");
  await page.mouse.wheel(0, -400);
  await expect.poll(scrolled).toBe(0);

  // The sheet comes up when the pointer reaches its button, and goes with Escape.
  const place = (await button("Filter").boundingBox())!;
  await page.mouse.move(place.x - 10, place.y + 10);
  await page.mouse.move(place.x + 20, place.y + 20, { steps: 4 });
  const sheet = screen.getByRole("dialog", { name: "Filter" });
  await expect(sheet).toBeVisible();
  await expect(button("Apply")).toBeVisible();
  // Its way up takes 250 ms.
  await page.waitForTimeout(500);
  await shot("sheet");
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  // By keyboard to the next screen, which pushes this one away and leads back by itself.
  await button("Lisbon").focus();
  await page.keyboard.press("Enter");
  await expect(button("Lisbon in May")).toBeVisible();
  expect(await moved()).toBe(600);
  await expect(button("Search")).toBeVisible({ timeout: 6000 });
  expect(await moved()).toBe(600);

  // Whoever wants less movement gets there at once.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await button("Lisbon").click();
  await expect(button("Lisbon in May")).toBeVisible();
  expect(await moved()).toBe(0);
  await expect(button("Search")).toBeVisible({ timeout: 6000 });
}
