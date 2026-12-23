/** The second set of effects: what each does to the pixels, and a picture of each. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Composition, Layer } from "@rune/document";
import { composition, document, effect, layer, shape, text, v } from "./scene.ts";

const NEW = [
  "innerShadow",
  "innerGlow",
  "longShadow",
  "glass",
  "godRays",
  "lensFlare",
  "colorField",
  "bulge",
  "twirl",
  "waveWarp",
  "mirror",
  "pixelate",
  "posterize",
  "halftone",
  "scanlines",
  "sharpen",
  "colorWheels",
  "chromaKey",
  "linearWipe",
  "radialWipe",
  "dissolve",
];

let page: Page;
test.beforeAll(async ({ browser }) => {
  mkdirSync("test-results/effects", { recursive: true });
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

const scene = (layers: Layer[], width: number, height: number, ...more: Composition[]) =>
  document(composition(layers, { width, height }), ...more);

const probe = (doc: unknown, points: [number, number][], time = 0) =>
  page.evaluate(
    (a) =>
      window.harness.probe(
        a.doc as never,
        "k_main0000",
        a.time,
        { scale: 1, transparent: true },
        a.points,
      ),
    { doc, points, time },
  );

/** A rounded plate with an outline: something for every effect to work on. */
const plate = (effects: object[]) =>
  scene(
    [
      shape(
        [200, 120],
        "#3a7bd5",
        { position: [160, 100], effects },
        { radius: v(24), stroke: v("#f5c542"), strokeWidth: v(8) },
      ),
    ],
    320,
    200,
  );

test("the same pixels every time, and half size looks like full size", async () => {
  test.setTimeout(240_000);
  for (const type of NEW) {
    const doc = plate([effect(type)]);
    const same = await page.evaluate(
      (d) => window.harness.deterministic(d as never, "k_main0000", 0.4),
      doc,
    );
    expect.soft(same, type).toBe(true);
    const difference = await page.evaluate(
      (d) => window.harness.scaleDifference(d as never, "k_main0000", 0.4),
      doc,
    );
    // Printing screens and pixel blocks have hard edges a smaller picture cannot place as finely.
    const limit = ["halftone", "pixelate", "scanlines"].includes(type) ? 0.02 : 0.008;
    expect.soft(difference.mean, type).toBeLessThan(limit);
  }
});

test("effects keep colours valid on see-through content", async () => {
  test.setTimeout(240_000);
  const points: [number, number][] = Array.from({ length: 120 }, (_, i) => [
    10 + (i % 12) * 27,
    10 + Math.floor(i / 12) * 20,
  ]);
  for (const type of NEW) {
    const pixels = await probe(plate([effect(type)]), points, 0.4);
    for (const [r, g, b, a] of pixels as [number, number, number, number][]) {
      expect.soft([r, g, b, a].every(Number.isFinite), type).toBe(true);
      expect.soft(a, type).toBeLessThanOrEqual(1.001);
      expect.soft(Math.min(r, g, b, a), type).toBeGreaterThanOrEqual(-0.001);
      expect.soft(Math.max(r, g, b) - a, type).toBeLessThanOrEqual(0.01);
    }
  }
});

test("transitions run from all of the layer to none of it", async () => {
  const points: [number, number][] = [
    [70, 50],
    [160, 100],
    [250, 150],
    [250, 50],
  ];
  const whole = await probe(plate([]), points);
  for (const type of ["linearWipe", "radialWipe", "dissolve"]) {
    expect(await probe(plate([effect(type, { progress: 0 })]), points), type).toEqual(whole);
    const gone = await probe(plate([effect(type, { progress: 1 })]), points);
    for (const pixel of gone) expect(pixel[3], type).toBeLessThan(0.01);
  }
  // Half way, a wipe to the right has taken the left side.
  const half = await probe(
    plate([effect("linearWipe", { progress: 0.5, angle: 0, softness: 0 })]),
    points,
  );
  expect(half[0]?.[3]).toBeLessThan(0.01);
  expect(half[2]?.[3]).toBeGreaterThan(0.99);
  // A radial wipe from the top, a quarter round: the upper right is gone, the upper left stays.
  const round = await probe(plate([effect("radialWipe", { progress: 0.25, softness: 0 })]), points);
  expect(round[3]?.[3]).toBeLessThan(0.01);
  expect(round[0]?.[3]).toBeGreaterThan(0.99);
});

