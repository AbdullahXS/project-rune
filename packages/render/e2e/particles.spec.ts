/** Particles: every look, emitting from another layer, inside the compositor, and stills to see. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Layer } from "@rune/document";
import {
  box,
  composition,
  document,
  type Extra,
  effect,
  keys,
  layer,
  mask,
  shape,
  text,
  v,
} from "./scene.ts";

let page: Page;
test.beforeAll(async ({ browser }) => {
  mkdirSync("test-results/particles", { recursive: true });
  page = await browser.newPage();
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());

const scene = (layers: Layer[], width = 320, height = 200, extra: object = {}) =>
  document(composition(layers, { width, height, duration: 10, ...extra }));

/** One white disc of 40 pixels in the middle, born at once and staying. */
function particles(props: object = {}, emitter: object = {}, extra: Extra = {}): Layer {
  return layer(
    "particles",
    {
      seed: 7,
      emitter: { shape: { kind: "point" }, position: v([160, 100]), ...emitter },
      rate: v(0),
      bursts: [{ t: 0, count: 1 }],
      life: [20, 20],
      speed: [0, 0],
      direction: v(0),
      spread: v(0),
      look: { kind: "circle", softness: 0 },
      size: [40, 40],
      colorOverLife: [{ t: 0, v: "#ffffff" }],
      overlap: "normal",
      max: 100000,
      ...props,
    },
    extra,
  );
}

interface Picture {
  width: number;
  height: number;
  data: number[];
}
const pixels = (doc: unknown, time = 1, scale = 1): Promise<Picture> =>
  page.evaluate(
    (a) =>
      window.harness.pixels(a.doc as never, "k_main0000", a.time, {
        scale: a.scale,
        // The background left out, so opacity tells where something was drawn.
        transparent: true,
      }),
    { doc, time, scale },
  );
const channel = (p: Picture, x: number, y: number, c = 0) =>
  p.data[(y * p.width + x) * 4 + c] as number;

/** The box of what is brighter than a tenth in one channel, its number of pixels and its light. */
function lit(p: Picture, c = 0) {
  let [x0, y0, x1, y1, sum, count] = [p.width, p.height, 0, 0, 0, 0];
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const value = channel(p, x, y, c);
      sum += value;
      if (value < 0.1) continue;
      count++;
      [x0, y0] = [Math.min(x0, x), Math.min(y0, y)];
      [x1, y1] = [Math.max(x1, x), Math.max(y1, y)];
    }
  }
  return { x0, y0, x1, y1, width: x1 - x0 + 1, height: y1 - y0 + 1, sum, count };
}
const drawn = async (props: object, time = 1) => lit(await pixels(scene([particles(props)]), time));

test("circles and squares are as large as asked, with smooth or soft edges", async () => {
  const disc = await drawn({});
  expect([disc.x0, disc.y0, disc.x1, disc.y1]).toEqual([140, 80, 179, 119]);
  expect(Math.abs(disc.sum / (Math.PI * 400) - 1)).toBeLessThan(0.02);
  const soft = await drawn({ look: { kind: "circle", softness: 1 } });
  expect(soft.sum).toBeLessThan(disc.sum * 0.6);
  expect(soft.sum).toBeGreaterThan(disc.sum * 0.2);

  const square = await drawn({ look: { kind: "square" } });
  expect([square.width, square.height]).toEqual([40, 40]);
  expect(Math.abs(square.sum / 1600 - 1)).toBeLessThan(0.02);
  const turned = await drawn({ look: { kind: "square" }, rotation: [45, 45] });
  expect(turned.width).toBeGreaterThan(52);
  expect(Math.abs(turned.sum / square.sum - 1)).toBeLessThan(0.02);
});

