/** Ray-traced scenes on the real graphics chip, against what light must do and the usual renderer. */
import { expect, type Page, test } from "@playwright/test";
import type { RuneDocument, Vec3 } from "@rune/document";
import type { Harness } from "../harness/main.ts";
import { faults, v } from "./scene.ts";
import {
  camera,
  dark,
  light,
  material,
  plane,
  scene,
  sceneLayer,
  single,
  solid,
  studio,
  white,
} from "./scene3d-docs.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

const id = "k_main0000";
let page: Page;
const errors: string[] = [];

/** GitHub's machines have no graphics chip: there the processor follows every path. */
const slow = Boolean(process.env.CI);
test.describe.configure({ mode: "default", timeout: slow ? 480_000 : 240_000 });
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
  expect(faults(errors, /shader program|Shader Error|WebGL:|GL_|TypeError/i)).toEqual([]);
  errors.length = 0;
});

interface Shot {
  width: number;
  height: number;
  data: number[];
}
const at = (s: Shot, x: number, y: number) =>
  s.data.slice((y * s.width + x) * 4, (y * s.width + x) * 4 + 4) as [
    number,
    number,
    number,
    number,
  ];
const toLight = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toColour = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
/**
 * Mean colour of a square around a point: a few paths leave grain. The light is averaged, because
 * the mean of grainy colours is darker than what they stand for.
 */
const around = (s: Shot, x: number, y: number, r = 4) => {
  const sum = [0, 0, 0, 0];
  for (let j = -r; j <= r; j++) {
    for (let i = -r; i <= r; i++) {
      const p = at(s, x + i, y + j);
      for (let k = 0; k < 4; k++) {
        const n = p[k] as number;
        sum[k] = (sum[k] as number) + (k < 3 ? toLight(n) : n);
      }
    }
  }
  return sum.map((n, k) => {
    const mean = n / (2 * r + 1) ** 2;
    return k < 3 ? toColour(mean) : mean;
  }) as [number, number, number, number];
};
const psnr = (a: Shot, b: Shot) => {
  const sum = a.data.reduce((s, n, i) => s + (Math.min(1, n) - Math.min(1, b.data[i]!)) ** 2, 0);
  return -10 * Math.log10(sum / a.data.length);
};

const traced = (
  doc: RuneDocument,
  samples: number,
  set: {
    clean?: boolean;
    time?: number;
    transparent?: boolean;
    before?: RuneDocument;
    scale?: number;
  } = {},
) =>
  page.evaluate((a) => window.harness.traced(a.doc, a.id, a.time, a.options, a.before), {
    doc,
    id,
    time: set.time ?? 0,
    options: {
      scale: set.scale ?? 1,
      transparent: set.transparent ?? false,
      traced: { samples, clean: set.clean ?? false },
    },
    before: set.before && { doc: set.before, time: 0 },
  });
const usual = (doc: RuneDocument, transparent = false): Promise<Shot> =>
  page.evaluate(
    (a) =>
      window.harness.pixels(a.doc, a.id, 0, {
        scale: 1,
        sceneSamples: 128,
        transparent: a.transparent,
      }),
    { doc, id, transparent },
  );

/** Metal, glass, a floor, soft light and lens blur: something of everything. */
function rich() {
  const gold = material("gold");
  const glass = material("glass");
  const red = material("matte", { color: v("#c8402c") });
  const eye = camera([0, 120, 700], {
    rotation: v([-9, 0, 0]),
    blur: { fStop: v(2), focus: { kind: "distance", distance: v(700) } },
  });
  return single(
    {
      objects: [
        eye,
        solid("sphere", gold, [-90, 0, 0], [90, 90, 90]),
        solid("sphere", glass, [10, 0, 80], [80, 80, 80]),
        solid("box", red, [80, -5, -20], [80, 80, 80]),
        light({ position: v([200, 300, 300]), rotation: v([-40, 30, 0]), intensity: v(4) }),
      ],
      materials: [gold, glass, red],
      cameraId: eye.id,
      set: {
        ...studio("soft"),
        ground: { y: v(-45), shadow: v(0.8), softness: v(0.5), reflection: v(0.3) },
      },
    },
    "#404048",
  );
}

