/** Frames to look at (test-results/*.png) and the time of a busy 1080p frame. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { LAYER_BLEND_MODES, type Layer } from "@rune/document";
import type { Harness } from "../harness/main.ts";
import { box, composition, document, effect, keys, layer, mask, shape, text, v } from "./scene.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

let page: Page;
test.beforeAll(async ({ browser }) => {
  mkdirSync("test-results", { recursive: true });
  page = await browser.newPage();
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());

const gradient = (angle: number, ...colors: string[]) => ({
  fillGradient: {
    type: "linear",
    angle,
    stops: colors.map((color, i) => ({ color, at: (i / (colors.length - 1)) * 100 })),
  },
});
const radial = (...colors: string[]) => ({
  fillGradient: { ...gradient(0, ...colors).fillGradient, type: "radial" },
});

const scene = (layers: Layer[], extra: object = {}) =>
  document(composition(layers, { width: 1280, height: 720, ...extra }));

const backdrop = (from = "#05060f", to = "#1b1440") =>
  shape([1280, 720], "#000000", { position: [640, 360] }, gradient(160, from, to));

async function save(name: string, doc: unknown, time = 0) {
  const data = await page.evaluate(
    (a) => window.harness.png(a.doc as never, "k_main0000", a.time, { scale: 1 }),
    { doc, time },
  );
  writeFileSync(`test-results/${name}.png`, Buffer.from(data, "base64"));
}

test("text with glow", async () => {
  await save(
    "text-glow",
    scene([
      backdrop(),
      text(
        "NEON NIGHTS",
        150,
        {
          position: [640, 300],
          effects: [
            effect("glow", { radius: 90, threshold: 0.35, intensity: 1.6, tint: "#ff4fd8" }),
          ],
        },
        { fill: v("#ffd6f5"), tracking: v(0.04) },
      ),
      text(
        "live from the rooftop",
        46,
        {
          position: [640, 400],
          effects: [
            effect("glow", { radius: 40, threshold: 0.3, intensity: 1.4, tint: "#46d9ff" }),
          ],
        },
        { weight: 400, fill: v("#dff8ff"), tracking: v(0.3) },
      ),
      shape(
        [560, 6],
        "#46d9ff",
        {
          position: [640, 470],
          effects: [effect("glow", { radius: 160, threshold: 0.2, intensity: 2.5 })],
        },
        { radius: v(3) },
      ),
    ]),
  );
});

test("gradient shapes in every blend mode", async () => {
  const layers: Layer[] = [
    shape(
      [1280, 720],
      "#000000",
      { position: [640, 360] },
      gradient(90, "#101a4a", "#d9502e", "#f7d488", "#1f8f7a"),
    ),
  ];
  LAYER_BLEND_MODES.forEach((mode, i) => {
    const x = 110 + (i % 6) * 212;
    const y = 95 + Math.floor(i / 6) * 178;
    layers.push(
      shape(
        [150, 120],
        "#000000",
        { position: [x, y], blend: mode },
        {
          shape: "ellipse",
          ...gradient(135, "#ffe066", "#e8368f", "#3a2bd0"),
        },
      ),
      text(mode, 20, { position: [x, y + 82] }, { weight: 600 }),
    );
  });
  await save("blend-modes", scene(layers));
});

test("bevel, shadow and outline", async () => {
  await save(
    "bevel-shadow",
    scene([
      shape([1280, 720], "#000000", { position: [640, 360] }, radial("#f2e9dc", "#c9b8a2")),
      shape(
        [320, 320],
        "#000000",
        {
          position: [270, 330],
          effects: [
            effect("bevel", { size: 36, depth: 2 }),
            effect("dropShadow", { distance: 30, radius: 50, opacity: 0.45 }),
          ],
        },
        {
          shape: "star",
          points: v(6),
          inner: v(0.55),
          radius: v(14),
          ...gradient(160, "#ffb03a", "#e0452b"),
        },
      ),
      text(
        "GOLD",
        220,
        {
          position: [800, 360],
          effects: [
            effect("bevel", { size: 14, depth: 2.5, shadow: "#5a2d00" }),
            effect("dropShadow", { distance: 18, radius: 30, opacity: 0.5 }),
          ],
        },
        { weight: 900, fill: v("#d9a020") },
      ),
      shape(
        [420, 110],
        "#2541b2",
        {
          position: [800, 500],
          effects: [
            effect("bevel", { size: 40, depth: 1.4 }),
            effect("dropShadow", { distance: 14, radius: 24 }),
          ],
        },
        { radius: v(55) },
      ),
      text(
        "Outlined",
        96,
        {
          position: [330, 640],
          effects: [
            effect("outline", { width: 10, color: "#111111" }),
            effect("outline", { width: 6, color: "#ff5a36" }),
          ],
        },
        { weight: 900 },
      ),
      layer(
        "vector",
        { assetId: "a_draw0000" },
        { position: [1140, 140], scale: [2, 2], effects: [effect("dropShadow")] },
      ),
      layer(
        "image",
        { assetId: "a_photo000" },
        {
          position: [1110, 590],
          scale: [0.6, 0.6],
          effects: [effect("outline", { width: 8 }), effect("dropShadow", { radius: 40 })],
        },
      ),
    ]),
  );
});

const art = (): Layer[] => [
  backdrop("#0a1c2e", "#052b2a"),
  ...[0, 1, 2, 3, 4, 5].map((i) =>
    shape(
      [90, 520],
      ["#ff6b6b", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff", "#ff8fab"][i] as string,
      {
        position: [140 + i * 200, 360],
      },
      { radius: v(45) },
    ),
  ),
  text("LIQUID", 260, { position: [640, 450] }, { weight: 900 }),
];

test("turbulence and other distortions", async () => {
  await save(
    "turbulence",
    scene([
      ...art(),
      layer(
        "adjustment",
        {},
        { effects: [effect("turbulence", { amount: 60, size: 220, detail: 3 })] },
      ),
    ]),
  );
  await save(
    "ripple-aberration",
    scene([
      ...art(),
      layer(
        "adjustment",
        {},
        {
          effects: [
            effect("ripple", { amplitude: 22, wavelength: 160 }),
            effect("chromaticAberration", { amount: 18 }),
          ],
        },
      ),
    ]),
  );
  await save(
    "glitch",
    scene([
      ...art(),
      layer("adjustment", {}, { effects: [effect("glitch", { amount: 90, split: 16 })] }),
    ]),
  );
  await save(
    "zoom-blur",
    scene([...art(), layer("adjustment", {}, { effects: [effect("zoomBlur", { amount: 0.25 })] })]),
  );
});

test("light and finishing", async () => {
  await save(
    "leak-grain-vignette",
    scene([
      ...art(),
      layer(
        "adjustment",
        {},
        {
          effects: [
            effect("lightLeak", { amount: 1.2 }),
            effect("vignette", { amount: 0.6 }),
            effect("grain", { amount: 0.25, size: 1.5 }),
          ],
        },
      ),
    ]),
  );
  await save(
    "grade-sweep",
    scene([
      ...art(),
      layer(
        "adjustment",
        {},
        {
          effects: [
            effect("gradientMap", { amount: 0.85 }),
            effect("lightSweep", { position: 0.45, width: 220, angle: 25, intensity: 0.8 }),
          ],
        },
      ),
    ]),
  );
});

test("motion blur", async () => {
  const fly = (y: number, fill: string, speed: number, extra: object = {}) =>
    shape(
      [150, 150],
      fill,
      {
        position: keys<[number, number]>([0, [100, y]], [1, [100 + speed, y]]),
        motionBlur: true,
        ...extra,
      },
      { radius: v(30) },
    );
  await save(
    "motion-blur",
    scene(
      [
        backdrop("#12101c", "#2a1030"),
        fly(130, "#ff4d6d", 1800),
        fly(320, "#ffd166", 5400),
        fly(510, "#4cc9f0", 0, {
          rotation: keys([0, 0], [1, 2400]),
          position: [1050, 300],
          scale: [2, 0.5],
        }),
        text(
          "SPEED",
          180,
          {
            position: keys<[number, number]>([0, [240, 660]], [1, [3240, 660]]),
            motionBlur: true,
          },
          { weight: 900 },
        ),
      ],
      { motionBlur: { enabled: true, shutter: 180, samples: 96 } },
    ),
    0.2,
  );
});

test("masks with feather and mattes", async () => {
  const circle = (r: number) => {
    const k = r * 0.5523;
    return v({
      closed: true,
      points: [
        { p: [0, -r], i: [-k, 0], o: [k, 0] },
        { p: [r, 0], i: [0, -k], o: [0, k] },
        { p: [0, r], i: [k, 0], o: [-k, 0] },
        { p: [-r, 0], i: [0, k], o: [0, -k] },
      ],
    });
  };
  const matte = text("MATTE", 190, { position: [930, 640] }, { weight: 900 });
  await save(
    "masks",
    scene([
      backdrop("#101014", "#24242c"),
      layer(
        "image",
        { assetId: "a_photo000" },
        {
          position: [320, 300],
          scale: [1.5, 1.5],
          masks: [{ ...mask([], { feather: 60 }), path: circle(150) }],
        },
      ),
      layer(
        "image",
        { assetId: "a_photo000" },
        {
          position: [930, 260],
          scale: [1.5, 1.5],
          masks: [
            mask(box(-180, -120, 360, 240), { feather: 4 }),
            { ...mask([], { mode: "subtract", feather: 24 }), path: circle(80) },
            mask(box(-200, -10, 400, 20), { mode: "subtract" }),
          ],
        },
      ),
      matte,
      shape(
        [700, 220],
        "#000000",
        { position: [930, 580], matte: { layerId: matte.id, mode: "alpha" } },
        gradient(90, "#ff512f", "#f09819", "#dd2476"),
      ),
      shape([1280, 240], "#ffffff", {
        position: [200, 620],
        opacity: 0.5,
        masks: [mask(box(-180, -60, 300, 120), { feather: 120, expansion: -10 })],
      }),
    ]),
  );
});

test("a busy 1080p frame", async () => {
  const layers: Layer[] = [
    shape([1920, 1080], "#000000", { position: [960, 540] }, gradient(150, "#070a1c", "#2a1246")),
  ];
  for (let i = 0; i < 6; i++) {
    layers.push(
      shape(
        [260, 260],
        "#ffffff",
        {
          position: keys<[number, number]>([0, [220 + i * 290, 300]], [2, [320 + i * 290, 700]]),
          rotation: keys([0, 0], [2, 180]),
          opacity: 0.8,
          blend: i % 2 ? "screen" : "normal",
        },
        { radius: v(60), ...gradient(45 * i, "#ff5f6d", "#3a1c71") },
      ),
    );
  }
  layers.push(
    layer(
      "image",
      { assetId: "a_photo000" },
      {
        position: [960, 540],
        scale: [1.4, 1.4],
        masks: [mask(box(-200, -150, 400, 300), { feather: 40 })],
        effects: [effect("dropShadow")],
      },
    ),
    text(
      "MOTION STUDIO",
      170,
      { position: [960, 360], effects: [effect("glow", { radius: 60 })] },
      { weight: 900 },
    ),
    text("Fifteen layers, five effects", 64, { position: [960, 860] }),
    layer("vector", { assetId: "a_draw0000" }, { position: [180, 180], scale: [2, 2] }),
    shape([900, 12], "#4cc9f0", { position: [960, 920] }),
    shape([180, 180], "#ffd166", {
      position: [1700, 180],
      motionBlur: true,
      rotation: keys([0, 0], [1, 720]),
    }),
    text("2026", 90, { position: [1700, 1000], blend: "overlay" }),
    layer("adjustment", {}, { effects: [effect("vignette"), effect("grain")] }),
  );
  const doc = document(
    composition(layers, {
      width: 1920,
      height: 1080,
      motionBlur: { enabled: true, shutter: 180, samples: 16 },
    }),
  );
  expect(layers.length).toBeGreaterThanOrEqual(15);
  const time = await page.evaluate(
    (d) => window.harness.time(d as never, "k_main0000", 30, 16),
    doc,
  );
  console.log(
    `1080p, ${layers.length} layers: median ${time.median.toFixed(1)} ms, worst ${time.worst.toFixed(1)} ms; ${time.device}; max ${time.maxSize}`,
  );
  await save("busy-frame", doc, 0.6);
});