test("a particle below a pixel fades and gives the same light wherever it lies", async () => {
  const at = async (x: number, size: number) =>
    (
      await drawn(
        { size: [size, size], emitter: { shape: { kind: "point" }, position: v([x, 100]) } },
        1,
      )
    ).sum;
  const whole = await pixels(
    scene([particles({ size: [0.5, 0.5] }, { position: v([100.5, 100.5]) })]),
  );
  expect(channel(whole, 100, 100)).toBeGreaterThan(0.05);
  expect(channel(whole, 100, 100)).toBeLessThan(0.5);
  const sums = [await at(100, 1.5), await at(100.25, 1.5), await at(100.5, 1.5)];
  expect(Math.max(...sums) / Math.min(...sums)).toBeLessThan(1.25);
  expect((await at(100.5, 0.5)) / (await at(100.5, 1.5))).toBeLessThan(0.2);
});

test("a streak reaches back from its head and thins out", async () => {
  const p = await pixels(
    scene([
      particles(
        { look: { kind: "streak", length: 0.3 }, speed: [200, 200], size: [10, 10] },
        { position: v([40, 100]) },
      ),
    ]),
  );
  const box = lit(p);
  // At one second the head is at 240 and the tail 60 behind it.
  expect(box.x1).toBeGreaterThanOrEqual(244);
  expect(box.x1).toBeLessThanOrEqual(245);
  expect(box.x0).toBeGreaterThanOrEqual(177);
  expect(box.x0).toBeLessThan(200);
  expect(box.height).toBeLessThanOrEqual(10);
  expect(channel(p, 238, 100)).toBeGreaterThan(0.9);
  expect(channel(p, 200, 100)).toBeLessThan(channel(p, 230, 100));
});

test("pictures keep their shape, take the tint, stay sharp and share one layer", async () => {
  const asset = (...assetIds: string[]) => ({ kind: "asset", assetIds });
  const photo = lit(
    await pixels(scene([particles({ look: asset("a_photo000"), size: [80, 80] })])),
    3,
  );
  expect([photo.width, photo.height]).toEqual([80, 60]);

  const red = await pixels(
    scene([
      particles({
        look: asset("a_photo000"),
        size: [80, 80],
        colorOverLife: [{ t: 0, v: "#ff0000" }],
      }),
    ]),
  );
  expect(lit(red, 1).sum).toBe(0);
  expect(lit(red, 0).sum).toBeGreaterThan(500);

  // The accent ring at 190 pixels: its edge must go from clear to full within two pixels.
  const ring = await pixels(scene([particles({ look: asset("a_draw0000"), size: [190, 190] })]));
  const row = Array.from({ length: 80 }, (_, x) => channel(ring, 60 + x, 100, 3));
  const soft = row.filter((a) => a > 0.05 && a < 0.95).length;
  expect(Math.max(...row)).toBeGreaterThan(0.99);
  expect(soft).toBeLessThanOrEqual(5);
  // Its stroke is 12 of 100 units wide around a radius of 40.
  const area = Math.PI * (46 ** 2 - 34 ** 2) * 1.9 ** 2;
  expect(Math.abs(lit(ring, 3).sum / area - 1)).toBeLessThan(0.02);

  const both = await pixels(
    scene([
      particles(
        {
          look: asset("a_photo000", "a_draw0000", "a_missing0"),
          size: [30, 30],
          bursts: [{ t: 0, count: 60 }],
        },
        { shape: { kind: "box", size: v([280, 160]) } },
      ),
    ]),
  );
  const ofPhoto = await pixels(
    scene([
      particles(
        { look: asset("a_photo000"), size: [30, 30], bursts: [{ t: 0, count: 60 }] },
        { shape: { kind: "box", size: v([280, 160]) } },
      ),
    ]),
  );
  expect(lit(both, 3).count).toBeGreaterThan(1000);
  expect(lit(both, 3).count).toBeLessThan(lit(ofPhoto, 3).count);
});

test("added light adds up and stays a valid colour", async () => {
  const pair = (overlap: string) =>
    scene(
      [
        particles({
          bursts: [{ t: 0, count: 2 }],
          colorOverLife: [{ t: 0, v: "#804020" }],
          overlap,
        }),
      ],
      320,
      200,
    );
  const over = await pixels(pair("normal"));
  const add = await pixels(pair("add"));
  expect(channel(over, 160, 100)).toBeCloseTo(0.5, 2);
  expect(channel(add, 160, 100)).toBeCloseTo(1, 2);
  expect(channel(add, 160, 100, 1)).toBeCloseTo(0.5, 2);
  expect(channel(add, 160, 100, 3)).toBeLessThanOrEqual(1);
});

