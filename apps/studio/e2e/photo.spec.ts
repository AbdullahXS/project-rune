import { readFile } from "node:fs/promises";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { BUILT, expect, NEEDS_SOURCES, needs, test } from "./fixtures.ts";
import { canvas, createProject, undo, waitSaved } from "./helpers.ts";

test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  await needs(page, "drawing in a worker");
  // The app's own download, which can be driven, as in rune-file.spec.ts.
  await page.addInitScript(() => {
    (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker = undefined;
  });
});

type Rgba = [number, number, number, number];
const W = 400;
const H = 300;
/** Four plain quarters, so every tool has a known colour to start from. */
const QUARTERS = { nw: [200, 60, 40], ne: [60, 160, 80], sw: [50, 90, 200], se: [230, 210, 120] };

const file = (page: Page, width = W, height = H, type = "image/png") =>
  page
    .evaluate(
      ([w, h, q, t]) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d")!;
        const part = (rgb: number[], x: number, y: number) => {
          g.fillStyle = `rgb(${rgb.join(",")})`;
          g.fillRect(x * w, y * h, w / 2, h / 2);
        };
        part(q.nw!, 0, 0);
        part(q.ne!, 0.5, 0);
        part(q.sw!, 0, 0.5);
        part(q.se!, 0.5, 0.5);
        return c.toDataURL(t, 0.95).split(",")[1]!;
      },
      [width, height, QUARTERS as Record<string, number[]>, type] as const,
    )
    .then((data) => Buffer.from(data, "base64"));

async function placed(page: Page) {
  await createProject(page, "Photo");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "quarters.png",
    mimeType: "image/png",
    buffer: await file(page),
  });
  await page.getByRole("button", { name: /^Insert quarters/ }).click();
  await expect(canvas(page).locator("img")).toHaveAttribute("src", /^blob:/);
}
const stage = (page: Page) => page.getByTestId("photo-stage");
const settled = (page: Page) => expect(stage(page)).toHaveAttribute("aria-busy", "false");
async function opened(page: Page) {
  await placed(page);
  await canvas(page).locator("img").dblclick();
  await expect(stage(page)).toBeVisible();
  await expect(page.getByRole("list", { name: "Layers" }).getByRole("listitem")).toHaveCount(1);
  await settled(page);
}

/** Where a point of the picture lies on the screen. The whole picture is shown, with a margin. */
async function spot(page: Page, x: number, y: number, w = W, h = H) {
  const box = (await stage(page).boundingBox())!;
  const zoom = Math.min((box.width - 48) / w, (box.height - 48) / h, 4);
  return {
    x: box.x + (box.width - w * zoom) / 2 + x * zoom,
    y: box.y + (box.height - h * zoom) / 2 + y * zoom,
    zoom,
  };
}
/** The colour drawn on the screen at a point of the picture. */
async function seen(page: Page, x: number, y: number, w = W, h = H): Promise<Rgba> {
  await settled(page);
  const at = await spot(page, x, y, w, h);
  const box = (await stage(page).boundingBox())!;
  const read = () =>
    page.locator(".ph-canvas").evaluate(
      (el: HTMLCanvasElement, [px, py]) => {
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        const g = c.getContext("2d")!;
        const k = devicePixelRatio;
        g.drawImage(el, Math.floor(px! * k), Math.floor(py! * k), 1, 1, 0, 0, 1, 1);
        return [...g.getImageData(0, 0, 1, 1).data] as Rgba;
      },
      [at.x - box.x, at.y - box.y],
    );
  // Drawn by a worker: WebKit gives an empty picture until the new one has reached the screen. The
  // stage itself is never see-through.
  await expect.poll(async () => (await read())[3]).toBeGreaterThan(0);
  return read();
}
/** Within a few steps, for screens that round differently. */
async function near(page: Page, x: number, y: number, want: readonly number[], by = 3) {
  await expect
    .poll(async () => {
      const got = await seen(page, x, y);
      return want.every((v, i) => Math.abs(v - (got[i] as number)) <= by) ? "same" : got.join();
    })
    .toBe("same");
}
/** A pixel of the picture as the design shows it. */
const onPage = (page: Page, x: number, y: number) =>
  canvas(page)
    .locator("img")
    .evaluate(
      async (img: HTMLImageElement, [x, y]) => {
        await img.decode();
        const c = document.createElement("canvas");
        c.width = c.height = 1;
        const g = c.getContext("2d")!;
        g.drawImage(img, x!, y!, 1, 1, 0, 0, 1, 1);
        return [...g.getImageData(0, 0, 1, 1).data, img.naturalWidth, img.naturalHeight];
      },
      [x, y],
    );