test("white things under an even white sky vanish: no light is lost or made", async () => {
  // Metal of three roughnesses that reflects everything, and clear glass.
  const metals = [0.05, 0.4, 0.9].map((r) =>
    material("matte", { color: v("#ffffff"), metalness: v(1), roughness: v(r) }),
  );
  const paper = material("matte", { color: v("#ffffff"), roughness: v(1) });
  const back = material("matte", { color: v("#000000") });
  const doc = single({
    objects: [
      ...metals.map((m, i) => solid("sphere", m, [-105 + i * 70, 0, 0], [60, 60, 60])),
      solid("sphere", paper, [105, 0, 0], [60, 60, 60]),
    ],
    materials: [...metals, paper, back],
    set: { ...white },
  });
  const shot = await traced(doc, 128);
  // What an unlit white of brightness 1 is shown as after the renderer's own tone curve.
  const reference = around(shot, 55, 100, 3)[0];
  for (const x of [55, 125, 195, 265]) {
    const [r, g, b, a] = around(shot, x, 100, 6);
    expect(a).toBeCloseTo(1, 2);
    expect(r).toBeCloseTo(reference, 1);
    expect(Math.abs(r - g) + Math.abs(g - b)).toBeLessThan(0.02);
    expect(r).toBeGreaterThan(0.9);
  }
});

test("agrees with the usual picture where that is exact", async () => {
  // One matte thing without neighbours, under every studio set and under a lamp.
  const clay = material("matte", { color: v("#b06a4a") });
  const cases: [string, RuneDocument][] = (["soft", "contrast", "rim", "daylight"] as const).map(
    (preset) => [
      preset,
      single({
        objects: [solid("sphere", clay, [0, 0, 0], [150, 150, 150])],
        materials: [clay],
        set: studio(preset),
      }),
    ],
  );
  for (const kind of ["area", "point", "spot", "sun"] as const) {
    cases.push([
      kind,
      single({
        objects: [
          solid("sphere", clay, [0, 0, 0], [150, 150, 150]),
          light({
            light: kind,
            position: v([0, 60, 400]),
            rotation: v([-8, 0, 0]),
            intensity: v(3),
          }),
        ],
        materials: [clay],
        set: { ...dark },
      }),
    ]);
  }
  for (const [name, doc] of cases) {
    const [a, b] = [await traced(doc, 96), await usual(doc)];
    for (const [x, y] of [
      [160, 100],
      [130, 80],
      [190, 125],
    ] as const) {
      const [p, q] = [around(a, x, y), around(b, x, y)];
      for (let c = 0; c < 3; c++) {
        expect(Math.abs(p[c]! - q[c]!), `${name} at ${x},${y}: ${p} against ${q}`).toBeLessThan(
          0.05,
        );
      }
    }
    expect(around(a, 160, 100)[0], name).toBeGreaterThan(0.02);
  }
});

test("light bounces from one thing to the next", async () => {
  // A white wall beside a red one: only a traced picture shows red on it.
  const red = material("matte", { color: v("#ff1a10"), roughness: v(1) });
  const paper = material("matte", { color: v("#f0f0f0"), roughness: v(1) });
  const doc = single({
    objects: [
      plane(paper, [0, 0, 0], [320, 200]),
      solid("box", red, [60, 0, 60], [20, 200, 120], { radius: v(0) }),
    ],
    materials: [red, paper],
    set: { ...white },
  });
  const near = around(await traced(doc, 128), 188, 100, 3);
  const flat = around(await usual(doc), 188, 100, 3);
  expect(near[0] - near[1]).toBeGreaterThan(0.08);
  expect(near[0] - near[1]).toBeGreaterThan((flat[0] - flat[1]) * 2);
});

test("a glass ball turns what is behind it upside down", async () => {
  const glass = material("glass", { ior: 1.5, roughness: v(0) });
  const glow = (color: string) =>
    material("matte", { color: v("#000000"), emissive: { color: v(color), intensity: v(1) } });
  const [up, down] = [glow("#ff0000"), glow("#0000ff")];
  const doc = single({
    objects: [
      plane(up, [0, 200, -300], [1200, 400]),
      plane(down, [0, -200, -300], [1200, 400]),
      solid("sphere", glass, [0, 0, 0], [140, 140, 140]),
    ],
    materials: [glass, up, down],
    set: { ...dark },
  });
  const shot = await traced(doc, 64);
  const [top, bottom] = [around(shot, 160, 70), around(shot, 160, 130)];
  expect(around(shot, 30, 40)[0]).toBeGreaterThan(0.5);
  expect(top[2]).toBeGreaterThan(top[0] * 3);
  expect(bottom[0]).toBeGreaterThan(bottom[2] * 3);
});