test("drops flow into each other as far as merge says", async () => {
  const drops = (merge: number) =>
    scene([
      particles(
        {
          look: { kind: "liquid", merge },
          bursts: [
            { t: 0, count: 1 },
            { t: 0.5, count: 1 },
          ],
        },
        { position: keys([0, [135, 100]], [0.5, [185, 100]]) },
      ),
    ]);
  const apart = await pixels(drops(0));
  expect(channel(apart, 160, 100, 3)).toBeLessThan(0.01);
  expect(channel(apart, 135, 100, 3)).toBeGreaterThan(0.99);
  // A drop on its own is as large as it says.
  expect(Math.abs(lit(apart, 3).sum / (2 * Math.PI * 400) - 1)).toBeLessThan(0.05);
  const joined = await pixels(drops(1));
  expect(channel(joined, 160, 100, 3)).toBeGreaterThan(0.99);
  expect(channel(joined, 160, 100, 0)).toBeCloseTo(1, 1);
});

const words = (extra: object = {}, props: object = {}) =>
  text("HI", 130, { position: [160, 145], end: 0.1, ...extra }, props);

/** Dust standing still on the places it left from. */
const fromLayer = (source: Layer, shape: object = {}, props: object = {}) =>
  particles(
    { bursts: [{ t: 0, count: 6000 }], size: [2, 2], ...props },
    {
      shape: { kind: "layer", layerId: source.id, from: "area", ...shape },
      position: v([0, 0]),
    },
  );

test("particles leave from the letters, from all of them or from their outline", async () => {
  const source = words();
  const letters = await pixels(scene([words({ end: 10 })]));
  /** Lit pixels of the dust: outside the letters, and deep inside them. */
  const sorted = async (from: string) => {
    const dust = await pixels(scene([source, fromLayer(source, { from })]));
    const near = (x: number, y: number, reach: number, test: (a: number) => boolean) => {
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          if (!test(channel(letters, x + dx, y + dy, 3))) return false;
        }
      }
      return true;
    };
    let [all, outside, deep] = [0, 0, 0];
    for (let y = 6; y < dust.height - 6; y++) {
      for (let x = 6; x < dust.width - 6; x++) {
        if (channel(dust, x, y, 3) < 0.3) continue;
        all++;
        if (near(x, y, 2, (a) => a < 0.01)) outside++;
        if (near(x, y, 4, (a) => a > 0.99)) deep++;
      }
    }
    return { all, outside, deep };
  };
  const area = await sorted("area");
  const edge = await sorted("edge");
  expect(area.all).toBeGreaterThan(1000);
  expect(edge.all).toBeGreaterThan(300);
  expect(area.outside).toBe(0);
  expect(edge.outside).toBe(0);
  expect(area.deep / area.all).toBeGreaterThan(0.15);
  expect(edge.deep).toBe(0);
});

test("colour, sweep and a source half outside the frame", async () => {
  const red = words({}, { fill: v("#ff0000") });
  const coloured = await pixels(scene([red, fromLayer(red, { color: true })]));
  expect(lit(coloured, 0).count).toBeGreaterThan(1000);
  expect(lit(coloured, 1).sum).toBe(0);

  const source = words();
  const all = lit(await pixels(scene([source, fromLayer(source)])));
  const swept = lit(
    await pixels(
      scene([source, fromLayer(source, { sweep: { direction: 0, progress: v(0.5), width: 0.2 } })]),
    ),
  );
  expect(swept.width).toBeLessThan(all.width * 0.35);
  expect(Math.abs(swept.x0 + swept.x1 - all.x0 - all.x1)).toBeLessThan(all.width * 0.2);

  // The left half of the block is outside the frame; its particles drift into view.
  const block = shape([200, 40], "#ffffff", { position: [0, 100], end: 0.1 });
  const drift = fromLayer(block, {}, { speed: [100, 100] });
  const moved = lit(await pixels(scene([block, drift]), 1));
  expect(moved.x0).toBeLessThan(8);
  expect(moved.x1).toBeGreaterThan(190);
  expect(moved.width).toBeGreaterThan(190);
});

