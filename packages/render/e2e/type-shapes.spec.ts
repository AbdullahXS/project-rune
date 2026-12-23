/** Text animators, text on a path, dashed, wavering and repeated shapes. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Layer } from "@rune/document";
import { animator, composition, curve, document, keys, shape, text, v } from "./scene.ts";

let page: Page;
test.beforeAll(async ({ browser }) => {
  mkdirSync("test-results", { recursive: true });
  page = await browser.newPage();
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());

const scene = (layers: Layer[], width = 320, height = 200, extra: object = {}) =>
  document(composition(layers, { width, height, ...extra }));

const probe = (doc: unknown, points: [number, number][], time = 0, scale = 1) =>
  page.evaluate(
    (a) => window.harness.probe(a.doc as never, "k_main0000", a.time, { scale: a.scale }, a.points),
    { doc, points, time, scale },
  );
/** The box of everything brighter than a tenth, and how much light there is. */
async function lit(doc: unknown, width = 320, time = 0) {
  const rows = await page.evaluate(
    async (a) => {
      const out: number[][] = [];
      const h = a.doc.compositions?.k_main0000?.height as number;
      for (let y = 0; y < h; y += 1) {
        out.push(
          await window.harness.line(
            a.doc as never,
            "k_main0000",
            a.time,
            { scale: 1 },
            { row: y, channel: 0 },
          ),
        );
      }
      return out;
    },
    { doc: doc as { compositions?: Record<string, { height: number }> }, time },
  );
  let [x0, y0, x1, y1, sum] = [width, rows.length, 0, 0, 0];
  rows.forEach((row, y) => {
    row.forEach((value, x) => {
      sum += value;
      if (value < 0.1) return;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    });
  });
  return { x0, y0, x1, y1, sum, max: Math.max(...rows.map((r) => Math.max(...r))) };
}

const word = (animators: object[], props: object = {}, extra: object = {}) =>
  scene([
    text(
      "HIHI",
      60,
      { position: [160, 130], ...extra },
      { ...(animators.length && { animators }), ...props },
    ),
  ]);

test("animators move, hide, grow, space and colour letters", async () => {
  const plain = await lit(word([]));

  const moved = await lit(word([animator({ position: v([0, -40]) })]));
  expect(moved.y0).toBeGreaterThan(plain.y0 - 43);
  expect(moved.y0).toBeLessThan(plain.y0 - 37);
  expect(Math.abs(moved.x0 - plain.x0)).toBeLessThanOrEqual(1);

  // Half of the letters, and a negative weight moves the other way.
  const half = await lit(
    word([animator({ position: v([0, -40]) }, { end: v(0.5), amount: v(-1) })]),
  );
  expect(half.y1).toBeGreaterThan(plain.y1 + 37);
  expect(Math.abs(half.y0 - plain.y0)).toBeLessThanOrEqual(2);

  const hidden = await lit(word([animator({ opacity: v(0) }, { end: v(0.5) })]));
  expect(hidden.x0).toBeGreaterThan(plain.x0 + 30);
  expect(Math.abs(hidden.x1 - plain.x1)).toBeLessThanOrEqual(1);
  expect(hidden.sum / plain.sum).toBeGreaterThan(0.4);
  expect(hidden.sum / plain.sum).toBeLessThan(0.6);

  // Centred text stays centred when tracking pushes letters apart: 3 gaps of 0.2 em.
  const spaced = await lit(word([animator({ tracking: v(0.2) })]));
  expect(spaced.x1 - spaced.x0 - (plain.x1 - plain.x0)).toBeGreaterThan(33);
  expect(spaced.x1 - spaced.x0 - (plain.x1 - plain.x0)).toBeLessThan(39);
  expect(Math.abs(spaced.x0 + spaced.x1 - plain.x0 - plain.x1)).toBeLessThanOrEqual(2);

  const red = word([animator({ fill: v("#ff0000") })]);
  const green = await page.evaluate(
    (a) => window.harness.line(a as never, "k_main0000", 0, { scale: 1 }, { row: 100, channel: 1 }),
    red,
  );
  expect(Math.max(...green)).toBeLessThan(0.01);
  expect((await lit(red)).max).toBeGreaterThan(0.99);

  // Scale turns about the middle of each letter's baseline-to-cap box.
  const small = await lit(word([animator({ scale: v([0.5, 0.5]) })]));
  expect(Math.abs(small.y0 + small.y1 - plain.y0 - plain.y1)).toBeLessThanOrEqual(2);
  expect((small.y1 - small.y0) / (plain.y1 - plain.y0)).toBeCloseTo(0.5, 1);
});