const tool = (page: Page, name: string) => page.getByRole("radio", { name, exact: true }).click();
const menu = async (page: Page, name: string, item: string | RegExp) => {
  await page.getByRole("banner").getByRole("button", { name, exact: true }).click();
  await page.getByRole("menuitem", { name: item }).click();
};
const amount = async (page: Page, name: string, value: string) => {
  const field = page.getByRole("textbox", { name: `${name} value`, exact: true });
  await field.fill(value);
  await field.press("Tab");
};
async function drag(page: Page, points: [number, number][], keys: string[] = []) {
  const at = await Promise.all(points.map(([x, y]) => spot(page, x, y)));
  await page.mouse.move(at[0]!.x, at[0]!.y);
  for (const k of keys) await page.keyboard.down(k);
  await page.mouse.down();
  for (const p of at.slice(1)) await page.mouse.move(p.x, p.y, { steps: 6 });
  await page.mouse.up();
  for (const k of keys) await page.keyboard.up(k);
  await settled(page);
}
const click = async (page: Page, x: number, y: number, keys: string[] = []) => {
  const at = await spot(page, x, y);
  for (const k of keys) await page.keyboard.down(k);
  await page.mouse.click(at.x, at.y);
  for (const k of keys) await page.keyboard.up(k);
  await settled(page);
};
const ink = (page: Page, hex: string) =>
  page
    .getByRole("button", { name: /^Colour: #/ })
    .click()
    .then(async () => {
      const field = page.getByRole("dialog", { name: "Colour" }).getByRole("textbox").first();
      await field.fill(hex);
      await field.press("Enter");
      await page.keyboard.press("Escape");
    });

test("opens on double-click, paints, and brings the result back; layers survive a reload", async ({
  page,
}) => {
  await opened(page);
  await near(page, 100, 75, QUARTERS.nw);
  await near(page, 300, 225, QUARTERS.se);

  await page.getByRole("button", { name: "New layer" }).click();
  await tool(page, "Brush");
  await amount(page, "Hardness", "100");
  await drag(page, [
    [60, 75],
    [140, 75],
  ]);
  await near(page, 100, 75, [0, 0, 0]);
  await near(page, 100, 130, QUARTERS.nw);

  await page.getByRole("button", { name: "Undo" }).click();
  await near(page, 100, 75, QUARTERS.nw);
  await page.getByRole("button", { name: "Redo" }).click();
  await near(page, 100, 75, [0, 0, 0]);

  await page.getByRole("button", { name: "Done" }).click();
  await expect(stage(page)).toBeHidden();
  await expect.poll(async () => (await onPage(page, 100, 75)).slice(0, 3)).toEqual([0, 0, 0]);
  expect((await onPage(page, 300, 75)).slice(0, 3)).toEqual(QUARTERS.ne);

  await waitSaved(page);
  await page.reload();
  // Loading may take a while on a busy machine; a picture that is gone never gets here.
  await expect(canvas(page).locator("img")).toHaveAttribute("src", /^blob:/, { timeout: 30_000 });
  await expect.poll(async () => (await onPage(page, 100, 75)).slice(0, 3)).toEqual([0, 0, 0]);
  await canvas(page).locator("img").dblclick();
  const layers = page.getByRole("list", { name: "Layers" }).getByRole("listitem");
  await expect(layers).toHaveCount(2);
  await layers.first().getByRole("button", { name: /^Hide/ }).click();
  await near(page, 100, 75, QUARTERS.nw);
  await page.getByRole("button", { name: "Done" }).click();
  await expect.poll(async () => (await onPage(page, 100, 75)).slice(0, 3)).toEqual(QUARTERS.nw);
  // The whole visit is one step for the design.
  await undo(page);
  await expect.poll(async () => (await onPage(page, 100, 75)).slice(0, 3)).toEqual([0, 0, 0]);

  // Back to the original leaves nothing of the editing behind.
  await canvas(page).locator("img").dblclick();
  await expect(layers).toHaveCount(2);
  await menu(page, "Picture", "Back to the original");
  await expect(layers).toHaveCount(1);
  await near(page, 100, 75, QUARTERS.nw);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(stage(page)).toBeHidden();
  await expect.poll(async () => (await onPage(page, 100, 75)).slice(0, 3)).toEqual(QUARTERS.nw);
  await waitSaved(page);
  const kept = await page.evaluate(
    () =>
      new Promise<unknown[]>((resolve, reject) => {
        const open = indexedDB.open("rune");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction("documents").objectStore("documents").getAll();
          all.onsuccess = () =>
            resolve(all.result.flatMap((d) => Object.values(d.assets).map((a: any) => a.layers)));
        };
      }),
  );
  expect(kept).toEqual([undefined]);
});

test("brushes: eraser, clone, healing, spot, dodge, burn, smudge, red eye", async ({ page }) => {
  await opened(page);
  await test.step("eraser", async () => {
    await tool(page, "Eraser");
    await drag(page, [
      [60, 75],
      [140, 75],
    ]);
    // The squares behind a clear part are white or light grey.
    await expect.poll(async () => (await seen(page, 100, 75))[0]).toBeGreaterThan(210);
    const [r, g, b] = await seen(page, 100, 75);
    expect(r).toBe(g);
    expect(g).toBe(b);
    await page.keyboard.press("ControlOrMeta+z");
    await near(page, 100, 75, QUARTERS.nw);
  });
  await test.step("clone stamp", async () => {
    await tool(page, "Clone stamp");
    await amount(page, "Hardness", "100");
    await click(page, 100, 75);
    await expect(page.getByRole("alert")).toContainText("Alt-click");
    await click(page, 300, 75, ["Alt"]);
    await drag(page, [
      [100, 75],
      [120, 75],
    ]);
    await near(page, 110, 75, QUARTERS.ne);
    await near(page, 40, 75, QUARTERS.nw);
  });
  await test.step("spot heal takes the patch away again", async () => {
    await tool(page, "Spot heal");
    await amount(page, "Size", "130");
    await drag(page, [
      [100, 75],
      [122, 75],
    ]);
    await near(page, 110, 75, QUARTERS.nw, 6);
  });
  await test.step("healing brush keeps the colour of its surroundings", async () => {
    await tool(page, "Healing brush");
    // An even place copied onto an even place of another colour: nothing to see.
    await click(page, 300, 225, ["Alt"]);
    await drag(page, [
      [100, 225],
      [120, 225],
    ]);
    await near(page, 110, 225, QUARTERS.sw, 6);
  });
  await test.step("dodge and burn", async () => {
    await tool(page, "Dodge");
    await amount(page, "Hardness", "100");
    await amount(page, "Exposure", "100");
    await drag(page, [
      [290, 75],
      [310, 75],
    ]);
    expect((await seen(page, 300, 75))[1]).toBeGreaterThan(QUARTERS.ne[1]! + 10);
    await tool(page, "Burn");
    await drag(page, [
      [290, 225],
      [310, 225],
    ]);
    expect((await seen(page, 300, 225))[0]).toBeLessThan(QUARTERS.se[0]! - 5);
  });
  await test.step("smudge carries colour along", async () => {
    await tool(page, "Smudge");
    await amount(page, "Strength", "95");
    await amount(page, "Hardness", "100");
    await drag(page, [
      [60, 130],
      [60, 170],
    ]);
    const [r, , b] = await seen(page, 60, 168);
    expect(r).toBeGreaterThan(QUARTERS.sw[0]! + 25);
    expect(b).toBeLessThan(QUARTERS.sw[2]! - 15);
  });
  await test.step("red eye", async () => {
    await page.getByRole("button", { name: "New layer" }).click();
    await tool(page, "Brush");
    await ink(page, "#e01010");
    await amount(page, "Hardness", "100");
    await click(page, 200, 250);
    await near(page, 200, 250, [224, 16, 16]);
    await tool(page, "Red eye");
    await amount(page, "Size", "60");
    await click(page, 200, 250);
    await expect.poll(async () => (await seen(page, 200, 250))[0]).toBeLessThan(80);
  });
});

test("a photograph in Display P3 keeps colours that sRGB has not", async ({ page }) => {
  test.skip(
    !(await page.evaluate(
      () =>
        document
          .createElement("canvas")
          .getContext("2d", { colorSpace: "display-p3" })
          ?.getContextAttributes?.().colorSpace === "display-p3",
    )),
    "this browser has no canvas in Display P3",
  );
  await createProject(page, "Wide");
  const wide = await page.evaluate(async () => {
    const c = new OffscreenCanvas(400, 300);
    const g = c.getContext("2d", { colorSpace: "display-p3" })!;
    g.fillStyle = "color(display-p3 1 0 0)";
    g.fillRect(0, 0, 400, 300);
    const bytes = new Uint8Array(await (await c.convertToBlob()).arrayBuffer());
    return [...bytes];
  });
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({
    name: "wide.png",
    mimeType: "image/png",
    buffer: Buffer.from(wide),
  });
  await page.getByRole("button", { name: /^Insert wide/ }).click();
  await expect(canvas(page).locator("img")).toHaveAttribute("src", /^blob:/);
  await canvas(page).locator("img").dblclick();
  await expect(stage(page)).toBeVisible();
  await settled(page);
  await page.getByRole("button", { name: "New layer" }).click();
  await tool(page, "Brush");
  await amount(page, "Hardness", "100");
  await ink(page, "#ff0000");
  await drag(page, [
    [60, 75],
    [140, 75],
  ]);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(stage(page)).toBeHidden();
  const inWide = (x: number, y: number) =>
    canvas(page)
      .locator("img")
      .evaluate(
        async (img: HTMLImageElement, [x, y]) => {
          await img.decode();
          const c = document.createElement("canvas");
          c.width = c.height = 1;
          const g = c.getContext("2d", { colorSpace: "display-p3" })!;
          g.drawImage(img, x!, y!, 1, 1, 0, 0, 1, 1);
          return [...g.getImageData(0, 0, 1, 1, { colorSpace: "display-p3" }).data].slice(0, 3);
        },
        [x, y],
      );
  const close = async (x: number, y: number, want: number[]) =>
    expect
      .poll(async () => {
        const got = await inWide(x, y);
        return want.every((v, i) => Math.abs(v - got[i]!) <= 4) ? "same" : got.join();
      })
      .toBe("same");
  // The red of the palette is the red of sRGB, duller than the one around it.
  await close(100, 75, [234, 51, 35]);
  await close(300, 225, [255, 0, 0]);

  // A page exported as a picture has them too: the pixels of this red, counted.
  await waitSaved(page);
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  for (const format of ["PNG", "JPEG", "WebP"]) {
    const choice = dialog.getByRole("radio", { name: format, exact: true });
    // Offered only where the browser can write it.
    if (format === "WebP" && !(await choice.count())) continue;
    await choice.check();
    const saved = page.waitForEvent("download", { timeout: 60_000 });
    await dialog.getByRole("button", { name: "Export file" }).click();
    const bytes = (await readFile((await (await saved).path())!)).toString("base64");
    const many = await page.evaluate(async (data) => {
      const blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]);
      const image = await createImageBitmap(blob);
      const c = new OffscreenCanvas(image.width, image.height);
      const g = c.getContext("2d", { colorSpace: "display-p3" })!;
      g.drawImage(image, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height, { colorSpace: "display-p3" }).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4)
        if (px[i]! > 248 && px[i + 1]! < 14 && px[i + 2]! < 14) n++;
      return n;
    }, bytes);
    expect(many, format).toBeGreaterThan(10_000);
  }
});

