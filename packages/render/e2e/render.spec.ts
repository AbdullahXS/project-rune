import { expect, type Page, test } from "@playwright/test";
import { LAYER_BLEND_MODES } from "@rune/document";
import type { Harness } from "../harness/main.ts";
import { composite } from "../src/blend.ts";
import {
  box,
  composition,
  document,
  effect,
  faults,
  keys,
  LOOK,
  layer,
  mask,
  shape,
  text,
  v,
} from "./scene.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

const id = "k_main0000";
let page: Page;
const errors: string[] = [];

test.describe.configure({ mode: "default" });
test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());
test.afterEach(() => {
  // Shader compile failures only show in the console.
  expect(faults(errors, /shader|WebGL|GL_|Error/i)).toEqual([]);
  errors.length = 0;
});

type Points = [number, number][];
const probe = (
  doc: unknown,
  points: Points,
  time = 0,
  options: { scale: number; transparent?: boolean; samples?: number } = { scale: 1 },
) =>
  page.evaluate((a) => window.harness.probe(a.doc as never, a.id, a.time, a.options, a.points), {
    doc,
    id,
    time,
    options,
    points,
  });
const line = (doc: unknown, at: { row?: number; column?: number; channel: number }, time = 0) =>
  page.evaluate((a) => window.harness.line(a.doc as never, a.id, a.time, { scale: 1 }, a.at), {
    doc,
    id,
    time,
    at,
  });

const close = (got: number[] | undefined, want: number[], tolerance = 2.5 / 255) => {
  want.forEach((value, i) => {
    expect(Math.abs((got?.[i] ?? -1) - value), `channel ${i}: ${got} vs ${want}`).toBeLessThan(
      tolerance,
    );
  });
};

const rgb = (hex: string, a = 1) => {
  const n = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  return [...n, a] as [number, number, number, number];
};

test("every blend mode matches the published formula", async () => {
  const pairs = [
    { back: "#cc6633", front: "#3380e6", backAlpha: 1, frontAlpha: 1 },
    { back: "#336699", front: "#e6cc4d", backAlpha: 1, frontAlpha: 0.6 },
    { back: "#b31a80", front: "#1ab34d", backAlpha: 0.5, frontAlpha: 0.8 },
  ];
  for (const pair of pairs) {
    for (const mode of LAYER_BLEND_MODES) {
      const doc = document(
        composition([
          shape([320, 200], pair.back, { position: [160, 100], opacity: pair.backAlpha }),
          shape([100, 100], pair.front, {
            position: [160, 100],
            opacity: pair.frontAlpha,
            blend: mode,
          }),
        ]),
      );
      const [got] = await probe(doc, [[160, 100]], 0, { scale: 1, transparent: true });
      const want = composite(
        mode,
        rgb(pair.back, pair.backAlpha),
        rgb(pair.front, pair.frontAlpha),
      );
      const premultiplied = [want[0] * want[3], want[1] * want[3], want[2] * want[3], want[3]];
      expect
        .soft(
          Math.max(...premultiplied.map((value, i) => Math.abs(value - (got?.[i] ?? -1)))),
          `${mode} ${pair.back} under ${pair.front}`,
        )
        .toBeLessThan(2 / 255);
    }
  }
});

test("masks add, subtract, intersect, invert, expand and feather", async () => {
  const white = (masks: object[]) =>
    document(composition([shape([200, 120], "#ffffff", { position: [160, 100], masks: masks })]));
  const at: Points = [
    [90, 100],
    [160, 100],
    [230, 100],
    [20, 20],
  ];
  const red = async (masks: object[]) => (await probe(white(masks), at)).map((p) => p[0] as number);
  const left = box(-100, -60, 120, 120);
  const right = box(-20, -60, 120, 120);
  close(await red([mask(left)]), [1, 1, 0, 0]);
  close(await red([mask(left), mask(right)]), [1, 1, 1, 0]);
  close(await red([mask(left), mask(right, { mode: "subtract" })]), [1, 0, 0, 0]);
  close(await red([mask(left), mask(right, { mode: "intersect" })]), [0, 1, 0, 0]);
  close(await red([mask(left, { inverted: true })]), [0, 0, 1, 0]);
  close(await red([mask(left, { mode: "subtract" })]), [0, 0, 1, 0]);
  close(await red([mask(left, { opacity: 0.5 })]), [0.5, 0.5, 0, 0]);
  close(await red([mask(box(-60, -40, 40, 80), { expansion: 20 })]), [1, 0, 0, 0]);
  close(await red([mask(box(-90, -60, 180, 120), { expansion: -30 })]), [0, 1, 0, 0]);
  const soft = await line(white([mask(box(-100, -60, 100, 120), { feather: 30 })]), {
    row: 100,
    channel: 0,
  });
  expect(soft[160]).toBeGreaterThan(0.45);
  expect(soft[160]).toBeLessThan(0.55);
  expect(soft[140]).toBeGreaterThan(0.93);
  expect(soft[180]).toBeLessThan(0.07);
  for (let x = 120; x < 200; x++) {
    expect((soft[x + 1] as number) - (soft[x] as number)).toBeLessThanOrEqual(0.001);
  }
});