test("blur is smooth, grows with the amount and keeps the light", async () => {
  const at = (blur: number) => lit(word([animator({ blur: v(blur) })]));
  const [sharp, soft, softer] = [await at(0), await at(6), await at(18)];
  expect(soft.max).toBeLessThan(sharp.max + 0.01);
  expect(softer.max).toBeLessThan(soft.max);
  expect(softer.sum / sharp.sum).toBeGreaterThan(0.93);
  expect(softer.sum / sharp.sum).toBeLessThan(1.07);
  expect((await at(0.2)).sum / sharp.sum).toBeCloseTo(1, 2);
});

test("see-through letters that touch do not show through each other", async () => {
  const doc = word([animator({ position: v([0, 0]) })], {
    tracking: v(-0.4),
    fill: v("#ffffff80"),
  });
  expect((await lit(doc)).max).toBeLessThan(0.51);
  const layered = scene([
    text(
      "HIHI",
      60,
      { position: [160, 130], opacity: 0.5 },
      { tracking: v(-0.4), animators: [animator({})] },
    ),
  ]);
  expect((await lit(layered)).max).toBeLessThan(0.51);
});

test("words, lines, joined scripts, emoji and accents", async () => {
  const gone = (content: string, unit: string, end: number) =>
    scene([
      text(
        content,
        40,
        { position: [160, 90] },
        {
          animators: [animator({ opacity: v(0) }, { unit, end: v(end) })],
        },
      ),
    ]);
  const all = (content: string) => scene([text(content, 40, { position: [160, 90] })]);

  const both = await lit(all("II II"));
  const first = await lit(gone("II II", "word", 0.5));
  expect(first.x0).toBeGreaterThan((both.x0 + both.x1) / 2);
  const lines = await lit(gone("II\nII", "line", 0.5));
  expect(lines.y0).toBeGreaterThan((await lit(all("II\nII"))).y0 + 30);

  // Arabic stays joined: the same picture as plain text, and it goes as one word.
  const arabic = "مرحبا";
  const whole = await lit(all(arabic));
  const still = await lit(word([], {}, {}));
  expect(still.sum).toBeGreaterThan(0);
  const kept = await lit(gone(arabic, "letter", 0));
  // A scaled texture and text drawn at its size differ slightly in weight.
  expect(Math.abs(kept.sum / whole.sum - 1)).toBeLessThan(0.1);
  expect(Math.abs(kept.x1 - kept.x0 - (whole.x1 - whole.x0))).toBeLessThanOrEqual(2);
  expect((await lit(gone(arabic, "letter", 1))).sum).toBe(0);

  // A family emoji and an accented letter are one unit each.
  const units = await lit(gone("e\u0301👩‍👩‍👧 II", "letter", 0.5));
  expect(units.sum).toBeGreaterThan(0);
  const half = await lit(gone("e\u0301e\u0301", "letter", 0.5));
  expect(half.sum / (await lit(all("e\u0301e\u0301"))).sum).toBeCloseTo(0.5, 1);
});

test("text runs along a path and round a closed one", async () => {
  const down = scene([
    text(
      "IIII",
      30,
      { position: [100, 20] },
      {
        align: "left",
        path: curve(false, { p: [0, 0] }, { p: [0, 160] }),
      },
    ),
  ]);
  const a = await lit(down);
  // Turned a quarter: the letters stack downwards, to the right of the path.
  expect(a.y1 - a.y0).toBeGreaterThan((a.x1 - a.x0) * 1.5);
  expect(a.x0).toBeGreaterThanOrEqual(99);
  const k = 0.5523 * 60;
  const ring = (offset: number) =>
    scene([
      text(
        "RUNE",
        24,
        { position: [160, 100] },
        {
          align: "center",
          pathOffset: v(offset),
          path: curve(
            true,
            { p: [0, -60], i: [-k, 0], o: [k, 0] },
            { p: [60, 0], i: [0, -k], o: [0, k] },
            { p: [0, 60], i: [k, 0], o: [-k, 0] },
            { p: [-60, 0], i: [0, k], o: [0, -k] },
          ),
        },
      ),
    ]);
  // Centred text sits in the middle of the path: half way round, at the bottom.
  const bottom = await lit(ring(0));
  const top = await lit(ring(0.5));
  expect(top.y1).toBeLessThan(60);
  expect(bottom.y0).toBeGreaterThan(140);
  const wrapped = await lit(ring(1));
  expect(wrapped).toMatchObject({ x0: bottom.x0, y0: bottom.y0 });
});