/** Everything at once: turbulence, depth, a layer emitter, pictures, drops and motion blur. */
function busy() {
  const source = words();
  const flying = {
    bursts: [],
    rate: v(60),
    life: [2, 5],
    speed: [20, 120],
    spread: v(360),
    turbulence: { amount: v(20), scale: 60, speed: 0.4 },
    depth: 0.6,
    size: [3, 14],
    spin: [-90, 90],
  };
  return scene(
    [
      source,
      particles(flying, {}, { motionBlur: true }),
      particles({ ...flying, look: { kind: "asset", assetIds: ["a_photo000", "a_draw0000"] } }),
      particles({ ...flying, look: { kind: "liquid", merge: 0.6 } }),
      particles(
        { ...flying, look: { kind: "streak", length: 0.1 }, overlap: "add" },
        { shape: { kind: "layer", layerId: source.id, from: "edge" }, position: v([0, 0]) },
        { motionBlur: true },
      ),
    ],
    320,
    200,
    { motionBlur: { enabled: true, shutter: 180, samples: 16 } },
  );
}

test("a frame drawn directly is the frame reached after others, byte for byte", async () => {
  const same = await page.evaluate(
    (doc) => window.harness.sceneRepeats(doc as never, [], "k_main0000", 8, { scale: 1 }),
    busy(),
  );
  expect(same).toBe(true);
});

test("scale 1 and 2 show the same picture", async () => {
  const source = words();
  for (const [i, doc] of [
    scene([source, fromLayer(source, {}, { size: [5, 5] })]),
    scene([
      particles(
        { bursts: [{ t: 0, count: 40 }], size: [10, 24] },
        { shape: { kind: "box", size: v([280, 160]) } },
      ),
    ]),
    scene([particles({ look: { kind: "asset", assetIds: ["a_draw0000"] }, size: [150, 150] })]),
  ].entries()) {
    const difference = await page.evaluate(
      (d) => window.harness.scaleDifference(d as never, "k_main0000", 1),
      doc,
    );
    expect(difference.mean, `picture ${i}`).toBeLessThan(0.01);
    expect(difference.big, `picture ${i}`).toBeLessThan(0.02);
  }
});

test("nested, under an effect, with masks and as a matte", async () => {
  const inner = composition([particles()], {
    id: "k_inner000",
    width: 320,
    height: 200,
    duration: 10,
  });
  const nest = layer("comp", { compId: inner.id, offset: 0, speed: 1 }, { position: [160, 100] });
  const nested = lit(await pixels(document(composition([nest], { duration: 10 }), inner)));
  expect([nested.x0, nested.y0, nested.x1, nested.y1]).toEqual([140, 80, 179, 119]);

  const soft = await drawnWith({ effects: [effect("blur", { radius: 20 })] });
  expect(soft.width).toBeGreaterThan(48);
  const masked = await drawnWith({ masks: [mask(box(0, 0, 160, 200))] });
  expect([masked.x0, masked.x1]).toEqual([140, 159]);

  const matte = particles();
  const filled = shape([320, 200], "#ff0000", {
    position: [160, 100],
    matte: { layerId: matte.id, mode: "alpha" },
  });
  const through = lit(await pixels(scene([matte, filled])));
  expect([through.x0, through.y0, through.x1, through.y1]).toEqual([140, 80, 179, 119]);

  // As the source of another layer's particles, under an effect of its own.
  const source = shape([60, 60], "#ffffff", {
    position: [100, 100],
    end: 0.1,
    effects: [effect("blur", { radius: 8 })],
  });
  const dust = lit(await pixels(scene([source, fromLayer(source)])));
  expect(dust.x0).toBeGreaterThan(58);
  expect(dust.x1).toBeLessThan(142);
  expect(dust.width).toBeGreaterThan(58);
});

const drawnWith = async (extra: Extra) => lit(await pixels(scene([particles({}, {}, extra)])));