test("the four matte modes", async () => {
  // Matte: mid grey at 80 % opacity on the left half.
  const run = async (mode: string) => {
    const matte = shape([160, 200], "#808080", { position: [80, 100], opacity: 0.8 });
    const fill = shape([320, 200], "#ffffff", {
      position: [160, 100],
      matte: { layerId: matte.id, mode },
    });
    const points: Points = [
      [80, 100],
      [240, 100],
    ];
    return (await probe(document(composition([matte, fill])), points)).map((p) => p[0] as number);
  };
  const luma = (128 / 255) * 0.8;
  close(await run("alpha"), [0.8, 0]);
  close(await run("alpha-inverted"), [0.2, 1]);
  close(await run("luma"), [luma, 0]);
  close(await run("luma-inverted"), [1 - luma, 1]);
});

test("blurs go the way they say, and a huge gaussian has no steps", async () => {
  const dot = (effects: object[]) =>
    document(
      composition([shape([20, 20], "#ffffff", { position: [160, 100], effects })], {
        width: 320,
        height: 200,
      }),
    );
  const across = dot([effect("directionalBlur", { length: 100, angle: 0 })]);
  const row = await line(across, { row: 100, channel: 0 });
  const column = await line(across, { column: 160, channel: 0 });
  expect(row[120]).toBeGreaterThan(0.1);
  expect(row[200]).toBeGreaterThan(0.1);
  expect(column[60]).toBeLessThan(0.001);
  expect(column[85]).toBeLessThan(0.001);
  // A box blur of a 20 px square over 100 px has a flat top of a fifth.
  expect(row[160]).toBeGreaterThan(0.18);
  expect(row[160]).toBeLessThan(0.22);

  const down = dot([effect("directionalBlur", { length: 100, angle: 90 })]);
  expect((await line(down, { column: 160, channel: 0 }))[60]).toBeGreaterThan(0.1);

  const gauss = dot([effect("blur", { radius: 40 })]);
  const g = await line(gauss, { row: 100, channel: 0 });
  const h = await line(gauss, { column: 160, channel: 0 });
  close([g[130] as number], [g[189] as number], 0.01);
  close([g[140] as number], [h[80] as number], 0.01);

  const half = document(
    composition(
      [
        shape([2000, 2000], "#ffffff", {
          position: [-40, 600],
          effects: [effect("blur", { radius: 500 })],
        }),
      ],
      { width: 1920, height: 1080 },
    ),
  );
  const ramp = await line(half, { row: 500, channel: 0 });
  expect(ramp[300]).toBeGreaterThan((ramp[1700] as number) + 0.5);
  let kink = 0;
  for (let x = 4; x < 1916; x++) {
    const second = (ramp[x + 4] as number) - 2 * (ramp[x] as number) + (ramp[x - 4] as number);
    kink = Math.max(kink, Math.abs(second));
  }
  expect(kink).toBeLessThan(0.004);
});

