/** Stills to look at; their settings are where the presets start from. */
import { mkdirSync, writeFileSync } from "node:fs";
import { type Page, test } from "@playwright/test";
import type { Layer, RuneDocument } from "@rune/document";
import type {} from "./fluid.spec.ts";
import { composition, document, keys, layer, shape, text, v } from "./scene.ts";

let page: Page;
test.beforeAll(async ({ browser }) => {
  mkdirSync("test-results/fluid", { recursive: true });
  page = await browser.newPage();
  await page.goto("/fluid.html");
  await page.waitForFunction(() => Boolean(window.fluid));
});
test.afterAll(() => page.close());

let ids = 0;
const source = (set: object) => ({
  id: `u_still${String(++ids).padStart(3, "0")}`,
  name: "Source",
  position: v([0, 0]),
  size: v([100, 100]),
  amount: v(3),
  heat: v(1),
  push: v([0, 0]),
  ...set,
});

const fluid = (props: object, extra: object = {}) =>
  layer(
    "fluid",
    { width: 1920, height: 1080, detail: 448, seed: 3, ...props },
    { position: [960, 540], ...extra },
  );

async function still(name: string, layers: Layer[], background: string, time: number) {
  const doc: RuneDocument = document(
    composition(layers, { width: 1920, height: 1080, duration: 20, background }),
  );
  await page.evaluate(() => window.fluid.fresh());
  const out = await page.evaluate((a) => window.fluid.png(a.doc, a.time), { doc, time });
  writeFileSync(`test-results/fluid/${name}.png`, Buffer.from(out.data, "base64"));
  const totals = await page.evaluate(() => window.fluid.inspect());
  const fastest = ((totals?.fastest ?? 0) / 60).toFixed(1);
  console.log(name, "cells a step", fastest, "heat", totals?.hottest.toFixed(1));
  console.log(name, Math.round(out.milliseconds), "ms for", Math.round(time * 60), "steps");
}

test("rising smoke, lit from the side", async () => {
  const smoke = fluid({
    seed: 11,
    sources: [source({ position: v([-40, 430]), size: v([170, 100]), amount: v(9), heat: v(5) })],
    lift: v(430),
    wind: v([32, 0]),
    swirl: v(0.7),
    turbulence: v(110),
    fade: v(0.12),
    cool: v(0.3),
    slow: v(0.35),
    look: {
      colors: [
        { t: 0, v: "#7e8796" },
        { t: 0.5, v: "#c3c9d2" },
        { t: 1, v: "#eef0f4" },
      ],
      by: "density",
      cover: v(2.4),
      light: { direction: v(-160), amount: v(0.85), color: v("#ffd9b0") },
      glow: v(0),
    },
  });
  await still("smoke", [smoke], "#0c0f16", 6);
});

test("a camp fire", async () => {
  const fire = fluid({
    seed: 5,
    sources: [
      source({ position: v([0, 300]), size: v([300, 90]), amount: v(2), heat: v(9) }),
      source({ position: v([-90, 320]), size: v([120, 60]), amount: v(1.5), heat: v(7) }),
      source({ position: v([100, 325]), size: v([110, 60]), amount: v(1.5), heat: v(7) }),
    ],
    lift: v(1250),
    wind: v([0, 0]),
    swirl: v(0.5),
    turbulence: v(340),
    fade: v(0.9),
    cool: v(1.7),
    slow: v(0.8),
    look: {
      colors: [
        { t: 0, v: "#1a1412" },
        { t: 0.18, v: "#4a0d02" },
        { t: 0.38, v: "#c22a04" },
        { t: 0.62, v: "#ff7a12" },
        { t: 0.85, v: "#ffc247" },
        { t: 1, v: "#fff1c4" },
      ],
      by: "heat",
      cover: v(0.5),
      glow: v(1.25),
    },
  });
  const wood = (x: number, rotation: number) =>
    shape([420, 56], "#3a1d10", { position: [960 + x, 888], rotation }, { radius: v(28) });
  await still("fire", [wood(-20, 9), wood(30, -11), fire], "#070509", 3.2);
});