test("selections limit what is painted, and can be changed", async ({ page }) => {
  await opened(page);
  await page.getByRole("button", { name: "New layer" }).click();
  const fill = async () => {
    await page.keyboard.press("Alt+Delete");
    await settled(page);
  };
  const back = async () => {
    for (let i = 0; i < 2; i++) await page.keyboard.press("ControlOrMeta+z");
    await settled(page);
  };
  await test.step("rectangle, and invert", async () => {
    await tool(page, "Rectangle");
    await drag(page, [
      [50, 50],
      [150, 100],
    ]);
    await fill();
    await near(page, 100, 75, [0, 0, 0]);
    await near(page, 40, 75, QUARTERS.nw);
    await near(page, 100, 108, QUARTERS.nw);
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+Shift+i");
    await fill();
    await near(page, 100, 75, QUARTERS.nw);
    await near(page, 300, 225, [0, 0, 0]);
    await back();
    await page.keyboard.press("ControlOrMeta+z");
  });
  await test.step("ellipse, adding and taking away", async () => {
    await tool(page, "Ellipse");
    await drag(page, [
      [50, 50],
      [150, 100],
    ]);
    await tool(page, "Rectangle");
    await drag(
      page,
      [
        [250, 50],
        [350, 100],
      ],
      ["Shift"],
    );
    await drag(
      page,
      [
        [90, 40],
        [110, 110],
      ],
      ["Alt"],
    );
    await fill();
    await near(page, 70, 75, [0, 0, 0]);
    await near(page, 52, 52, QUARTERS.nw);
    await near(page, 300, 75, [0, 0, 0]);
    await near(page, 100, 75, QUARTERS.nw);
    await page.keyboard.press("ControlOrMeta+z");
    await page.keyboard.press("ControlOrMeta+d");
  });
  await test.step("lasso and polygon lasso", async () => {
    await tool(page, "Lasso");
    await drag(page, [
      [50, 50],
      [150, 50],
      [150, 120],
      [50, 120],
    ]);
    await fill();
    await near(page, 100, 80, [0, 0, 0]);
    await near(page, 170, 80, QUARTERS.nw);
    await back();
    await tool(page, "Polygon lasso");
    for (const [x, y] of [
      [250, 50],
      [350, 50],
    ] as const)
      await click(page, x, y);
    const last = await spot(page, 350, 120);
    await page.mouse.dblclick(last.x, last.y);
    await settled(page);
    await fill();
    await near(page, 330, 70, [0, 0, 0]);
    await near(page, 260, 110, QUARTERS.ne);
    await back();
  });
  await test.step("magnetic lasso keeps to the edge", async () => {
    await page
      .getByRole("list", { name: "Layers" })
      .getByRole("button", { name: "quarters", exact: true })
      .click();
    await tool(page, "Magnetic lasso");
    // Clicked a few pixels off the borders between the quarters.
    await click(page, 20, 20);
    for (const [x, y] of [
      [196, 20],
      [197, 90],
      [198, 146],
      [100, 147],
      [20, 146],
    ] as const) {
      const at = await spot(page, x, y);
      await page.mouse.move(at.x, at.y, { steps: 4 });
      await settled(page);
      await page.mouse.click(at.x, at.y);
      await settled(page);
    }
    await page.keyboard.press("Enter");
    await settled(page);
    await fill();
    await near(page, 100, 80, [0, 0, 0]);
    await near(page, 210, 80, QUARTERS.ne);
    await near(page, 100, 160, QUARTERS.sw);
    await back();
  });
  await test.step("magic wand, colour range and subject", async () => {
    await tool(page, "Magic wand");
    await click(page, 100, 225);
    await fill();
    await near(page, 5, 295, [0, 0, 0]);
    await near(page, 195, 155, [0, 0, 0]);
    await near(page, 205, 155, QUARTERS.se);
    await near(page, 100, 145, QUARTERS.nw);
    await back();
    await tool(page, "Colour range");
    await click(page, 300, 75);
    await fill();
    await near(page, 395, 5, [0, 0, 0]);
    await near(page, 100, 75, QUARTERS.nw);
    await back();
  });
  await test.step("grow and shrink by exact pixels, then to a mask", async () => {
    await tool(page, "Rectangle");
    await drag(page, [
      [50, 50],
      [150, 100],
    ]);
    await menu(page, "Select", "Shrink…");
    await amount(page, "By", "10");
    await page.getByRole("dialog").getByRole("button", { name: "Apply" }).click();
    await settled(page);
    await menu(page, "Select", "Make a mask");
    await settled(page);
    // Only the masked part of the layer is left.
    expect((await seen(page, 54, 75))[0]).toBeGreaterThan(210);
    await near(page, 66, 75, QUARTERS.nw);
    await expect(page.getByRole("button", { name: "Mask of quarters" })).toBeVisible();
  });
});