test("a half-size preview shows the same picture", async () => {
  const doc = document(
    composition(
      [
        shape([640, 400], "#203060", { position: [320, 200] }),
        shape([200, 200], "#ff5533", { position: [200, 200] }, { radius: v(40) }),
        text("Rune", 120, {
          position: [400, 220],
          effects: [
            effect("dropShadow", { distance: 20, radius: 24 }),
            effect("glow", { radius: 40, threshold: 0.4 }),
          ],
        }),
        shape([300, 60], "#33ddaa", {
          position: [320, 340],
          effects: [effect("outline", { width: 8 }), effect("bevel", { size: 16 })],
          masks: [mask(box(-150, -30, 260, 60), { feather: 20 })],
        }),
        layer(
          "adjustment",
          {},
          {
            effects: [effect("turbulence", { amount: 16, size: 90 }), effect("vignette")],
          },
        ),
      ],
      { width: 640, height: 400 },
    ),
  );
  const diff = await page.evaluate((a) => window.harness.scaleDifference(a.doc as never, a.id, 0), {
    doc,
    id,
  });
  expect(diff.mean).toBeLessThan(0.006);
  // Glyph and shape edges rasterise slightly differently at half size.
  expect(diff.big).toBeLessThan(0.006);
});

test("motion blur is as wide as the movement during the shutter", async () => {
  // 3000 px/s at 30 fps with a 180 degree shutter travels 50 px while open.
  const moving = shape([60, 60], "#ffffff", {
    position: keys<[number, number]>([0, [100, 100]], [1, [3100, 100]]),
    motionBlur: true,
  });
  const doc = document(
    composition([moving], {
      width: 600,
      motionBlur: { enabled: true, shutter: 180, samples: 128 },
    }),
  );
  const row = await line(doc, { row: 100, channel: 0 }, 2 / 30);
  const lit = row.map((value, x) => [value, x] as const).filter(([value]) => value > 0.02);
  // Centred on x = 300: the square plus the travel.
  expect((lit.at(-1)?.[1] ?? 0) - (lit[0]?.[1] ?? 0)).toBeGreaterThan(104);
  expect((lit.at(-1)?.[1] ?? 0) - (lit[0]?.[1] ?? 0)).toBeLessThan(113);
  expect(row[300]).toBeGreaterThan(0.99);
  // Averaged as light: half coverage is brighter than half grey.
  expect(row[270]).toBeGreaterThan(0.68);
  expect(row[270]).toBeLessThan(0.79);
  const steps = row.slice(248, 292).map((value, i) => value - (row[247 + i] as number));
  expect(Math.max(...steps)).toBeLessThan(0.12);
  const [sharp] = await probe(doc, [[266, 100]], 2 / 30, { scale: 1, samples: 0 });
  expect(sharp?.[0]).toBeLessThan(0.01);
});

test("motion blur of an adjustment: its moving mask is as soft as the movement", async () => {
  const invert = (extra: object) =>
    layer(
      "adjustment",
      {},
      {
        position: keys<[number, number]>([0, [100, 100]], [1, [3100, 100]]),
        effects: [effect("levels", { outBlack: 1, outWhite: 0 })],
        masks: [mask(box(-30, -30, 60, 60))],
        ...extra,
      },
    );
  const of = (extra: object) =>
    line(
      document(
        composition([invert(extra)], {
          width: 600,
          motionBlur: { enabled: true, shutter: 180, samples: 128 },
        }),
      ),
      { row: 100, channel: 0 },
      2 / 30,
    );
  // The same movement as the square above, seen as black turned white.
  const row = await of({ motionBlur: true });
  const lit = row.flatMap((value, x) => (value > 0.02 ? [x] : []));
  expect((lit.at(-1) ?? 0) - (lit[0] ?? 0)).toBeGreaterThan(104);
  expect((lit.at(-1) ?? 0) - (lit[0] ?? 0)).toBeLessThan(113);
  expect(row[300]).toBeGreaterThan(0.99);
  expect(row[270]).toBeGreaterThan(0.68);
  expect(row[270]).toBeLessThan(0.79);
  const sharp = await of({});
  expect(sharp[266]).toBeLessThan(0.01);
  expect(sharp[274]).toBeGreaterThan(0.99);
});

test("glass that shapes another layer shows what lies below that layer", async () => {
  const pane = shape([200, 200], "#000000", {
    position: [160, 100],
    effects: [effect("glass", { blur: 0, refraction: 0, rim: 0, tintAmount: 0 })],
  });
  const doc = document(
    composition([
      shape([160, 200], "#ffffff", { position: [80, 100] }),
      pane,
      shape([320, 200], "#ff0000", {
        position: [160, 100],
        matte: { layerId: pane.id, mode: "luma" },
      }),
    ]),
  );
  const [light, dark] = await probe(doc, [
    [120, 60],
    [200, 60],
  ]);
  // White below lets the red through, black does not.
  close(light, [1, 0, 0, 1], 0.03);
  close(dark, [0, 0, 0, 1], 0.03);
});