test("a burning word", async () => {
  const word = {
    ...text("EMBER", 330, { position: [960, 800] }, { fill: v("#4c1606") }),
    id: "l_emberwrd",
    end: 20,
  } as Layer;
  const fire = fluid({
    seed: 9,
    detail: 512,
    sources: [source({ layerId: "l_emberwrd", amount: v(1.2), heat: v(5) })],
    lift: v(800),
    wind: v([35, 0]),
    swirl: v(0.6),
    turbulence: v(200),
    fade: v(1.3),
    cool: v(2),
    slow: v(0.8),
    look: {
      colors: [
        { t: 0, v: "#140c0a" },
        { t: 0.18, v: "#4a0b02" },
        { t: 0.4, v: "#c42c03" },
        { t: 0.65, v: "#ff7c10" },
        { t: 0.88, v: "#ffc84a" },
        { t: 1, v: "#fff3cc" },
      ],
      by: "heat",
      cover: v(0.4),
      glow: v(1.15),
    },
  });
  await still("word", [word, fire], "#060406", 3);
});

test("ink sinking in water", async () => {
  // A thin stream poured in from above: its front rolls up into a mushroom, the stem stays full.
  const pour = (x: number, y: number, size: number, push: number, until: number) =>
    source({
      position: v([x, y]),
      size: v([size, size]),
      amount: keys([0, 5], [until, 5], [until + 0.2, 0]),
      heat: keys([0, 5], [until, 5], [until + 0.2, 0]),
      // The push ends with the ink, or it would go on pumping clear water through it.
      push: keys([0, [0, push]], [until, [0, push]], [until + 0.2, [0, 0]]),
    });
  const ink = fluid({
    seed: 21,
    detail: 512,
    sources: [pour(-240, -470, 80, 750, 3.2), pour(270, -480, 55, 560, 3.2)],
    lift: v(-380),
    wind: v([0, 0]),
    swirl: v(0.45),
    turbulence: v(38),
    fade: v(0.02),
    cool: v(0.08),
    slow: v(0.12),
    walls: true,
    look: {
      colors: [
        { t: 0, v: "#3b6fb0" },
        { t: 0.35, v: "#1c3a86" },
        { t: 1, v: "#0a0f3d" },
      ],
      by: "density",
      cover: v(5.5),
      glow: v(0),
    },
  });
  await still("ink", [ink], "#e8eef0", 3.2);
});

test("fog drifting with the wind", async () => {
  const bank = (x: number, y: number, w: number) =>
    source({ position: v([x, y]), size: v([w, 200]), amount: v(1.2), heat: v(0) });
  const fog = fluid({
    seed: 31,
    detail: 384,
    prewarm: 7,
    sources: [bank(-700, 380, 620), bank(-150, 440, 700), bank(500, 390, 560), bank(640, 470, 460)],
    lift: v(0),
    wind: v([90, -4]),
    swirl: v(0.35),
    turbulence: v(30),
    fade: v(0.32),
    cool: v(1),
    slow: v(0.5),
    look: {
      colors: [
        { t: 0, v: "#8798ad" },
        { t: 1, v: "#d5dde6" },
      ],
      by: "density",
      cover: v(1.1),
      light: { direction: v(-60), amount: v(0.6), color: v("#fff2dc") },
      glow: v(0),
    },
  });
  const tree = (x: number, w: number, h: number, color: string) =>
    shape([w, h], color, { position: [x, 1080 - h / 2] }, { shape: "polygon", points: v(3) });
  const moon = shape([110, 110], "#f3ead2", { position: [1430, 240] }, { shape: "ellipse" });
  const behind = [
    tree(240, 300, 620, "#172230"),
    tree(520, 240, 470, "#172230"),
    tree(1500, 320, 680, "#172230"),
    tree(1180, 220, 420, "#172230"),
  ];
  const front = [tree(90, 280, 420, "#080d14"), tree(1800, 330, 500, "#080d14")];
  await still("fog", [moon, ...behind, fog, ...front], "#243246", 1);
});
