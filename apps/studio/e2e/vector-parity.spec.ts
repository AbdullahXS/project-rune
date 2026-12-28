/** Lines, brushes, blends, copies, line ends and masks look the same on the canvas and in every export. */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { expect, test } from "./fixtures.ts";
import { canvas } from "./helpers.ts";

test.describe.configure({ timeout: 120_000 });
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..").replaceAll("\\", "/");

const CASES = [
  "dash",
  "dots",
  "dashed-stretched",
  "ends",
  "ends-curve",
  "taper",
  "radial",
  "grid",
  "grid-dash",
  "mask-star",
  "mask-heart",
  "mask-oval",
  "widths",
  "widths-dash",
  "pen",
  "scatter",
  "stretch",
  "repeat",
  "blend",
  "blend-line",
] as const;

/** For each cell: how much is drawn in it, and how much of that differs between two pictures. */
function compare(page: Page, a: Buffer, b: Buffer) {
  return page.evaluate(
    async ([x, y]) => {
      const load = async (data: string) =>
        createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const images = await Promise.all([load(x!), load(y!)]);
      const [p, q] = images.map((image) => {
        const ctx = new OffscreenCanvas(960, 1200).getContext("2d")!;
        // Pictures with more pixels are averaged down; the default skips some, and thin lines suffer.
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, 0, 0, 960, 1200);
        return ctx.getImageData(0, 0, 960, 1200).data;
      });
      return Array.from({ length: 20 }, (_, cell) => {
        const [left, top] = [(cell % 4) * 240, Math.floor(cell / 4) * 240];
        let ink = 0;
        let off = 0;
        for (let v = top; v < top + 240; v++) {
          for (let u = left; u < left + 240; u++) {
            const i = (v * 960 + u) * 4;
            const far = (c: Uint8ClampedArray, d: Uint8ClampedArray | null) =>
              Math.max(...[0, 1, 2].map((k) => Math.abs(c[i + k]! - (d ? d[i + k]! : 255))));
            if (far(p!, null) > 32) ink++;
            if (far(p!, q!) > 48) off++;
          }
        }
        return { ink, off: off / Math.max(1, ink) };
      });
    },
    [a.toString("base64"), b.toString("base64")] as const,
  );
}