test("chroma key removes the screen, keeps the subject and takes the spill off", async () => {
  const keyed = (size: [number, number], fill: string, x: number, params = {}) =>
    shape(size, fill, { position: [x, 100], effects: [effect("chromaKey", params)] });
  const doc = scene(
    [
      keyed([60, 160], "#00b140", 40),
      keyed([60, 60], "#d09070", 130),
      keyed([60, 60], "#80c878", 220, { tolerance: 0.1, edge: 0 }),
    ],
    320,
    200,
  );
  const [screen, skin, greenish] = await probe(doc, [
    [40, 100],
    [130, 100],
    [220, 100],
  ]);
  expect(screen?.[3]).toBeLessThan(0.01);
  expect(skin?.[3]).toBeGreaterThan(0.99);
  expect(skin?.[0]).toBeCloseTo(0xd0 / 255, 1);
  // A greenish subject stays, with its green pulled back towards the others.
  expect(greenish?.[3]).toBeGreaterThan(0.9);
  expect(greenish?.[1]).toBeLessThan(0.74);
});

test("inner and long shadows stay where they belong", async () => {
  const flat = (effects: object[]) =>
    scene([shape([100, 100], "#ffffff", { position: [100, 90], effects })], 320, 200);
  const inner = await probe(
    flat([effect("innerShadow", { distance: 16, radius: 0, angle: 90, opacity: 1 })]),
    [
      [100, 45],
      [100, 90],
      [100, 150],
    ],
  );
  expect(inner[0]?.[0]).toBeLessThan(0.05);
  expect(inner[1]?.[0]).toBeGreaterThan(0.99);
  expect(inner[2]?.[3]).toBeLessThan(0.01);
  const long = await probe(
    flat([effect("longShadow", { angle: 0, length: 120, fade: 0, opacity: 1 })]),
    [
      [160, 90],
      [268, 90],
      [280, 90],
      [40, 90],
    ],
  );
  expect(long[0]?.[3]).toBeGreaterThan(0.99);
  expect(long[1]?.[3]).toBeGreaterThan(0.99);
  expect(long[2]?.[3]).toBeLessThan(0.01);
  expect(long[3]?.[3]).toBeLessThan(0.01);
  const fading = await probe(flat([effect("longShadow", { angle: 0, length: 120, opacity: 1 })]), [
    [210, 90],
  ]);
  // 60 of 120 pixels along, half the shadow is left.
  expect(fading[0]?.[3]).toBeCloseTo(0.5, 1);
});

test("glass shows what is below, blurred, only inside its shape", async () => {
  const floor = shape([320, 200], "#000000", { position: [160, 100] });
  const stripes = Array.from({ length: 16 }, (_, i) =>
    shape([10, 200], i % 2 ? "#ffffff" : "#000000", { position: [i * 20 + 10, 100] }),
  );
  const pane = shape([160, 100], "#ffffff", {
    position: [160, 100],
    effects: [effect("glass", { blur: 30, refraction: 0, rim: 0, tintAmount: 0 })],
  });
  const doc = scene([floor, ...stripes, pane], 320, 200);
  const points: [number, number][] = [
    [150, 100],
    [170, 100],
    [150, 20],
    [170, 20],
  ];
  const [dark, light, outsideDark, outsideLight] = await probe(doc, points);
  expect(Math.abs((dark?.[0] ?? 0) - (light?.[0] ?? 1))).toBeLessThan(0.15);
  expect(Math.abs((outsideDark?.[0] ?? 0) - (outsideLight?.[0] ?? 0))).toBeGreaterThan(0.9);
});

test("neutral wheels change nothing, two levels are black or white, mirrors mirror", async () => {
  const points: [number, number][] = [
    [120, 80],
    [200, 120],
    [70, 100],
  ];
  const whole = await probe(plate([]), points);
  const neutral = effect("colorWheels", {
    lift: "#808080",
    gamma: "#808080",
    gain: "#808080",
  });
  const same = await probe(plate([neutral]), points);
  same.forEach((pixel, i) => {
    pixel.forEach((value, c) => {
      expect(value).toBeCloseTo(whole[i]?.[c] ?? -1, 2);
    });
  });
  for (const pixel of await probe(plate([effect("posterize", { levels: 2 })]), points)) {
    for (const value of pixel.slice(0, 3)) expect(Math.min(value, 1 - value)).toBeLessThan(0.05);
  }
  const folded = plate([effect("mirror", { segments: 1, angle: 0, center: [0.5, 0.5] as never })]);
  const [above, below] = await probe(folded, [
    [100, 60],
    [100, 140],
  ]);
  expect(above).toEqual(below);
});

const BACK = (): Layer[] => [
  shape([640, 360], "#000000", { position: [320, 180] }, gradient(160, "#141a3a", "#3b1d52")),
  shape([190, 190], "#ff6f61", { position: [170, 150] }, { shape: "ellipse" }),
  shape([160, 160], "#24c6c8", { position: [440, 230] }, { radius: v(36) }),
  shape([60, 300], "#ffd166", { position: [540, 140], rotation: 24 }, { radius: v(30) }),
];
const TITLE = (effects: object[], size = 120, content = "RUNE") =>
  text(content, size, { position: [320, 220], effects }, { weight: 900, fill: v("#ffffff") });