test("dashes, wiggle and copies", async () => {
  const stroked = (props: object) =>
    scene([
      shape(
        [200, 120],
        null,
        { position: [160, 100] },
        { stroke: v("#ffffff"), strokeWidth: v(8), ...props },
      ),
    ]);
  // The top edge starts at x = 60: 20 on, 20 off.
  const dashed = stroked({ dash: { length: v(20), gap: v(20), offset: v(0) } });
  const [on, off, next] = await probe(dashed, [
    [70, 40],
    [90, 40],
    [110, 40],
  ]);
  expect(on?.[0]).toBeGreaterThan(0.99);
  expect(off?.[0]).toBeLessThan(0.01);
  expect(next?.[0]).toBeGreaterThan(0.99);
  const [shifted] = await probe(stroked({ dash: { length: v(20), gap: v(20), offset: v(20) } }), [
    [90, 40],
  ]);
  expect(shifted?.[0]).toBeGreaterThan(0.99);
  // Trim comes before the dashes: nothing past the trimmed quarter.
  const trimmed = stroked({
    dash: { length: v(20), gap: v(20), offset: v(0) },
    trim: { start: v(0), end: v(0.25), offset: v(0) },
  });
  expect((await lit(trimmed)).x1).toBeLessThan(230);

  const wavy = stroked({ wiggle: { size: v(12), detail: v(9.5), evolution: v(0.3), seed: 4 } });
  const calm = await lit(stroked({}));
  const bent = await lit(wavy);
  expect(Math.abs(bent.sum / calm.sum - 1)).toBeLessThan(0.25);
  expect(bent.x1 - bent.x0).toBeGreaterThan(calm.x1 - calm.x0 - 20);
  expect(bent).not.toMatchObject({ x0: calm.x0, y0: calm.y0, x1: calm.x1, y1: calm.y1 });
  expect(
    await probe(wavy, [
      [160, 100],
      [60, 40],
    ]),
  ).toEqual(
    await probe(wavy, [
      [160, 100],
      [60, 40],
    ]),
  );

  const row = scene([
    shape(
      [30, 30],
      "#ffffff",
      { position: [50, 100] },
      {
        repeat: {
          copies: v(3.5),
          offset: v(0),
          position: v([60, 0]),
          scale: v([1, 1]),
          rotation: v(0),
          fade: v(0.25),
        },
      },
    ),
  ]);
  const values = await probe(row, [
    [50, 100],
    [110, 100],
    [170, 100],
    [230, 100],
    [290, 100],
  ]);
  const reds = values.map((p) => p[0] as number);
  // Opacity falls towards the fade of the last copy; the half copy is fading in.
  expect(reds[0]).toBeCloseTo(1, 2);
  expect(reds[1]).toBeCloseTo(0.75, 2);
  expect(reds[2]).toBeCloseTo(0.5, 2);
  expect(reds[3]).toBeCloseTo(0.125, 2);
  expect(reds[4]).toBe(0);
  const bounds = await page.evaluate((d) => {
    const content = {
      type: "shape" as const,
      shape: "rect" as const,
      size: [30, 30] as [number, number],
      radius: 0,
      points: 5,
      inner: 0.5,
      paint: {
        fill: [1, 1, 1, 1],
        stroke: null,
        strokeWidth: 0,
        strokeCap: "butt",
        strokeJoin: "miter",
      },
      copies: [
        { matrix: [1, 0, 0, 1, 0, 0], opacity: 1 },
        { matrix: [2, 0, 0, 2, 100, 0], opacity: 1 },
      ],
    };
    return window.harness.contentBounds(content as never, d as never);
  }, row);
  expect(bounds).toEqual({ x: -15, y: -30, width: 145, height: 60 });
});