test("adjustments, curves, filters, masks, blend modes and groups stay editable", async ({
  page,
}) => {
  await opened(page);
  const row = (name: string) =>
    page.getByRole("list", { name: "Layers" }).getByRole("button", { name, exact: true });
  await test.step("invert", async () => {
    await menu(page, "Adjust", "Invert");
    await near(
      page,
      100,
      75,
      QUARTERS.nw.map((v) => 255 - v),
    );
    await page.getByRole("button", { name: "Hide Invert" }).click();
    await near(page, 100, 75, QUARTERS.nw);
  });
  await test.step("threshold", async () => {
    await menu(page, "Adjust", "Threshold");
    // Brightness of the quarters: 88, 133, 90, 208.
    await near(page, 100, 75, [0, 0, 0]);
    await near(page, 300, 75, [255, 255, 255]);
    await amount(page, "Level", "150");
    await near(page, 300, 75, [0, 0, 0]);
    await near(page, 300, 225, [255, 255, 255]);
    await page.getByRole("button", { name: "Delete layer" }).click();
    await near(page, 100, 75, QUARTERS.nw);
  });
  await test.step("levels", async () => {
    await menu(page, "Adjust", "Levels");
    await amount(page, "White", "200");
    await near(page, 100, 75, [255, 77, 51]);
    // One step for a typed value: undo takes it back whole.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Undo" }).click();
    await near(page, 100, 75, QUARTERS.nw);
    await page.getByRole("button", { name: "Delete layer" }).click();
  });
  await test.step("curves by dragging", async () => {
    await menu(page, "Adjust", "Curves");
    const curve = (await page.getByTestId("photo-curve").boundingBox())!;
    await page.mouse.move(curve.x + curve.width / 2, curve.y + curve.height / 2);
    await page.mouse.down();
    await page.mouse.move(curve.x + curve.width / 2, curve.y + curve.height / 4, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await seen(page, 300, 75))[1]).toBeGreaterThan(200);
    await page.getByRole("button", { name: "Delete layer" }).click();
  });
  await test.step("a filter, its settings and its switch", async () => {
    await row("quarters").click();
    await menu(page, "Filter", "Gaussian blur");
    await amount(page, "Radius", "20");
    const [r, g] = await seen(page, 200, 75);
    // Half way between the two quarters.
    expect(Math.abs(r - 130)).toBeLessThan(8);
    expect(Math.abs(g - 110)).toBeLessThan(8);
    await near(page, 60, 60, QUARTERS.nw, 5);
    await page.getByRole("button", { name: "Hide Gaussian blur" }).click();
    await near(page, 190, 75, QUARTERS.nw);
  });
  await test.step("blend mode, opacity and clipping", async () => {
    await page.getByRole("button", { name: "New layer" }).click();
    await ink(page, "#808080");
    await page
      .getByRole("application")
      .or(stage(page))
      .first()
      .focus()
      .catch(() => {});
    await menu(page, "Layer", "Fill with colour");
    await near(page, 100, 75, [128, 128, 128]);
    await page.getByRole("button", { name: "Blend: Normal" }).click();
    await page.getByRole("menuitem", { name: "Multiply" }).click();
    await near(
      page,
      100,
      75,
      QUARTERS.nw.map((v) => (v * 128) / 255),
    );
    const opacity = page.getByRole("region", { name: "Layer", exact: true });
    await opacity.getByRole("textbox", { name: "Opacity value" }).fill("50");
    await near(
      page,
      100,
      75,
      QUARTERS.nw.map((v) => v * (0.5 + 64 / 255)),
    );
  });
  await test.step("painting on a mask", async () => {
    await page.getByRole("button", { name: "Add mask" }).click();
    await page.keyboard.press("d");
    await tool(page, "Brush");
    await amount(page, "Hardness", "100");
    await click(page, 100, 75);
    await near(page, 100, 75, QUARTERS.nw);
  });
  await test.step("a group hides all that is in it", async () => {
    await menu(page, "Layer", /^Group/);
    await page.getByRole("button", { name: "Hide Group 1" }).click();
    await near(page, 300, 75, QUARTERS.ne);
  });
});