test("motion blur follows the fastest particles", async () => {
  const fast = (speed: number, blur: boolean) =>
    scene(
      [particles({ speed: [speed, speed] }, { position: v([40, 100]) }, { motionBlur: blur })],
      320,
      200,
      { motionBlur: { enabled: true, shutter: 360, samples: 64 } },
    );
  const sharp = lit(await pixels(fast(200, false)));
  const blurred = await pixels(fast(200, true));
  // 200 pixels a second for a thirtieth: the disc is drawn out by about 7.
  expect(lit(blurred).width).toBeGreaterThan(sharp.width + 3);
  expect(lit(blurred).width).toBeLessThan(sharp.width + 9);
  // Without gaps: along the middle it rises and falls only once.
  const row = Array.from({ length: 320 }, (_, x) => channel(blurred, x, 100));
  const peak = row.indexOf(Math.max(...row));
  for (let x = 1; x <= peak; x++)
    expect(row[x]).toBeGreaterThanOrEqual((row[x - 1] as number) - 0.01);
});

test("tens of thousands are drawn at once, and nothing piles up", async () => {
  const many = scene(
    [
      particles(
        { bursts: [{ t: 0, count: 50000 }], size: [2, 4], speed: [0, 60], spread: v(360) },
        { shape: { kind: "box", size: v([300, 180]) } },
      ),
    ],
    320,
    200,
  );
  const held = await page.evaluate(
    (doc) => window.harness.sceneMemory([doc as never], "k_main0000", 12),
    many,
  );
  expect(held.at(-1)).toBe(held[4]);
  expect(
    await page.evaluate((d) => window.harness.loseContext(d as never, "k_main0000"), many),
  ).toBe(0);
});

