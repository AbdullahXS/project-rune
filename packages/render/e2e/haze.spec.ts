/** Haze and beams of light in 3D scenes, checked in their pixels. RUNE_SHOTS=1 also saves stills. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Harness } from "../harness/main.ts";
import { v } from "./scene.ts";
import {
  camera,
  dark,
  light,
  material,
  plane,
  single,
  solid,
  studio,
  title,
} from "./scene3d-docs.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

const id = "k_main0000";
const W = 320;
let page: Page;
const errors: string[] = [];
test.describe.configure({ mode: "default" });
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());
test.afterEach(() => {
  expect(errors.filter((e) => /shader|WebGL|GL_|TypeError/i.test(e))).toEqual([]);
  errors.length = 0;
});

const haze = (set: object = {}) => ({
  haze: { color: v("#000000"), density: v(0.3), beams: v(1), ...set },
});
async function pixels(doc: object, sceneSamples = 16, transparent = false) {
  const f = await page.evaluate((a) => window.harness.pixels(a.doc as never, a.id, 0, a.options), {
    doc,
    id,
    options: { scale: 1, sceneSamples, transparent },
  });
  return (x: number, y: number) => {
    // A mean of 5 x 5, since beams are sampled.
    const sum = [0, 0, 0, 0];
    for (let i = -2; i <= 2; i++) {
      for (let j = -2; j <= 2; j++) {
        for (let c = 0; c < 4; c++) {
          sum[c] = (sum[c] ?? 0) + (f.data[((y + j) * W + x + i) * 4 + c] ?? 0) / 25;
        }
      }
    }
    return sum as [number, number, number, number];
  };
}
const white = () =>
  material("matte", { color: v("#000000"), emissive: { color: v("#ffffff"), intensity: v(1) } });
/** A narrow cone from the upper left to the lower right, across the picture. */
const beam = (set: object = {}) =>
  light({
    light: "spot",
    position: v([-300, 0, 0]),
    rotation: v([0, -90, 0]),
    angle: v(20),
    softness: v(0.2),
    intensity: v(5),
    ...set,
  });

test("haze takes light away with distance and adds its own colour", async () => {
  const glow = white();
  const at = (z: number, set: object | null) =>
    pixels(
      single({
        objects: [plane(glow, [0, 0, z], [2000, 2000])],
        materials: [glow],
        set: { ...dark, ...(set && haze(set)) },
      }),
    ).then((p) => p(160, 100));
  const clear = (await at(0, null))[0];
  const near = (await at(0, { color: v("#0000ff") })) as number[];
  const far = (await at(-2000, { color: v("#0000ff") })) as number[];
  expect(near[0]).toBeLessThan(clear);
  expect(far[0]).toBeLessThan((near[0] as number) - 0.05);
  const thick = await at(-2000, { color: v("#2040ff"), density: v(0.9999) });
  // As bright as this blue can get without paling.
  expect(thick[0]).toBeLessThan(0.2);
  expect(thick[2]).toBeGreaterThan(0.75);
  const exact = await at(-2000, { color: v("#406080"), density: v(0.9999) });
  [0x40, 0x60, 0x80].forEach((c, i) => {
    expect(exact[i]).toBeCloseTo(c / 255, 2);
  });
});

test("a beam shows where its cone is, and something in its way cuts it", async () => {
  const black = material("matte", { color: v("#000000") });
  const doc = (wall: boolean) =>
    single({
      objects: [beam(), solid("box", black, wall ? [0, 0, 0] : [0, 900, 0], [10, 120, 120])],
      materials: [black],
      set: { ...dark, ...haze({ beams: v(3) }) },
    });
  const free = await pixels(doc(false), 48);
  const cut = await pixels(doc(true), 48);
  expect(free(250, 100)[0]).toBeGreaterThan(free(250, 15)[0] + 0.05);
  expect(cut(90, 100)[0]).toBeGreaterThan(0.05);
  expect(cut(250, 100)[0]).toBeLessThan(free(250, 100)[0] * 0.5);
});