test("nested compositions, adjustment layers, parenting by matrix and pictures", async () => {
  const inner = composition([shape([40, 40], "#ff0000", { position: [20, 20] })], {
    id: "k_inner000",
    width: 100,
    height: 100,
    background: "#00ff00",
  });
  const nest = layer("comp", { compId: inner.id, offset: 0, speed: 1 }, { position: [100, 100] });
  const invert = layer(
    "adjustment",
    {},
    {
      effects: [effect("levels", { outBlack: 1, outWhite: 0 })],
      masks: [mask(box(200, 0, 120, 200))],
    },
  );
  const photo = layer(
    "image",
    { assetId: "a_photo000" },
    {
      position: [260, 100],
      scale: [0.2, 0.2],
    },
  );
  const ring = layer("vector", { assetId: "a_draw0000" }, { position: [200, 40] });
  const gone = layer("image", { assetId: "a_missing0" }, { position: [50, 50] });
  const doc = document(composition([nest, ring, photo, gone, invert]), inner);
  const [inside, background, outside, sky, ringPixel] = await probe(doc, [
    [70, 70],
    [130, 130],
    [180, 100],
    [230, 75],
    [160, 40],
  ]);
  close(inside, [1, 0, 0, 1]);
  // A nested composition has no background of its own.
  close(background, [0, 0, 0, 1]);
  close(outside, [0, 0, 0, 1]);
  // The photo's dark sky, turned light by the adjustment inside its mask.
  expect(sky?.[0]).toBeGreaterThan(0.75);
  close(ringPixel, [0x7c / 255, 0x5c / 255, 1, 1], 0.03);
  const report = await page.evaluate((a) => window.harness.load(a.doc as never, a.id), { doc, id });
  expect(report.missing).toEqual(["Lost picture"]);
});

test("layers scaled to nothing or flipped, and trimmed outlines", async () => {
  const doc = document(
    composition([
      shape([100, 100], "#ffffff", { position: [50, 50], scale: [0, 1] }),
      shape([60, 60], "#ff0000", { position: [100, 100], scale: [-1, 1] }),
      // The offset takes the drawn half of the circle across its start at twelve o'clock.
      shape(
        [100, 100],
        null,
        { position: [240, 100] },
        {
          shape: "ellipse",
          stroke: v("#00ff00"),
          strokeWidth: v(10),
          trim: { start: v(0), end: v(0.5), offset: v(0.75) },
        },
      ),
    ]),
  );
  const [zero, flipped, left, top, right, bottom] = await probe(doc, [
    [50, 50],
    [100, 100],
    [190, 98],
    [240, 50],
    [290, 98],
    [240, 150],
  ]);
  close(zero, [0, 0, 0]);
  close(flipped, [1, 0, 0]);
  close(left, [0, 1, 0]);
  close(top, [0, 1, 0]);
  close(right, [0, 1, 0]);
  close(bottom, [0, 0, 0]);
});

test("the same moment is always the same picture", async () => {
  const doc = document(
    composition([
      shape([320, 200], "#335577", { position: [160, 100] }),
      text("Grain", 80, {
        position: [160, 120],
        effects: [effect("grain", { amount: 0.5 }), effect("glitch", { amount: 30 })],
      }),
      layer("adjustment", {}, { effects: [effect("lightLeak"), effect("grain")] }),
    ]),
  );
  expect(
    await page.evaluate((a) => window.harness.deterministic(a.doc as never, a.id, 0.5), {
      doc,
      id,
    }),
  ).toBe(true);
  const [a] = await probe(doc, [[20, 20]], 0.5);
  const later = await probe(doc, [[20, 20]], 0.5 + 1 / 30);
  expect(later[0]).not.toEqual(a);
});