test("half size looks like full size, and moving letters blur", async () => {
  const doc = scene([
    text(
      "Motion type",
      44,
      { position: [160, 110] },
      {
        animators: [
          animator(
            {
              position: v([0, -50]),
              opacity: v(0),
              blur: v(10),
              rotation: v(30),
              scale: v([1.5, 1.5]),
            },
            { shape: "smooth", offset: v(0.1) },
          ),
        ],
      },
    ),
  ]);
  const difference = await page.evaluate(
    (d) => window.harness.scaleDifference(d as never, "k_main0000", 0),
    doc,
  );
  expect(difference.mean).toBeLessThan(0.008);

  const flying = (motionBlur: boolean) =>
    scene(
      [
        text(
          "I",
          80,
          { position: [160, 130], motionBlur },
          {
            animators: [animator({ position: keys([0, [-300, 0]], [1, [300, 0]]) })],
          },
        ),
      ],
      320,
      200,
      { motionBlur: { enabled: true, shutter: 180, samples: 32 } },
    );
  const sharp = await lit(flying(false), 320, 0.5);
  const smeared = await lit(flying(true), 320, 0.5);
  expect(smeared.x1 - smeared.x0).toBeGreaterThan(sharp.x1 - sharp.x0 + 6);
});

test("pictures to look at", async () => {
  const k = 0.5523 * 230;
  const layers: Layer[] = [
    shape([1280, 720], "#0b0d17", { position: [640, 360] }),
    text(
      "Letters arrive one by one",
      70,
      { position: [640, 130] },
      {
        animators: [
          animator(
            {
              position: v([0, 60]),
              opacity: v(0),
              blur: v(24),
              rotation: v(25),
              scale: v([0.6, 0.6]),
            },
            { shape: "ramp-up", start: v(0.35), end: v(0.95) },
          ),
        ],
      },
    ),
    text(
      "Words lift, lines lean",
      54,
      { position: [640, 230] },
      {
        animators: [
          animator(
            { position: v([0, -24]), fill: v("#ffb45c") },
            { unit: "word", shape: "triangle" },
          ),
          animator({ tracking: v(0.12) }, { unit: "line" }),
        ],
      },
    ),
    text(
      "Tracking pushes • see-through overlap",
      46,
      { position: [640, 310] },
      {
        tracking: v(-0.12),
        fill: v("#ffffff99"),
        stroke: v("#7c5cff99"),
        strokeWidth: v(4),
        animators: [animator({ tracking: v(0.2) }, { shape: "ramp-up" })],
      },
    ),
    text(
      "مرحبا بالعالم · café 👩‍🚀 ✨",
      50,
      { position: [640, 392] },
      {
        animators: [animator({ position: v([0, -18]), fill: v("#66e3c4") }, { shape: "round" })],
      },
    ),
    text(
      "RUNE · MOTION · STUDIO · RUNE · MOTION ·",
      34,
      { position: [280, 560] },
      {
        align: "left",
        fill: v("#ffd27a"),
        path: curve(
          true,
          { p: [0, -130], i: [-k * 0.6, 0], o: [k * 0.6, 0] },
          { p: [230, 0], i: [0, -k * 0.35], o: [0, k * 0.35] },
          { p: [0, 130], i: [k * 0.6, 0], o: [-k * 0.6, 0] },
          { p: [-230, 0], i: [0, k * 0.35], o: [0, -k * 0.35] },
        ),
      },
    ),
    shape(
      [250, 190],
      null,
      { position: [720, 560] },
      {
        shape: "ellipse",
        stroke: v("#66e3c4"),
        strokeWidth: v(9),
        strokeCap: "round",
        dash: { length: v(0), gap: v(22), offset: v(0) },
        wiggle: { size: v(14), detail: v(7), evolution: v(0.4), seed: 2 },
      },
    ),
    shape(
      [90, 90],
      null,
      { position: [720, 560] },
      {
        shape: "star",
        points: v(6),
        radius: v(8),
        stroke: v("#ff6fae"),
        strokeWidth: v(5),
        strokeJoin: "round",
        wiggle: { size: v(7), detail: v(12), evolution: v(1.2), seed: 9 },
      },
    ),
    shape(
      [70, 70],
      "#7c5cff",
      { position: [1060, 560] },
      {
        radius: v(16),
        stroke: v("#ffffff"),
        strokeWidth: v(2),
        repeat: {
          copies: v(12),
          offset: v(0),
          position: v([10, -6]),
          scale: v([1.07, 1.07]),
          rotation: v(30),
          fade: v(0.05),
        },
      },
    ),
  ];
  const data = await page.evaluate(
    (d) => window.harness.png(d as never, "k_main0000", 0, { scale: 1 }),
    scene(layers, 1280, 720),
  );
  writeFileSync("test-results/type-shapes.png", Buffer.from(data, "base64"));
});