test("lines, brushes, blends, copies and masks: canvas, PNG, SVG, PDF and website agree", async ({
  page,
  baseURL,
}) => {
  // Not the start page: its clean-up of unused files could take the picture stored below.
  await page.goto("/#/none");
  const origin = new URL(baseURL!).origin;
  const built = await page.evaluate(async (root) => {
    const load = (path: string) => import(/* @vite-ignore */ `/@fs/${root}/${path}`);
    const { commit, createDocument, createId } = await load("packages/document/src/index.ts");
    const { getPlatform } = await load("apps/studio/src/platform/index.ts");
    const formats = await load("apps/studio/src/editor/export/formats.ts");
    const { masks } = await load("apps/studio/src/editor/picture/masks.ts");

    const source = new OffscreenCanvas(400, 400);
    const g = source.getContext("2d")!;
    for (const [i, colour] of ["#d7263d", "#1b998b", "#2e294e", "#f4d35e"].entries()) {
      g.fillStyle = colour;
      g.fillRect((i % 2) * 200, Math.floor(i / 2) * 200, 200, 200);
    }
    const bytes = new Uint8Array(await (await source.convertToBlob()).arrayBuffer());
    const blob = await getPlatform().blobs.put(bytes, "image/png");
    const picture = {
      id: createId("a"),
      kind: "image",
      name: "Quarters",
      origin: "upload",
      storage: {
        key: `local/${blob.sha256}`,
        sha256: blob.sha256,
        mime: "image/png",
        bytes: blob.size,
        width: 400,
        height: 400,
      },
    };
    type Leaf = Record<string, unknown>;
    const drawing = (name: string, leaves: Leaf[], repeat?: Leaf, viewBox = [0, 0, 100, 100]) => {
      const nodes: Record<string, Leaf> = {};
      const ids = leaves.map((leaf) => {
        const id = createId("v");
        nodes[id] = { id, ...leaf };
        return id;
      });
      let rootIds = ids;
      if (repeat) {
        const id = createId("v");
        nodes[id] = { id, type: "group", children: ids, repeat };
        rootIds = [id];
      }
      return {
        id: createId("a"),
        kind: "vector",
        name,
        origin: "drawn",
        viewBox,
        rootIds,
        nodes,
      };
    };
    const line = (more: Leaf) => ({ type: "line", stroke: "#111111", strokeWidth: 6, ...more });
    const wave = "M10 70C30 10 60 100 90 30";
    const plain = { type: "rect", x: 10, y: 10, width: 80, height: 80, fill: "none" };
    const vectors = [
      drawing("dash", [{ ...plain, stroke: "#c2185b", strokeWidth: 5, strokeDash: [14, 8] }]),
      drawing("dots", [
        {
          type: "ellipse",
          cx: 50,
          cy: 50,
          rx: 40,
          ry: 28,
          fill: "none",
          stroke: "#0b5fff",
          strokeWidth: 6,
          strokeDash: [0, 12],
          strokeLinecap: "round",
        },
      ]),
      drawing("dashed-stretched", [
        { ...plain, stroke: "#333333", strokeWidth: 4, strokeDash: [12, 6, 2, 6] },
      ]),
      drawing("ends", [
        line({ x1: 20, y1: 20, x2: 80, y2: 20, strokeStart: "circle", strokeEnd: "arrow" }),
        line({ x1: 20, y1: 50, x2: 80, y2: 50, strokeStart: "bar", strokeEnd: "triangle" }),
        line({ x1: 20, y1: 80, x2: 80, y2: 80, strokeStart: "square", strokeEnd: "diamond" }),
      ]),
      drawing("ends-curve", [
        {
          type: "path",
          d: wave,
          fill: "none",
          stroke: "#7b1fa2",
          strokeWidth: 4,
          strokeDash: [9, 7],
          strokeEnd: "triangle",
          strokeEndSize: 5,
        },
      ]),
      drawing("taper", [
        {
          type: "path",
          d: wave,
          fill: "none",
          stroke: "#00695c",
          strokeWidth: 14,
          strokeTaper: { start: 0, end: 0.4 },
        },
      ]),
      drawing("radial", [{ type: "ellipse", cx: 50, cy: 50, rx: 5, ry: 12, fill: "#e65100" }], {
        kind: "radial",
        count: 9,
        radius: 32,
        sweep: 360,
        turn: true,
        scale: 0.4,
        fade: 0.3,
      }),
      drawing("grid", [{ type: "rect", x: 5, y: 5, width: 16, height: 16, fill: "#1a237e" }], {
        kind: "grid",
        columns: 4,
        rows: 3,
        gapX: 6,
        gapY: 10,
        shift: 0.3,
        rotate: 40,
        scale: 0.6,
      }),
      drawing(
        "grid-dash",
        [
          line({
            x1: 8,
            y1: 12,
            x2: 40,
            y2: 26,
            strokeWidth: 3,
            strokeDash: [6, 4],
            strokeEnd: "arrow",
          }),
        ],
        { kind: "grid", columns: 2, rows: 3, gapX: 10, gapY: 14, fade: 0.4 },
      ),
    ];
    const motif = {
      width: 20,
      height: 10,
      parts: [
        { d: "M0 0L10 0L10 10L0 10Z", fill: "#c62828" },
        { d: "M10 0L20 5L10 10Z", fill: { token: "color.accent" } },
      ],
    };
    const profile = [
      { at: 0, left: 0.2, right: 1 },
      { at: 0.6, left: 1.5, right: 0.2 },
      { at: 1, left: 0, right: 0 },
    ];
    const curve = { type: "path", d: wave, fill: "none", stroke: "#283593", strokeWidth: 14 };
    const round = { type: "ellipse", cx: 50, cy: 50, rx: 34, ry: 34, fill: "#fff3e0" };
    const scatter = {
      kind: "scatter",
      motif,
      spacing: 0.9,
      turn: 20,
      follow: true,
      varySize: 0.5,
      varySpacing: 0.4,
      varyTurn: 0.3,
      spread: 0.4,
      seed: 7,
    };
    const blend = (name: string, keys: Leaf[], more: Leaf) => {
      const made = drawing(name, keys);
      const id = createId("v");
      made.nodes[id] = { id, type: "group", children: made.rootIds, blend: more };
      return { ...made, rootIds: [id] };
    };
    const lines = [
      drawing("widths", [{ ...curve, strokeProfile: profile }]),
      drawing("widths-dash", [
        {
          ...round,
          stroke: "#283593",
          strokeWidth: 12,
          strokeProfile: profile,
          strokeDash: [16, 8],
        },
      ]),
      drawing("pen", [{ ...curve, brush: { kind: "pen", angle: 40, flat: 0.15 } }]),
      drawing("scatter", [{ ...curve, brush: scatter }]),
      drawing("stretch", [{ ...curve, brush: { kind: "art", motif, flipY: true } }]),
      drawing("repeat", [
        {
          ...round,
          stroke: "#283593",
          strokeWidth: 12,
          brush: { kind: "pattern", motif, gap: 0.2 },
        },
      ]),
      blend(
        "blend",
        [
          { type: "rect", x: 4, y: 60, width: 30, height: 30, fill: { token: "color.accent" } },
          { type: "ellipse", cx: 80, cy: 20, rx: 14, ry: 14, fill: "#ffd54f", opacity: 0.6 },
        ],
        { steps: 4 },
      ),
      blend(
        "blend-line",
        [
          { ...round, cx: 12, cy: 70, rx: 10, ry: 10, stroke: "#283593", strokeWidth: 2 },
          { type: "rect", x: 80, y: 60, width: 16, height: 16, fill: "#c62828" },
        ],
        { steps: 6, spine: "M12 70C20 -10 70 -10 88 68" },
      ),
    ];
    const clips = ["star", "heart", "oval"].map(
      (id) => masks().find((m: { id: string }) => m.id === id).clip,
    );
    const at = (cell: number) => ({
      position: "absolute",
      left: (cell % 4) * 240 + 20,
      top: Math.floor(cell / 4) * 240 + 20,
      width: 200,
      height: 200,
    });
    const start = createDocument({ name: "Lines", kind: "graphic" });
    const pageId = start.pageOrder[0]!;
    const result = commit(
      start,
      [
        ...[picture, ...vectors, ...lines].map((asset) => ({
          type: "asset.add",
          params: { asset },
        })),
        { type: "page.update", params: { pageId, artboard: { width: 960, height: 1200 } } },
        {
          type: "node.insert",
          params: {
            parentId: start.pages[pageId]!.rootId,
            node: {
              type: "section",
              style: {
                base: {
                  position: "relative",
                  width: 960,
                  height: 1200,
                  backgroundColor: "#ffffff",
                },
              },
              children: [
                ...vectors.map((asset, i) => ({
                  type: "vector",
                  props: { assetId: asset.id },
                  style: { base: { ...at(i), ...(i === 2 && { height: 110 }) } },
                  a11y: { decorative: true },
                })),
                ...clips.map((clipShape, i) => ({
                  type: "image",
                  props: { assetId: picture.id },
                  style: { base: { ...at(9 + i), clipShape } },
                  a11y: { decorative: true },
                })),
                ...lines.map((asset, i) => ({
                  type: "vector",
                  props: { assetId: asset.id },
                  // One is stretched: its line keeps its thickness, and so does what draws it.
                  style: { base: { ...at(12 + i), ...(i === 3 && { height: 120 }) } },
                  a11y: { decorative: true },
                })),
              ],
            },
          },
        },
      ],
      { actor: "user", ids: createId },
    );
    if (!result.ok) throw new Error(result.error.message);
    const doc = result.doc;
    await getPlatform().projects.put(doc);
    const base = { ...formats.defaultSettings(doc, pageId), pageIds: [pageId], scales: [1] };
    const run = async (format: string) => {
      const out = await formats.buildExport(doc, { ...base, format }, {});
      const url = await new Promise<string>((done) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result as string);
        reader.readAsDataURL(out.blob);
      });
      return { data: url.slice(url.indexOf(",") + 1), warnings: out.warnings as string[] };
    };
    return {
      id: doc.id,
      png: await run("png"),
      svg: await run("svg"),
      site: await run("website"),
      pdf: await run("pdf"),
    };
  }, root);

  const files: Record<string, Uint8Array> = {
    ...unzipSync(Buffer.from(built.site.data, "base64")),
    "page.svg": Buffer.from(built.svg.data, "base64"),
  };
  await page.context().route(`${origin}/__site/**`, (route) => {
    const path = new URL(route.request().url()).pathname.replace("/__site/", "");
    const body = files[path];
    const types = {
      html: "text/html",
      css: "text/css",
      svg: "image/svg+xml",
      js: "text/javascript",
    };
    const contentType = types[path.split(".").at(-1) as keyof typeof types];
    return body
      ? route.fulfill({ body: Buffer.from(body), ...(contentType && { contentType }) })
      : route.fulfill({ status: 404, body: "" });
  });
  const viewer = await page.context().newPage();
  await viewer.setViewportSize({ width: 960, height: 1200 });
  const shoot = async (path: string) => {
    await viewer.goto(`${origin}/__site/${path}`);
    await viewer.waitForTimeout(200);
    return viewer.screenshot();
  };
  const site = await shoot("index.html");
  const svg = await shoot("page.svg");

  // The canvas at its own size: what the page frame holds, without the editor's zoom.
  await page.goto(`/#/p/${built.id}`);
  // The frame's first, empty document is replaced as the page opens; a look at that one finds nothing.
  await expect
    .poll(() =>
      page
        .locator('iframe[title="Page preview"]')
        .evaluate((el: HTMLIFrameElement) => el.contentDocument?.querySelectorAll("img").length),
    )
    .toBe(3);
  await page.setViewportSize({ width: 1600, height: 1300 });
  await expect(canvas(page).locator("img")).toHaveCount(3);
  await expect(canvas(page).locator(".rv")).toHaveCount(17);
  await page.waitForTimeout(500);
  const frame = page.locator('iframe[title="Page preview"]');
  await frame.evaluate((el: HTMLIFrameElement) => {
    for (let up = el as HTMLElement | null; up; up = up.parentElement) {
      up.style.transform = "none";
      up.style.contain = "none";
      up.style.overflow = "visible";
      up.style.clipPath = "none";
    }
    Object.assign(el.style, {
      position: "fixed",
      inset: "0 auto auto 0",
      width: "960px",
      height: "1200px",
      zIndex: "2147483647",
      margin: "0",
      scale: "none",
      zoom: "1",
    });
    document.body.append(Object.assign(document.createElement("div"), { id: "parity" }));
  });
  await page.waitForTimeout(300);
  const drawn = await page.screenshot({ clip: { x: 0, y: 0, width: 960, height: 1200 } });

  const png = Buffer.from(built.png.data, "base64");
  // The page picture inside the file, as a reader would show it.
  const file = Buffer.from(built.pdf.data, "base64");
  const pdf = file.subarray(
    file.indexOf(Buffer.from([0xff, 0xd8, 0xff])),
    file.lastIndexOf(Buffer.from([0xff, 0xd9])) + 2,
  );
  // The file holds the page in more detail than a screen, so it is compared with a page shot alike:
  // at single size a browser draws the smallest dots coarsely.
  const density = await viewer.evaluate(async (data) => {
    const blob = await (await fetch(`data:image/jpeg;base64,${data}`)).blob();
    return (await createImageBitmap(blob)).width / 960;
  }, pdf.toString("base64"));
  expect(density).toBeGreaterThanOrEqual(2);
  const session = await viewer.context().newCDPSession(viewer);
  await session.send("Emulation.setDeviceMetricsOverride", {
    width: 960,
    height: 1200,
    deviceScaleFactor: density,
    mobile: false,
  });
  await viewer.goto(`${origin}/__site/index.html`);
  await viewer.waitForTimeout(200);
  const shot = await session.send("Page.captureScreenshot", { format: "png" });
  const fine = Buffer.from(shot.data, "base64");
  const dir = `${root}/.tmp/vector`;
  await mkdir(dir, { recursive: true });
  await Promise.all(
    Object.entries({ site, svg, png, canvas: drawn }).map(([name, data]) =>
      writeFile(`${dir}/parity-${name}.png`, data),
    ),
  );
  expect([...built.png.warnings, ...built.svg.warnings, ...built.pdf.warnings]).toEqual([]);
  for (const [name, other] of Object.entries({ canvas: drawn, png, svg, pdf })) {
    const cells = await compare(viewer, name === "pdf" ? fine : site, other);
    console.log(name, cells.map((c, i) => `${CASES[i]} ${(c.off * 100).toFixed(1)}%`).join(", "));
    for (const [i, cell] of cells.entries()) {
      expect.soft(cell.ink, `${CASES[i]} is drawn`).toBeGreaterThan(600);
      expect.soft(cell.off, `${name}: ${CASES[i]}`).toBeLessThan(0.03);
    }
  }
});