test("every effect changes something and nothing turns invalid", async () => {
  const { EFFECT_TYPES } = await import("@rune/document");
  const settings: Record<string, Record<string, unknown>> = {
    adjust: { exposure: 1 },
    levels: { gamma: 2 },
    curves: {},
    // Without its file a look changes nothing.
    look: { lut: LOOK.id },
    lightSweep: { position: 0.5 },
    // The points are sparse, so only a wide halo reaches them.
    sharpen: { amount: 4, radius: 20 },
  };
  const points: Points = Array.from({ length: 108 }, (_, i) => [
    24 + (i % 12) * 25,
    24 + Math.floor(i / 12) * 19,
  ]);
  const make = (effects: object[]) => {
    const doc = document(
      composition([
        shape(
          [220, 110],
          "#c0603a",
          { position: [160, 100], effects },
          { radius: v(30), stroke: v("#40e0ff"), strokeWidth: v(8) },
        ),
      ]),
    );
    (doc.assets as Record<string, unknown>)[LOOK.id] = LOOK;
    return doc;
  };
  const alpha = { scale: 1, transparent: true };
  const before = await probe(make([]), points, 0, alpha);
  for (const type of EFFECT_TYPES) {
    const made = effect(type, settings[type] ?? {});
    if (type === "curves") {
      made.params = {
        master: [
          [0, 0],
          [0.5, 0.75],
          [1, 1],
        ],
      } as never;
    }
    const after = await probe(make([made]), points, 0, alpha);
    const all = after.flat();
    expect.soft(all.every(Number.isFinite), type).toBe(true);
    const change = after.reduce(
      (sum, p, i) =>
        sum + p.reduce((s, value, c) => s + Math.abs(value - (before[i]?.[c] ?? 0)), 0),
      0,
    );
    expect.soft(change, type).toBeGreaterThan(0.05);
  }
});

test("the stage comes back after the graphics context is lost", async () => {
  const doc = document(
    composition([
      shape([100, 100], "#ff8800", { position: [160, 100], effects: [effect("blur")] }),
      text("Back", 40, { position: [160, 180] }),
    ]),
  );
  const worst = await page.evaluate((a) => window.harness.loseContext(a.doc as never, a.id), {
    doc,
    id,
  });
  expect(worst).toBeLessThan(1 / 255);
});

test("the canvas shows the whole frame at every size, the right way up", async () => {
  const doc = document(
    composition([shape([640, 200], "#ff0000", { position: [320, 100] })], {
      width: 640,
      height: 400,
      background: "#0000ff",
    }),
  );
  for (const scale of [1, 0.25, 2]) {
    const png = await page.evaluate(
      (a) => window.harness.png(a.doc as never, a.id, 0, { scale: a.scale }),
      { doc, id, scale },
    );
    const got = await page.evaluate(async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(data)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d") as OffscreenCanvasRenderingContext2D;
      ctx.drawImage(bitmap, 0, 0);
      const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data];
      const { width, height } = bitmap;
      return { width, height, top: at(width - 2, 1), bottom: at(width - 2, height - 2) };
    }, `data:image/png;base64,${png}`);
    expect([got.width, got.height]).toEqual([640 * scale, 400 * scale]);
    expect(got.top).toEqual([255, 0, 0, 255]);
    expect(got.bottom).toEqual([0, 0, 255, 255]);
  }
});

test("letters drawn one by one stand where the whole line puts them", async () => {
  const film = (tracking: object) =>
    document(
      composition([
        text("AVATAR, Tofu & Ways", 40, { position: [200, 110] }, { tracking, width: undefined }),
      ]),
    );
  for (const spacing of [0.05, -0.04]) {
    const share = await page.evaluate(
      ([a, b, i]) => window.harness.difference(a as never, b as never, i, 0),
      [film(v(spacing)), film(keys([0, spacing], [5, spacing])), id] as const,
    );
    expect(share).toBeLessThan(0.01);
  }
});

test("a glowing layer that grows on every frame does not pile up buffers", async () => {
  const at = (from: [number, number], to: [number, number]) => keys([0, from], [1, to]);
  const growing = shape([200, 200], "#ffaa55", {
    position: [200, 150],
    effects: [effect("glow", { radius: 60 })],
  });
  growing.transform.scale = at([0.2, 0.2], [6, 6]) as never;
  const bytes = await page.evaluate(([d, i]) => window.harness.memory(d as never, i), [
    document(composition([growing], { width: 1280, height: 720 })),
    id,
  ] as const);
  // One 1280 x 720 half-float buffer is 7 MB. It was over 400 MB when sizes were kept for long.
  expect(bytes / 2 ** 20).toBeLessThan(220);
});