test("stills", async () => {
  const source = text("DUST", 210, { position: [480, 345], end: 0.1 }, { fill: v("#f2e9da") });
  const back = (color: string) => ({ background: color });
  const stills: [string, unknown, number][] = [
    [
      "snow",
      scene(
        [
          particles(
            {
              bursts: [],
              rate: v(130),
              prewarm: 14,
              life: [12, 14],
              speed: [35, 70],
              direction: v(90),
              spread: v(20),
              turbulence: { amount: v(28), scale: 160, speed: 0.15 },
              depth: 0.9,
              size: [3, 8],
              look: { kind: "circle", softness: 0.65 },
              opacityOverLife: [
                { t: 0, v: 0 },
                { t: 0.05, v: 0.9 },
                { t: 0.9, v: 0.9 },
                { t: 1, v: 0 },
              ],
            },
            { shape: { kind: "box", size: v([1200, 10]) }, position: v([480, -20]) },
          ),
        ],
        960,
        540,
        back("#0c1830"),
      ),
      3,
    ],
    [
      "sparks",
      scene(
        [
          particles(
            {
              bursts: [{ t: 0.4, count: 220 }],
              rate: v(260),
              life: [0.4, 1.5],
              speed: [150, 720],
              direction: v(-90),
              spread: v(110),
              gravity: [0, 900],
              drag: 1.2,
              turbulence: { amount: v(8), scale: 90, speed: 1 },
              look: { kind: "streak", length: 0.1 },
              size: [1.5, 4],
              opacityOverLife: [
                { t: 0.6, v: 1 },
                { t: 1, v: 0 },
              ],
              colorOverLife: [
                { t: 0, v: "#fff3c4" },
                { t: 0.3, v: "#ffa126" },
                { t: 1, v: "#b3240a" },
              ],
              overlap: "add",
            },
            { position: v([480, 330]) },
            { motionBlur: true, effects: [effect("glow", { radius: 24, threshold: 0.3 })] },
          ),
        ],
        960,
        540,
        { ...back("#07060a"), motionBlur: { enabled: true, shutter: 180, samples: 32 } },
      ),
      1.3,
    ],
    [
      "confetti",
      scene(
        ["#ff4d6d", "#ffd166", "#06d6a0", "#4cc9f0", "#b388ff"].map((color, i) =>
          particles(
            {
              seed: i + 3,
              bursts: [{ t: 0, count: 70 }],
              life: [4, 5],
              speed: [250, 900],
              direction: v(-90),
              spread: v(100),
              gravity: [0, 420],
              drag: 1.4,
              turbulence: { amount: v(30), scale: 120, speed: 0.6 },
              depth: 0.5,
              size: [9, 15],
              rotation: [0, 360],
              spin: [-320, 320],
              look: { kind: "square" },
              colorOverLife: [{ t: 0, v: color }],
            },
            { position: v([480, 520]) },
          ),
        ),
        960,
        540,
        back("#171226"),
      ),
      1.1,
    ],
    [
      "dust-sweep",
      scene(
        [
          source,
          // The letters still standing: what the line has not passed yet.
          text(
            "DUST",
            210,
            {
              position: [480, 345],
              masks: [mask(box(30, -250, 520, 400), { feather: 30 })],
            },
            { fill: v("#f2e9da") },
          ),
          particles(
            {
              bursts: [],
              rate: v(9000),
              life: [0.7, 2.2],
              speed: [10, 90],
              direction: v(-20),
              spread: v(70),
              gravity: [25, -18],
              turbulence: { amount: v(38), scale: 70, speed: 0.5 },
              size: [1.2, 3.2],
              sizeOverLife: [
                { t: 0.5, v: 1 },
                { t: 1, v: 0.3 },
              ],
              opacityOverLife: [
                { t: 0.4, v: 1 },
                { t: 1, v: 0 },
              ],
              colorOverLife: [{ t: 0, v: "#ffffff" }],
            },
            {
              shape: {
                kind: "layer",
                layerId: source.id,
                from: "area",
                color: true,
                sweep: { direction: 0, progress: keys([0, 0], [2.6, 1]), width: 0.18 },
              },
              position: v([0, 0]),
            },
          ),
        ],
        960,
        540,
        back("#14100e"),
      ),
      1.5,
    ],
    [
      "gold-dust",
      scene(
        [
          particles(
            {
              bursts: [],
              rate: v(220),
              prewarm: 6,
              life: [3, 6],
              speed: [3, 22],
              spread: v(360),
              gravity: [0, -4],
              turbulence: { amount: v(45), scale: 140, speed: 0.2 },
              depth: 1,
              size: [1.5, 6],
              look: { kind: "circle", softness: 0.5 },
              opacityOverLife: [
                { t: 0, v: 0 },
                { t: 0.3, v: 1 },
                { t: 0.7, v: 0.8 },
                { t: 1, v: 0 },
              ],
              colorOverLife: [
                { t: 0, v: "#ffe6a3" },
                { t: 1, v: "#c9861d" },
              ],
              overlap: "add",
            },
            { shape: { kind: "ellipse", size: v([820, 300]) }, position: v([480, 280]) },
            { effects: [effect("glow", { radius: 18, threshold: 0.4 })] },
          ),
        ],
        960,
        540,
        back("#120d08"),
      ),
      2,
    ],
    [
      "drops",
      scene(
        [
          particles(
            {
              bursts: [{ t: 0, count: 8 }],
              rate: v(14),
              life: [2.5, 3.5],
              speed: [60, 260],
              spread: v(360),
              drag: 0.9,
              gravity: [0, 45],
              turbulence: { amount: v(30), scale: 120, speed: 0.3 },
              size: [22, 100],
              sizeOverLife: [
                { t: 0.6, v: 1 },
                { t: 1, v: 0 },
              ],
              look: { kind: "liquid", merge: 0.55 },
              colorOverLife: [
                { t: 0, v: "#ff7a59" },
                { t: 0.5, v: "#e23d80" },
                { t: 1, v: "#6c4bff" },
              ],
            },
            { position: v([480, 250]) },
          ),
        ],
        960,
        540,
        back("#0e0b14"),
      ),
      2,
    ],
  ];
  for (const [name, doc, time] of stills) {
    const png = await page.evaluate(
      (a) => window.harness.png(a.doc as never, "k_main0000", a.time, { scale: 1 }),
      { doc, time },
    );
    writeFileSync(`test-results/particles/${name}.png`, Buffer.from(png, "base64"));
  }
});