test("a stroke reaches the pointer while the hand rests", async ({ page }) => {
  await opened(page);
  await tool(page, "Brush");
  await amount(page, "Size", "10");
  await amount(page, "Hardness", "100");
  const [from, to] = [await spot(page, 40, 75), await spot(page, 160, 75)];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y);
  await near(page, 160, 75, [0, 0, 0]);
  await page.mouse.up();
});

test("a lookup table from a .cube file", async ({ page }) => {
  await opened(page);
  // Swaps red and blue.
  const rows = [];
  for (const b of [0, 1])
    for (const g of [0, 1]) for (const r of [0, 1]) rows.push(`${b} ${g} ${r}`);
  const chooser = page.waitForEvent("filechooser");
  await menu(page, "Adjust", "Lookup table (.cube)…");
  await (await chooser).setFiles({
    name: "swap.cube",
    mimeType: "text/plain",
    buffer: Buffer.from(`TITLE "Swap"\nLUT_3D_SIZE 2\n${rows.join("\n")}\n`),
  });
  await near(page, 100, 75, [...QUARTERS.nw].reverse());
  await amount(page, "Strength", "0");
  await near(page, 100, 75, QUARTERS.nw);
});

test("move, transform, crop, straighten and sizes", async ({ page }) => {
  await opened(page);
  await tool(page, "Rectangle");
  await drag(page, [
    [0, 0],
    [100, 100],
  ]);
  await page.keyboard.press("ControlOrMeta+j");
  await settled(page);
  await test.step("move", async () => {
    await tool(page, "Move");
    await drag(page, [
      [50, 50],
      [250, 50],
    ]);
    await near(page, 250, 50, QUARTERS.nw);
    await near(page, 320, 50, QUARTERS.ne);
    await page.keyboard.press("Shift+ArrowDown");
    await near(page, 250, 5, QUARTERS.ne);
    await near(page, 250, 105, QUARTERS.nw);
  });
  await test.step("transform with exact numbers", async () => {
    await tool(page, "Transform");
    const width = page.getByRole("textbox", { name: "Width", exact: true });
    await expect(width).toHaveValue("100");
    await width.fill("50");
    await width.press("Tab");
    await near(page, 215, 50, QUARTERS.ne);
    await near(page, 250, 50, QUARTERS.nw);
    await page.getByRole("button", { name: "Apply" }).click();
    await near(page, 285, 50, QUARTERS.ne);
    await near(page, 230, 50, QUARTERS.nw);
  });
  await test.step("perspective by its corners, taken back", async () => {
    await page.keyboard.press("ControlOrMeta+t");
    await page.getByRole("radio", { name: "Perspective" }).click();
    const corner = (await page.locator('[data-handle="p1"]').boundingBox())!;
    const to = await spot(page, 390, 60);
    await page.mouse.move(corner.x + 5, corner.y + 5);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    await near(page, 330, 62, QUARTERS.nw);
    await page.getByRole("button", { name: "Cancel" }).click();
    await near(page, 330, 62, QUARTERS.ne);
  });
  await test.step("crop to a square", async () => {
    await tool(page, "Crop");
    await page.getByRole("button", { name: /^Shape: / }).click();
    await page.getByRole("menuitem", { name: "1:1" }).click();
    await page.getByRole("button", { name: "Apply" }).click();
    await settled(page);
    await expect
      .poll(async () => (await seen(page, 50, 225, 300, 300)).slice(0, 3))
      .toEqual(QUARTERS.sw);
    await page.keyboard.press("ControlOrMeta+z");
    await near(page, 395, 5, QUARTERS.ne);
  });
  await test.step("straighten", async () => {
    await tool(page, "Crop");
    await page.getByRole("button", { name: /^Shape: / }).click();
    await page.getByRole("menuitem", { name: "As it is" }).click();
    await amount(page, "Straighten", "10");
    const w = await page.getByRole("textbox", { name: "Width", exact: true }).inputValue();
    expect(Number(w)).toBeLessThan(360);
    await page.getByRole("button", { name: "Apply" }).click();
    await settled(page);
    await page.keyboard.press("ControlOrMeta+z");
    await near(page, 395, 5, QUARTERS.ne);
  });
  await test.step("picture size reaches the design", async () => {
    await menu(page, "Picture", "Picture size…");
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "Width" }).fill("200");
    await expect(dialog.getByRole("textbox", { name: "Height" })).toHaveValue("150");
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(stage(page)).toBeHidden();
    await expect
      .poll(async () => await onPage(page, 150, 110))
      .toEqual([...QUARTERS.se, 255, 200, 150]);
  });
});