test("beams stay visible over a see-through background", async () => {
  const p = await pixels(
    single({
      objects: [beam()],
      set: { ...dark, background: null, ...haze({ density: v(0.03), beams: v(10) }) },
    }),
    32,
    true,
  );
  const [red, , , cover] = p(100, 100);
  expect(red).toBeGreaterThan(p(100, 5)[0] + 0.05);
  expect(cover).toBeGreaterThanOrEqual(red - 0.01);
});

test("a layer of haze lies low", async () => {
  const glow = white();
  const p = await pixels(
    single({
      objects: [plane(glow, [0, 0, -1500], [6000, 6000])],
      materials: [glow],
      set: { ...dark, ...haze({ density: v(0.8), layer: { y: v(-300), depth: v(300) } }) },
    }),
  );
  expect(p(160, 10)[0]).toBeGreaterThan(p(160, 190)[0] + 0.1);
});

test("the same frame is the same picture, in few renders and many alike", async () => {
  const gold = material("gold");
  const doc = single({
    objects: [beam(), solid("sphere", gold, [0, 0, 0], [80, 80, 80])],
    materials: [gold],
    set: { ...studio("rim"), ...haze({ beams: v(2) }) },
  });
  const [a, b, many] = [await pixels(doc, 4), await pixels(doc, 4), await pixels(doc, 96)];
  for (const x of [40, 100, 160, 260]) {
    expect(b(x, 100)).toEqual(a(x, 100));
    expect(Math.abs((many(x, 100)[0] as number) - (a(x, 100)[0] as number))).toBeLessThan(0.05);
  }
});

test("stills", async () => {
  test.skip(!process.env.RUNE_SHOTS, "set RUNE_SHOTS=1");
  test.setTimeout(300_000);
  const out = "test-results/haze";
  mkdirSync(out, { recursive: true });
  const chrome = material("chrome");
  const stone = material("matte", { color: v("#30343c") });
  const eye = camera([0, 60, 1900], { lens: v(35), rotation: v([-1, 0, 0]) });
  const letters = title("NOCTURNE", chrome, [0, -40, 0], 300, { depth: v(70) });
  const back = (x: number, color: string) =>
    light({
      light: "spot",
      position: v([x, 700, -900]),
      rotation: v([-32, 180 + x / 22, 0]),
      angle: v(26),
      softness: v(0.35),
      intensity: v(26),
      color: v(color),
    });
  const stage = {
    materials: [chrome, stone],
    cameraId: eye.id,
    width: 1920,
    height: 1080,
  };
  const ground = { y: v(-150), shadow: v(0.7), softness: v(0.4), reflection: v(0.35) };
  const docs = {
    title: single({
      ...stage,
      objects: [eye, letters, back(-700, "#6f8cff"), back(0, "#ffffff"), back(700, "#ff8a5c")],
      set: {
        ...studio("rim", 0.5),
        ground,
        ...haze({ color: v("#05070d"), density: v(0.35), beams: v(2.2), forward: 0.45 }),
      },
    }),
    low: single({
      ...stage,
      objects: [
        eye,
        ...[-600, -200, 200, 600].map((x, i) =>
          solid("cylinder", stone, [x, 150, -300 * (i % 2)], [140, 700, 140]),
        ),
        light({ light: "sun", rotation: v([-28, 140, 0]), intensity: v(5), color: v("#ffd9a8") }),
      ],
      set: {
        ...studio("soft", 0.3),
        ground,
        ...haze({
          color: v("#8a7a6a"),
          density: v(0.55),
          beams: v(1.4),
          forward: 0.6,
          layer: { y: v(-150), depth: v(900) },
        }),
      },
    }),
  };
  for (const [name, doc] of Object.entries(docs)) {
    const png = await page.evaluate((a) => window.harness.base64Picture(a.doc as never, a.id), {
      doc,
      id,
    });
    writeFileSync(`${out}/${name}.png`, Buffer.from(png as unknown as string, "base64"));
  }
});