const DARK = (): Layer[] => [
  shape([640, 360], "#000000", { position: [320, 180] }, gradient(180, "#0a0c16", "#171a2b")),
];
const LIGHT = (): Layer[] => [
  shape([640, 360], "#000000", { position: [320, 180] }, gradient(180, "#f3ede2", "#e5dccb")),
];
const adjust = (effects: object[]) =>
  ({ ...shape([640, 360], "#000000"), type: "adjustment", props: {}, effects }) as unknown as Layer;
const SCREEN = () =>
  composition(
    [
      shape([360, 280], "#00b140", { position: [180, 140] }),
      shape([90, 90], "#e0a080", { position: [180, 90] }, { shape: "ellipse" }),
      text("KEYED", 100, { position: [180, 220] }, { weight: 900 }),
    ],
    { id: "k_screen00", width: 360, height: 280, background: "#00b140" },
  );
const picture = (type: string, params = {}) => [
  ...BACK(),
  TITLE([]),
  adjust([effect(type, params)]),
];

const LOOKS: Record<string, () => Layer[]> = {
  innerShadow: () => [
    ...LIGHT(),
    shape(
      [420, 190],
      "#6d5dfc",
      { position: [320, 180], effects: [effect("innerShadow")] },
      { radius: v(44) },
    ),
  ],
  innerGlow: () => [
    ...DARK(),
    shape(
      [420, 190],
      "#40308f",
      { position: [320, 180], effects: [effect("innerGlow")] },
      { radius: v(44) },
    ),
  ],
  longShadow: () => [
    shape([640, 360], "#ff8a5b", { position: [320, 180] }),
    TITLE([effect("longShadow", { length: 220 })], 150),
  ],
  glass: () => [
    ...BACK(),
    TITLE([], 190),
    shape(
      [380, 210],
      "#ffffff",
      { position: [300, 180], effects: [effect("glass")] },
      { radius: v(48) },
    ),
  ],
  godRays: () => [
    ...DARK(),
    TITLE([effect("godRays", { center: [0.5, 0.35] as never, threshold: 0.6 })], 150),
  ],
  lensFlare: () => [...DARK(), adjust([effect("lensFlare")])],
  colorField: () => [
    ...DARK(),
    shape(
      [520, 260],
      "#ffffff",
      { position: [320, 180], effects: [effect("colorField")] },
      { radius: v(40) },
    ),
  ],
  bulge: () => picture("bulge"),
  twirl: () => picture("twirl"),
  waveWarp: () => picture("waveWarp"),
  mirror: () => picture("mirror"),
  pixelate: () => picture("pixelate"),
  posterize: () => [
    shape([640, 360], "#000000", { position: [320, 180], effects: [effect("colorField")] }),
    TITLE([]),
    adjust([effect("posterize")]),
  ],
  halftone: () => picture("halftone"),
  "halftone-ink": () => picture("halftone", { mode: "ink" }),
  scanlines: () => picture("scanlines"),
  sharpen: () => picture("sharpen"),
  colorWheels: () => picture("colorWheels"),
  chromaKey: () => [
    ...BACK(),
    layer(
      "comp",
      { compId: "k_screen00", speed: 1, offset: 0 },
      {
        position: [320, 180],
        effects: [effect("chromaKey")],
      },
    ),
  ],
  linearWipe: () => [...DARK(), TITLE([effect("linearWipe")], 170)],
  radialWipe: () => [
    ...DARK(),
    shape(
      [260, 260],
      "#000000",
      { position: [320, 180], effects: [effect("radialWipe")] },
      { shape: "ellipse", ...gradient(135, "#ff6fae", "#7c5cff") },
    ),
  ],
  dissolve: () => [
    ...DARK(),
    shape(
      [460, 230],
      "#000000",
      { position: [320, 180], effects: [effect("dissolve")] },
      { radius: v(28), ...gradient(120, "#8f7bff", "#2bd4c0") },
    ),
  ],
};

test("pictures to look at", async () => {
  test.setTimeout(240_000);
  for (const [name, layers] of Object.entries(LOOKS)) {
    const data = await page.evaluate(
      (d) => window.harness.png(d as never, "k_main0000", 0.4, { scale: 1 }),
      scene(layers(), 640, 360, SCREEN()),
    );
    writeFileSync(`test-results/effects/${name}.png`, Buffer.from(data, "base64"));
  }
});