test("see-through backgrounds stay so, and a floor shows only its shadow", async () => {
  const doc = rich();
  const [a, b] = [await traced(doc, 64, { transparent: true }), await usual(doc, true)];
  expect(at(a, 10, 8)[3]).toBeLessThan(0.02);
  // In the shadow and far from it, as much cover as in the usual picture.
  for (const [x, y] of [
    [60, 172],
    [160, 185],
    [310, 190],
  ] as const) {
    expect(Math.abs(around(a, x, y)[3] - around(b, x, y)[3]), `${x},${y}`).toBeLessThan(0.12);
  }
});

test("the same picture every time, whatever was being traced before", async () => {
  const doc = rich();
  const first = await traced(doc, 8, { clean: true });
  const other = single({
    objects: [solid("torus", material("gold"), [0, 0, 0] as Vec3, [90, 90, 90])],
    set: studio("rim"),
  });
  const again = await traced(doc, 8, { clean: true, before: other });
  expect(psnr(first, again)).toBeGreaterThan(90);
});

test("taking the grain out brings a picture closer to the finished one", async () => {
  const doc = rich();
  // The processor would need an hour for the full picture, and it proves nothing more.
  const scale = slow ? 0.5 : 1;
  const most = slow ? 256 : 2048;
  const truth = await traced(doc, most, { scale });
  const rows: string[] = [];
  for (const samples of slow ? [16] : [16, 64]) {
    const raw = await traced(doc, samples, { scale });
    const clean = await traced(doc, samples, { clean: true, scale });
    const [a, b] = [psnr(raw, truth), psnr(clean, truth)];
    rows.push(`${samples} rays: ${a.toFixed(1)} dB, without grain ${b.toFixed(1)} dB`);
    expect(b, rows.join("; ")).toBeGreaterThan(a + (samples === 16 ? 3 : 1));
  }
  console.log(rows.join("\n"), `\n${most} rays: ${Math.round(truth.took)} ms on ${truth.device}`);
});

test("what moves is blurred", async () => {
  const red = material("matte", {
    color: v("#000000"),
    emissive: { color: v("#ff0000"), intensity: v(1) },
  });
  const ball = solid("sphere", red, [0, 0, 0], [40, 40, 40], {
    position: {
      v: [-100, 0, 0],
      keys: [
        { t: 0, v: [-100, 0, 0] },
        { t: 0.1, v: [100, 0, 0] },
      ],
    },
  });
  const made = scene({ objects: [ball], materials: [red], set: { ...dark } });
  const doc = single({ objects: [] });
  const comp = doc.compositions![id]!;
  const moving = sceneLayer(made, { width: 320, height: 200 }, { motionBlur: true });
  comp.layers = { [moving.id]: moving };
  comp.layerOrder = [moving.id];
  comp.motionBlur.enabled = true;
  doc.scenes = { [made.id]: made };
  const shot = await traced(doc, 64, { time: 0.05 });
  const edge = at(shot, 160 + 28, 100)[0];
  expect(edge).toBeGreaterThan(0.05);
  expect(edge).toBeLessThan(at(shot, 160, 100)[0]);
});

test("an export tells how far it is, shows it, and stops when told", async () => {
  const doc = rich();
  const run = (samples: number, stopAt?: number) =>
    page.evaluate((a) => window.harness.tracedPicture(a.doc, a.id, a.samples, a.stopAt), {
      doc,
      id,
      samples,
      stopAt,
    });
  const whole = await run(64);
  expect(whole.picture).toBeTruthy();
  expect(whole.shares.at(-1)).toBe(1);
  expect(whole.shares.every((n, i) => i === 0 || n >= whole.shares[i - 1]!)).toBe(true);
  const stopped = await run(1024, 0.02);
  expect(stopped.error).toBe("AbortError");
  expect(stopped.shares.at(-1)).toBeLessThan(0.5);
});