test("gradient, bucket, picked colours, fill from surroundings, text keys", async ({ page }) => {
  await opened(page);
  await tool(page, "Pick colour");
  await click(page, 300, 225);
  await expect(page.getByRole("button", { name: "Colour: #e6d278" })).toBeVisible();
  await page.keyboard.press("x");
  await expect(page.getByRole("button", { name: "Colour: #ffffff" })).toBeVisible();
  await page.keyboard.press("x");
  await test.step("bucket", async () => {
    await tool(page, "Bucket");
    await click(page, 100, 75);
    await near(page, 10, 10, QUARTERS.se);
    await near(page, 300, 75, QUARTERS.ne);
    await page.keyboard.press("ControlOrMeta+z");
  });
  await test.step("gradient", async () => {
    await page.keyboard.press("d");
    await tool(page, "Gradient");
    await drag(page, [
      [0, 150],
      [400, 150],
    ]);
    const [middle] = await seen(page, 200, 20);
    expect(Math.abs(middle - 128)).toBeLessThan(12);
    expect((await seen(page, 20, 280))[0]).toBeLessThan(30);
    await page.keyboard.press("ControlOrMeta+z");
  });
  await test.step("what is selected fills from around it", async () => {
    await tool(page, "Brush");
    await amount(page, "Hardness", "100");
    await click(page, 100, 75);
    await near(page, 100, 75, [0, 0, 0]);
    await tool(page, "Rectangle");
    await drag(page, [
      [55, 35],
      [145, 115],
    ]);
    await page.keyboard.press("Shift+Delete");
    await near(page, 100, 75, QUARTERS.nw, 6);
  });
  await test.step("keys choose tools and brush size", async () => {
    await page.keyboard.press("b");
    await expect(page.getByRole("radio", { name: "Brush", exact: true })).toBeChecked();
    const size = page.getByRole("textbox", { name: "Size value" });
    const before = await size.inputValue();
    await page.keyboard.press("]");
    expect(await size.inputValue()).not.toBe(before);
    for (const [key, name] of [
      ["e", "Eraser"],
      ["s", "Clone stamp"],
      ["j", "Healing brush"],
      ["m", "Rectangle"],
      ["l", "Lasso"],
      ["w", "Magic wand"],
      ["g", "Gradient"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(page.getByRole("radio", { name, exact: true })).toBeChecked();
    }
  });
  await test.step("a saved brush is there again", async () => {
    await tool(page, "Brush");
    await amount(page, "Size", "77");
    await page.getByRole("button", { name: "Save this brush" }).click();
    await page.getByRole("textbox", { name: "Brush name" }).fill("Seventy-seven");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await tool(page, "Eraser");
    await page.getByRole("button", { name: /^Brush: / }).click();
    await page.getByRole("menuitem", { name: "Seventy-seven" }).click();
    await expect(page.getByRole("textbox", { name: "Size value" })).toHaveValue("77 px");
  });
});

test("before and after, history, and leaving without saving", async ({ page }) => {
  await opened(page);
  await menu(page, "Adjust", "Invert");
  const inverted = QUARTERS.nw.map((v) => 255 - v);
  await near(page, 100, 75, inverted);
  await page.getByRole("button", { name: "Show the original" }).click();
  await near(page, 100, 75, QUARTERS.nw);
  await page.getByRole("button", { name: "Show the edited picture" }).click();
  await near(page, 100, 75, inverted);
  await page.getByRole("button", { name: "History" }).click();
  await page.getByRole("listitem").getByRole("button", { name: "Open", exact: true }).click();
  await near(page, 100, 75, QUARTERS.nw);
  await page
    .getByRole("listitem")
    .getByRole("button", { name: "Invert", exact: true })
    .last()
    .click();
  await near(page, 100, 75, inverted);
  await page.getByRole("button", { name: "Close without saving" }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(stage(page)).toBeHidden();
  expect((await onPage(page, 100, 75)).slice(0, 3)).toEqual(QUARTERS.nw);
});

test("layers travel in PSD and .rune files", async ({ page, browser }, testInfo) => {
  await opened(page);
  await page.getByRole("button", { name: "New layer" }).click();
  await tool(page, "Rectangle");
  await drag(page, [
    [50, 50],
    [150, 100],
  ]);
  await page.keyboard.press("Alt+Delete");
  await near(page, 100, 75, [0, 0, 0]);
  const saving = page.waitForEvent("download");
  await menu(page, "Picture", "Save as PSD…");
  const psd = testInfo.outputPath("layers.psd");
  await (await saving).saveAs(psd);
  await menu(page, "Layer", "Flatten");
  const rows = page.getByRole("list", { name: "Layers" }).getByRole("listitem");
  await expect(rows).toHaveCount(1);
  const chooser = page.waitForEvent("filechooser");
  await menu(page, "Picture", "Open PSD…");
  await (await chooser).setFiles(psd);
  await expect(rows).toHaveCount(2);
  await near(page, 100, 75, [0, 0, 0]);
  await rows.first().getByRole("button", { name: /^Hide/ }).click();
  await near(page, 100, 75, QUARTERS.nw);
  await rows.first().getByRole("button", { name: /^Show/ }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(stage(page)).toBeHidden();
  await waitSaved(page);

  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export .rune" }).click();
  const rune = testInfo.outputPath("layers.rune");
  await (await exported).saveAs(rune);
  // A browser that has never seen the project.
  const other = await browser.newContext();
  const fresh = await other.newPage();
  await fresh.goto(new URL("/", page.url()).href);
  const open = fresh.waitForEvent("filechooser");
  await fresh.getByRole("button", { name: "More", exact: true }).click();
  await fresh.getByRole("menuitem", { name: "Import .rune" }).click();
  await (await open).setFiles(rune);
  await expect.poll(async () => (await onPage(fresh, 100, 75)).slice(0, 3)).toEqual([0, 0, 0]);
  await canvas(fresh).locator("img").dblclick();
  await expect(fresh.getByRole("list", { name: "Layers" }).getByRole("listitem")).toHaveCount(2);
  await other.close();
});

test("words stay words, effects stay outside the pixels, and a layer holds a picture of its own", async ({
  page,
}, testInfo) => {
  await opened(page);
  const rows = page.getByRole("list", { name: "Layers" }).getByRole("listitem");
  await tool(page, "Text");
  await click(page, 60, 60);
  const words = page.getByRole("textbox", { name: "Text", exact: true });
  await expect(words).toBeFocused();
  // Fast typing loses no letter, though the picture follows later.
  await page.keyboard.type("Autumn market 1234567890");
  await expect(words).toHaveValue("Autumn market 1234567890");
  await words.selectText();
  await page.keyboard.type("MMM");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("MMM");
  await page.getByRole("button", { name: "Font", exact: false }).first().click();
  await page.getByRole("textbox", { name: "Search fonts" }).fill("Arial");
  await page.getByRole("button", { name: "Arial", exact: true }).click();
  await page.keyboard.press("Escape");
  await settled(page);
  /** How much of the picture's upper left quarter is not its own colour. */
  const covered = async () => {
    await settled(page);
    const box = (await stage(page).boundingBox())!;
    const from = await spot(page, 60, 40);
    const to = await spot(page, 160, 90);
    return page.locator(".ph-canvas").evaluate(
      (el: HTMLCanvasElement, [x, y, w, h]) => {
        const k = devicePixelRatio;
        const c = document.createElement("canvas");
        c.width = 100;
        c.height = 50;
        const g = c.getContext("2d")!;
        g.imageSmoothingEnabled = false;
        g.drawImage(el, x! * k, y! * k, w! * k, h! * k, 0, 0, 100, 50);
        const { data } = g.getImageData(0, 0, 100, 50);
        // Not on the screen yet, see `seen`.
        if (data[3] === 0) return 0;
        let many = 0;
        for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i]! - 200) > 60) many++;
        return many;
      },
      [from.x - box.x, from.y - box.y, to.x - from.x, to.y - from.y],
    );
  };
  await expect.poll(covered).toBeGreaterThan(100);
  const plain = await covered();
  // An outline makes them broader and can be taken away again.
  await menu(page, "Layer", "Outline");
  await page.getByRole("button", { name: /^Outline colour/ }).click();
  const field = page.getByRole("dialog", { name: "Outline colour" }).getByRole("textbox").first();
  await field.fill("#000000");
  await field.press("Enter");
  await page.keyboard.press("Escape");
  await expect.poll(covered).toBeGreaterThan(plain);
  await page.screenshot({ path: testInfo.outputPath("words-dark.png") });
  await page.getByRole("button", { name: "Hide Outline" }).click();
  await expect.poll(covered).toBe(plain);

  // Into a picture of its own, which is changed there and seen here.
  await menu(page, "Layer", "Nest");
  await expect(rows).toHaveCount(2);
  await expect(words).toBeHidden();
  await page.getByRole("button", { name: "Edit contents" }).click();
  const inside = page.getByRole("navigation", { name: "Contents of a layer" });
  await expect(inside).toContainText("MMM");
  await expect(rows).toHaveCount(1);
  await expect(words).toHaveValue("MMM");
  await page.screenshot({ path: testInfo.outputPath("inside.png") });
  await words.fill("MMMMMM");
  await settled(page);
  await inside.getByRole("button", { name: "Back" }).click();
  await expect(inside).toBeHidden();
  await expect(rows).toHaveCount(2);

  // Through a Photoshop file, and through the project.
  const saving = page.waitForEvent("download");
  await menu(page, "Picture", "Save as PSD…");
  const psd = testInfo.outputPath("words.psd");
  await (await saving).saveAs(psd);
  await menu(page, "Layer", "Flatten");
  const chooser = page.waitForEvent("filechooser");
  await menu(page, "Picture", "Open PSD…");
  await (await chooser).setFiles(psd);
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(stage(page)).toBeHidden();
  await canvas(page).locator("img").dblclick();
  await expect(rows).toHaveCount(2);
  await rows.first().getByRole("button", { name: "MMM" }).last().click();
  await page.getByRole("button", { name: "Edit contents" }).click();
  await expect(words).toHaveValue("MMMMMM");
  await inside.getByRole("button", { name: "Cancel" }).click();
  await expect(rows).toHaveCount(2);
});

test("16 bits a channel go in and come out", async ({ page }, testInfo) => {
  // A ramp in the dark of 400 steps, of which 8 bits have 7.
  const raw = Buffer.alloc((400 * 6 + 1) * 300);
  for (let y = 0; y < 300; y++)
    for (let x = 0; x < 400; x++)
      for (let c = 0; c < 3; c++)
        raw.writeUInt16BE(3000 + x * 4, y * (400 * 6 + 1) + 1 + x * 6 + c * 2);
  const part = (kind: string, data: Buffer) => {
    const out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length);
    out.write(kind, 4, "latin1");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(400);
  head.writeUInt32BE(300, 4);
  head.set([16, 2, 0, 0, 0], 8);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    part("IHDR", head),
    part("IDAT", deflateSync(raw)),
    part("IEND", Buffer.alloc(0)),
  ]);
  await createProject(page, "Deep");
  await page.getByRole("tab", { name: "Assets" }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload images" }).click();
  await (await chooser).setFiles({ name: "deep.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: /^Insert deep/ }).click();
  await expect(canvas(page).locator("img")).toHaveAttribute("src", /^blob:/);
  await canvas(page).locator("img").dblclick();
  await expect(stage(page)).toBeVisible();
  await settled(page);
  await expect(page.getByText("16 bits", { exact: true })).toBeVisible();
  const saving = page.waitForEvent("download");
  await menu(page, "Picture", "Save as PNG, 16 bits…");
  const path = testInfo.outputPath("deep.png");
  await (await saving).saveAs(path);
  const back = await readFile(path);
  expect(back[24]).toBe(16);
  const parts: Buffer[] = [];
  for (let at = 8; at < back.length; at += back.readUInt32BE(at) + 12)
    if (back.toString("latin1", at + 4, at + 8) === "IDAT")
      parts.push(back.subarray(at + 8, at + 8 + back.readUInt32BE(at)));
  const rows = inflateSync(Buffer.concat(parts));
  // The first row is written as it is: the row above it is nothing.
  const steps = new Set(Array.from({ length: 400 }, (_, x) => rows.readUInt16BE(1 + x * 8)));
  expect(steps.size).toBe(400);
});

test("the graphics chip and the processor give the same picture", async ({ page }) => {
  test.skip(BUILT, NEEDS_SOURCES);
  await page.goto("/");
  const root = `/@fs/${new URL("../../../packages/raster/src/", import.meta.url).pathname.slice(1)}`;
  const off = await page.evaluate(async (root) => {
    const raster = await import(/* @vite-ignore */ `${root}index.ts`);
    const { GpuCompositor } = await import(/* @vite-ignore */ `${root}gpu/compositor.ts`);
    const [w, h] = [96, 64];
    const all = { x: 0, y: 0, width: w, height: h };
    const drawn = (f: (x: number, y: number) => number[]) => {
      const px = new Uint8ClampedArray(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px.set(f(x, y), (y * w + x) * 4);
      return raster.fromPixels(px, all, 4);
    };
    const back = drawn((x, y) => [(x * 255) / 95, (y * 255) / 63, ((x ^ y) * 4) & 255, 255]);
    const front = drawn((x, y) => [
      (y * 255) / 63,
      255 - (x * 255) / 95,
      (x * y) & 255,
      x < 8 ? 0 : (x * 255) / 95,
    ]);
    const gpu = new GpuCompositor();
    const compare = (e: any) => {
      const reader = new raster.LayerReader();
      const cpu = raster.renderCpu(e.picture, reader, all, 0);
      const c = new OffscreenCanvas(w, h);
      const g = c.getContext("2d")!;
      g.drawImage(gpu.render(e.picture, reader, all, 0), 0, 0);
      const chip = g.getImageData(0, 0, w, h).data;
      const by: number[] = [];
      for (let i = 0; i < cpu.length; i++) by.push(Math.abs(cpu[i] - chip[i]!));
      by.sort((a, b) => a - b);
      return { most: by.at(-1)!, nearly: by[Math.floor(by.length * 0.995)]! };
    };
    const out: Record<string, { most: number; nearly: number }> = {};
    for (const blend of raster.BLEND_MODES) {
      const e = new raster.Editor(raster.picture(w, h, [raster.pixelLayer("Back", back)]));
      e.addPixels("Front", front);
      e.setLayer(e.active, { blend, opacity: 0.7 }, "Blend");
      out[blend] = compare(e);
    }
    const set: Record<string, object> = {
      levels: { rgb: { inBlack: 0.1, inWhite: 0.8, gamma: 1.4, outBlack: 0, outWhite: 1 } },
      curves: {
        rgb: [
          [0, 0],
          [0.4, 0.6],
          [1, 1],
        ],
      },
      brightness: { brightness: 0.2, contrast: 0.4 },
      exposure: { exposure: 0.7, offset: 0.02, gamma: 1.2 },
      balance: { temperature: 0.4, tint: -0.2 },
      hue: { master: { h: 40, s: 0.3, l: -0.1 } },
      vibrance: { vibrance: 0.6, saturation: -0.2 },
      "colour-balance": { midtones: [0.4, -0.2, 0.1] },
      mono: { reds: 0.8 },
      "gradient-map": {},
      mixer: { red: [0.5, 0.3, 0.2, 0.05] },
      selective: { reds: [0.4, -0.3, 0.2, 0.1] },
      posterise: {},
      threshold: {},
      invert: {},
    };
    for (const [type, values] of Object.entries(set)) {
      const e = new raster.Editor(raster.picture(w, h, [raster.pixelLayer("Back", back)]));
      e.addAdjust({ ...raster.neutral(type), ...values });
      out[type] = compare(e);
    }
    gpu.dispose();
    return out;
  }, root);
  // A pixel right on the step of these may fall on either side.
  const steps = ["dissolve", "hard-mix", "darker-color", "lighter-color", "posterise", "threshold"];
  const far = Object.entries(off).filter(([name, d]) =>
    steps.includes(name) ? d.nearly > 2 : d.most > 2,
  );
  expect(far).toEqual([]);
  expect(Object.keys(off).length).toBeGreaterThan(40);
});
