/** Every kind of work: from the first click to an editor that is set up for it, and back again. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

interface Stored {
  meta: { name: string; kind: string; workspace?: string };
  pageOrder: string[];
  pages: Record<string, { artboard?: { width: number; height: number }; notes?: string }>;
  nodes: Record<string, unknown>;
  assets: Record<string, { storage: { width: number; height: number } }>;
  compositions?: Record<string, { width: number; height: number; fps: number; duration: number }>;
  scenes?: Record<string, { objects: Record<string, { type: string }> }>;
}

const stored = (page: Page) =>
  page.evaluate(
    (key) =>
      new Promise<Stored>((resolve, reject) => {
        const open = indexedDB.open("rune");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const get = open.result.transaction("documents").objectStore("documents").get(key);
          get.onsuccess = () => resolve(get.result as Stored);
          get.onerror = () => reject(get.error);
        };
      }),
    page.url().split("#/p/")[1] ?? "",
  );

/** From the list of the kinds of work on an empty home. */
async function start(page: Page, label: string, template?: string) {
  await page.goto("/");
  await page.getByRole("button", { name: new RegExp(`^${label}( |$)`) }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await expect(dialog.getByRole("radio", { name: label, exact: true })).toBeChecked();
  if (template) await dialog.locator(`.template-card[data-template="${template}"]`).click();
  await dialog.getByRole("button", { name: "Create" }).click();
  // A scene loads the 3D engine first.
  await expect(page.getByRole("button", { name: `Workspace: ${label}` })).toBeVisible({
    timeout: 30_000,
  });
}

const tools = (page: Page) => page.getByRole("toolbar", { name: "Tools", exact: true });
const layerTools = (page: Page) => page.getByRole("toolbar", { name: "Layer tools" });
const photo = (page: Page) => page.getByRole("dialog", { name: "Choose a photo" });

interface Space {
  id: string;
  label: string;
  template: string;
  pages: string;
  opens: "canvas" | "vector" | "film";
  /** Names in its tool column that other workspaces do not all have. */
  own: string[];
}
const SPACES: Space[] = [
  {
    id: "website",
    label: "Website",
    template: "restaurant",
    pages: "Pages",
    opens: "canvas",
    own: ["Sections", "Button"],
  },
  {
    id: "app",
    label: "App and UI",
    template: "ui-banking",
    pages: "Screens",
    opens: "canvas",
    own: ["New screen", "UI kit"],
  },
  {
    id: "email",
    label: "Email",
    template: "gfx-email-news",
    pages: "Emails",
    opens: "canvas",
    own: ["Button", "Graphics"],
  },
  {
    id: "logo",
    label: "Logo and brand",
    template: "gfx-logo-monogram",
    pages: "Artboards",
    opens: "vector",
    own: ["Pen", "Shapes and icons"],
  },
  {
    id: "social",
    label: "Social media",
    template: "gfx-launch",
    pages: "Artboards",
    opens: "canvas",
    own: ["Safe areas", "New artboard"],
  },
  {
    id: "ads",
    label: "Ads and banners",
    template: "gfx-ad-coffee",
    pages: "Artboards",
    opens: "canvas",
    own: ["Other size", "Button"],
  },
  {
    id: "photo",
    label: "Photo editing",
    template: "gfx-photo-print",
    pages: "Artboards",
    opens: "canvas",
    own: ["Choose photo"],
  },
  {
    id: "illustration",
    label: "Illustration",
    template: "gfx-art-landscape",
    pages: "Artboards",
    opens: "vector",
    own: ["Pen", "Pencil", "Eyedropper"],
  },
  {
    id: "video",
    label: "Video",
    template: "film-travel",
    pages: "Artboards",
    opens: "film",
    own: ["Add footage", "Add sound"],
  },
  {
    id: "motion",
    label: "Motion graphics",
    template: "film-logo",
    pages: "Artboards",
    opens: "film",
    own: ["Add rectangle", "Add particles"],
  },
  {
    id: "three-d",
    label: "3D",
    template: "film-3d-shapes",
    pages: "Artboards",
    opens: "film",
    own: ["Add 3D text", "Add 3D model"],
  },
  {
    id: "pattern",
    label: "Pattern and texture",
    template: "gfx-pattern-scales",
    pages: "Artboards",
    opens: "canvas",
    own: ["Colours and type", "Layout grid", "Repeat preview"],
  },
  {
    id: "presentation",
    label: "Presentation",
    template: "gfx-deck-pitch",
    pages: "Slides",
    opens: "canvas",
    own: ["New slide", "Speaker view"],
  },
  {
    id: "print",
    label: "Print",
    template: "gfx-poster-jazz",
    pages: "Pages",
    opens: "canvas",
    own: ["Layout grid", "Pencil"],
  },
  {
    id: "document",
    label: "Document",
    template: "gfx-report",
    pages: "Pages",
    opens: "canvas",
    own: ["New page", "Frame"],
  },
  {
    id: "packaging",
    label: "Packaging",
    template: "gfx-pack-jar",
    pages: "Labels",
    opens: "canvas",
    own: ["Layout grid", "Graphics"],
  },
];

async function setUpFor(page: Page, space: Space) {
  await expect(page.getByRole("region", { name: space.pages, exact: true })).toBeVisible();
  const column = space.opens === "film" ? layerTools(page) : tools(page);
  for (const name of space.own) {
    // Things to draw with are chosen like radio buttons, everything else is pressed.
    const button = column.getByRole("button", { name, exact: true });
    await expect(button.or(column.getByRole("radio", { name, exact: true }))).toBeVisible();
  }
}

for (const space of SPACES) {
  test(`${space.label}: from the start to its own tools, and again after a reload`, async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await start(page, space.label, space.template);
    if (space.opens === "vector") {
      await expect(page.locator(".ve")).toBeVisible();
      await page.getByRole("button", { name: "Done", exact: true }).click();
    }
    if (space.opens === "film")
      await expect(page.getByTestId("stage")).toBeVisible({ timeout: 30_000 });
    await setUpFor(page, space);
    // The templates for photos bring one along, so nobody is asked for it.
    await expect(photo(page)).toHaveCount(0);

    const doc = await stored(page);
    expect(doc.meta.workspace).toBe(space.id);
    const films = Object.values(doc.compositions ?? {});
    expect(films).toHaveLength(space.opens === "film" ? 1 : 0);
    if (space.opens === "film") expect(films[0]).toMatchObject({ width: 1920, height: 1080 });

    await page.reload();
    await expect(page.getByRole("button", { name: `Workspace: ${space.label}` })).toBeVisible({
      timeout: 30_000,
    });
    if (space.opens === "film")
      await expect(page.getByTestId("stage")).toBeVisible({ timeout: 30_000 });
    else await expect(page.locator(".ve")).toHaveCount(0);
    await setUpFor(page, space);

    await page.goto("/");
    await expect(page.locator(".project-meta").getByText(space.label, { exact: true })).toBeVisible(
      { timeout: 30_000 },
    );
  });
}

test("blank photo project: asks for a photo each time until it has one", async ({ page }) => {
  await start(page, "Photo editing");
  await photo(page).getByRole("button", { name: "Not now" }).click();
  await expect(photo(page)).toHaveCount(0);
  await expect(
    tools(page).getByRole("button", { name: "Choose photo", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(photo(page)).toBeVisible({ timeout: 30_000 });
});

test("blank 3D: a scene with light, camera and a solid", async ({ page }) => {
  await start(page, "3D");
  await expect(page.getByTestId("stage")).toBeVisible({ timeout: 30_000 });
  const doc = await stored(page);
  const types = Object.values(Object.values(doc.scenes ?? {})[0]?.objects ?? {}).map((o) => o.type);
  expect(types.sort()).toEqual(["camera", "light", "shape"]);
});

test("a project moves to another workspace and back in one step each", async ({ page }) => {
  await start(page, "Print", "gfx-poster-jazz");
  const before = await stored(page);
  const switchTo = async (label: string) => {
    await page.getByRole("button", { name: /^Workspace: / }).click();
    await page.getByRole("menuitemradio", { name: label, exact: true }).click();
    await expect(page.getByRole("button", { name: `Workspace: ${label}` })).toBeVisible();
  };
  await switchTo("Presentation");
  await expect(page.getByRole("region", { name: "Slides", exact: true })).toBeVisible();
  await switchTo("Motion graphics");
  await expect(page.getByTestId("stage")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await stored(page)).meta.workspace).toBe("motion");
  expect(Object.keys((await stored(page)).nodes)).toEqual(Object.keys(before.nodes));

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Workspace: Presentation" })).toBeVisible();
  await expect(page.getByTestId("stage")).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Workspace: Print" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
  await expect.poll(async () => (await stored(page)).compositions ?? {}).toEqual({});
});

test("tools outside the column are under All tools, and take a place while in hand", async ({
  page,
}) => {
  await start(page, "Social media", "gfx-launch");
  const column = tools(page);
  await expect(column.getByRole("radio", { name: "Button", exact: true })).toHaveCount(0);
  await column.getByRole("button", { name: "All tools" }).click();
  await page.getByRole("menuitem", { name: "Button" }).click();
  await expect(column.getByRole("radio", { name: "Button", exact: true })).toBeChecked();
  // Names go and stay gone.
  await expect(column.getByText("Text", { exact: true })).toBeVisible();
  await column.getByRole("button", { name: "Hide names" }).click();
  await expect(column.getByText("Text", { exact: true })).toBeHidden();
  await page.reload();
  await expect(column.getByRole("button", { name: "Show names" })).toBeVisible();
});

test("the whole tool column fits a window 700 px high", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 700 });
  for (const { label, template, opens } of SPACES.filter((s) =>
    ["website", "app", "presentation"].includes(s.id),
  )) {
    expect(opens).toBe("canvas");
    await page.goto("/");
    await page.getByRole("button", { name: "New project" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    await dialog.getByText(label, { exact: true }).click();
    await dialog.locator(`.template-card[data-template="${template}"]`).click();
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(tools(page)).toBeVisible();
    const spare = await tools(page).evaluate((e) => [
      e.scrollHeight - e.clientHeight,
      innerHeight - e.getBoundingClientRect().bottom,
    ]);
    expect(spare[0], label).toBeLessThanOrEqual(0);
    expect(spare[1], label).toBeGreaterThanOrEqual(0);
  }
});

test("panels change sides, are remembered per workspace and reset", async ({ page }) => {
  await start(page, "Print", "gfx-poster-jazz");
  const left = page.locator(".panel-left");
  const right = page.locator(".panel-right");
  const x = async (l: typeof left) => (await l.boundingBox())?.x ?? -1;
  const menu = async (name: string) => {
    await page.getByRole("button", { name: "Arrange panels" }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  expect(await x(left)).toBeLessThan(await x(right));
  await menu("Inspector on the left");
  await expect.poll(() => x(right)).toBeLessThan(500);
  // Both on one side: layers outside, inspector next to it, neither covering the other.
  const l = await left.boundingBox();
  const r = await right.boundingBox();
  expect((l?.x ?? 0) + (l?.width ?? 0)).toBeLessThanOrEqual((r?.x ?? 0) + 1);
  await menu("Pages on the right");
  await expect.poll(() => x(left)).toBeGreaterThan(900);

  // The handle is on the inner edge, and pulling it inwards makes the panel wider.
  const handle = page.getByRole("separator", { name: "Width of the sidebar" });
  const width = (await left.boundingBox())?.width ?? 0;
  await handle.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  expect((await left.boundingBox())?.width).toBeCloseTo(width + 40, 0);
  await menu("Hide inspector");
  await expect(right).toBeHidden();

  await page.reload();
  await expect(left).toBeVisible();
  expect(await x(left)).toBeGreaterThan(900);
  await expect(right).toBeHidden();

  // Another workspace has an arrangement of its own.
  await page.getByRole("button", { name: /^Workspace: / }).click();
  await page.getByRole("menuitemradio", { name: "Packaging" }).click();
  await expect(right).toBeVisible();
  expect(await x(left)).toBeLessThan(100);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => x(left)).toBeGreaterThan(900);
  await menu("Reset");
  await expect(right).toBeVisible();
  expect(await x(left)).toBeLessThan(100);
});

test("speaker view: keys, notes that stay, and a window for the audience", async ({ page }) => {
  await start(page, "Presentation", "gfx-deck-pitch");
  const open = () => tools(page).getByRole("button", { name: "Speaker view" }).click();
  await open();
  const view = page.getByRole("dialog", { name: "Speaker view" });
  await expect(view.getByRole("status")).toHaveText("Slide 1 of 6");
  await page.keyboard.press("ArrowRight");
  await expect(view.getByRole("status")).toHaveText("Slide 2 of 6");
  await view.getByRole("textbox", { name: "Notes" }).fill("Pause here.");
  const [audience] = await Promise.all([
    page.waitForEvent("popup"),
    view.getByRole("button", { name: "Audience window" }).click(),
  ]);
  const slide = audience.frameLocator("iframe").locator("body");
  await expect(slide).toContainText("Leaks hide until they are expensive");
  await view.getByRole("button", { name: "Next slide" }).click();
  await expect(slide).toContainText("Hear the leak");
  await view.getByRole("button", { name: "Close speaker view" }).click();
  await expect.poll(() => audience.isClosed()).toBe(true);
  await expect
    .poll(async () => {
      const doc = await stored(page);
      return doc.pages[doc.pageOrder[1] ?? ""]?.notes;
    })
    .toBe("Pause here.");
});

test("photo: a chosen picture keeps its size, opens for editing and shapes the artboard", async ({
  page,
}) => {
  await start(page, "Photo editing");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    photo(page).getByRole("button", { name: "Choose a file or drop it here" }).click(),
  ]);
  const png = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 5000;
    canvas.height = 3000;
    const c = canvas.getContext("2d");
    if (c) {
      c.fillStyle = "#c2410c";
      c.fillRect(0, 0, 5000, 3000);
    }
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  await chooser.setFiles({
    name: "beach.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(photo(page)).toHaveCount(0);
  await expect
    .poll(async () => Object.values((await stored(page)).pages)[0]?.artboard)
    .toEqual({ width: 2400, height: 1440 });
  // Not shrunk, as pictures placed in a page are.
  const [asset] = Object.values((await stored(page)).assets);
  expect(asset?.storage).toMatchObject({ width: 5000, height: 3000 });
  await page.getByRole("button", { name: "Close without saving" }).click({ timeout: 30_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("pattern: the repeat preview shows the tile edge to edge", async ({ page }) => {
  await start(page, "Pattern and texture", "gfx-pattern-terrazzo");
  await tools(page).getByRole("button", { name: "Repeat preview" }).click();
  const dialog = page.getByRole("dialog", { name: "Repeat preview" });
  await expect(dialog.locator("iframe")).toHaveCount(9);
  await dialog.getByRole("radio", { name: "2 × 2" }).click();
  await expect(dialog.locator("iframe")).toHaveCount(4);
});
