/** 3D scenes drawn by the real graphics chip, checked in their pixels. */
import { expect, type Page, test } from "@playwright/test";
import { createTextAnimator, type RuneDocument, type Vec3 } from "@rune/document";
import { blurSize, projectPoint, sceneAt } from "@rune/motion";
import type { Harness } from "../harness/main.ts";
import type { LayerGuides } from "../src/types.ts";
import {
  box,
  composition,
  document,
  effect,
  faults,
  keys,
  layer,
  mask,
  shape,
  text,
  v,
} from "./scene.ts";
import {
  camera,
  dark,
  light,
  logo,
  material,
  plane,
  scene,
  sceneLayer,
  single,
  solid,
  standing,
  studio,
  title,
  white,
  withScenes,
} from "./scene3d-docs.ts";

declare global {
  interface Window {
    harness: Harness;
  }
}

const id = "k_main0000";
const W = 320;
const H = 200;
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
  expect(faults(errors, /shader program|Shader Error|WebGL:|GL_|TypeError/i)).toEqual([]);
  errors.length = 0;
});

interface Options {
  scale?: number;
  sceneSamples?: number;
  transparent?: boolean;
  guides?: LayerGuides;
}

async function pixels(doc: RuneDocument, options: Options = {}, time = 0) {
  const f = await page.evaluate((a) => window.harness.pixels(a.doc, a.id, a.time, a.options), {
    doc,
    id,
    time,
    options: { scale: 1, sceneSamples: 16, ...options },
  });
  return {
    ...f,
    at: (x: number, y: number) => f.data.slice((y * f.width + x) * 4, (y * f.width + x) * 4 + 4),
    mean: () =>
      f.data.reduce((sum, n, i) => (i % 4 === 3 ? sum : sum + n), 0) / (f.width * f.height * 3),
  };
}

/** A surface that only shows its own light. */
const glow = (color = "#ffffff") =>
  material("matte", { color: v("#000000"), emissive: { color: v(color), intensity: v(1) } });

/** A scene seen by the natural camera: at z = 0 one unit is one pixel. */
const flat = (
  objects: Parameters<typeof single>[0]["objects"],
  materials: ReturnType<typeof material>[],
  set = {},
) => single({ objects, materials, set: { ...dark, ...set } });

/** Something of everything: soft light, a floor, glass and lens blur. */
function rich(at = 0) {
  const gold = material("gold");
  const glass = material("glass");
  const eye = camera([0, 120, 700], {
    rotation: v([-9, 0, 0]),
    blur: { fStop: v(2), focus: { kind: "distance", distance: v(700) } },
  });
  return single(
    {
      objects: [
        eye,
        solid("sphere", gold, [-60 + at, 0, 0], [90, 90, 90]),
        solid("box", glass, [50, 0, 60], [70, 70, 70]),
        light({ position: v([200, 300, 300]), rotation: v([-40, 30, 0]), intensity: v(4) }),
      ],
      materials: [gold, glass],
      cameraId: eye.id,
      set: {
        ...studio("soft"),
        ground: { y: v(-45), shadow: v(0.8), softness: v(0.5), reflection: v(0.3) },
      },
    },
    "#404048",
  );
}

test("the same frame is the same picture, whatever was drawn before", async () => {
  const same = await page.evaluate(
    (a) => window.harness.sceneRepeats(a.doc, a.others, a.id, 0.5, { scale: 1, sceneSamples: 24 }),
    { doc: rich(), others: [rich(40), rich(-70)], id },
  );
  expect(same).toBe(true);
});

test("guides are drawn over a scene when asked for, and leave nothing behind", async () => {
  const red = glow("#ff0000");
  const cube = solid("box", red, [0, 0, 0], [80, 80, 80]);
  const doc = flat([cube], [red]);
  const layerId = doc.compositions?.[id]?.layerOrder[0] ?? "";
  const plain = await pixels(doc);
  const guides: LayerGuides = {
    layerId,
    grid: {
      axis: 1,
      at: -60,
      color: [1, 1, 1],
      axes: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
    },
    outline: { objects: [cube.id], color: [0, 1, 0], width: 3 },
  };
  const guided = await pixels(doc, { guides });
  // Around the shape, not on it.
  const green = (x: number, y: number) => (guided.at(x, y)[1] as number) > 0.4;
  expect(green(W / 2, H / 2)).toBe(false);
  expect(Array.from({ length: 30 }, (_, i) => green(W / 2 + 30 + i, H / 2)).some(Boolean)).toBe(
    true,
  );
  // The floor is below the middle, and nothing of it is above.
  const light = (y: number) =>
    Array.from({ length: W }, (_, x) => Math.max(...guided.at(x, y).slice(0, 3))).filter(
      (n, x) => n > 0.01 && Math.abs(x - W / 2) > 60,
    ).length;
  expect(light(H - 12)).toBeGreaterThan(3);
  expect(light(8)).toBe(0);
  expect((await pixels(doc)).data).toEqual(plain.data);
  // Guides of another layer are nothing to this one.
  expect((await pixels(doc, { guides: { ...guides, layerId: "l_other" } })).data).toEqual(
    plain.data,
  );
});

test("things land where projectPoint says, within a pixel", async () => {
  const eye = camera([260, 180, 620], { lens: v(40), rotation: v([-14, 22, 0]) });
  for (const point of [
    [0, 0, 0],
    [90, -40, -120],
    [-70, 60, 80],
  ] as Vec3[]) {
    const lit = glow();
    const stage = {
      objects: [eye, solid("sphere", lit, point, [12, 12, 12])],
      materials: [lit],
      cameraId: eye.id,
      set: dark,
    };
    const doc = single(stage);
    const made = scene(stage);
    const want = projectPoint(
      sceneAt(doc, made, 0, { width: W, height: H, cameraId: eye.id }),
      point,
    );
    const f = await pixels(doc);
    let sum = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < f.width * f.height; i++) {
      const weight = f.data[i * 4] as number;
      sum += weight;
      x += weight * ((i % f.width) + 0.5);
      y += weight * (Math.floor(i / f.width) + 0.5);
    }
    expect(sum).toBeGreaterThan(4);
    expect(Math.hypot(x / sum - want!.x, y / sum - want!.y)).toBeLessThan(1);
  }
});

test("the plane in focus stays sharp and another depth blurs by blurSize", async () => {
  const lit = glow();
  const lens = 100;
  const distance = (W * 50) / 36;
  const eye = camera([0, 0, distance], {
    lens: v(lens),
    blur: { fStop: v(2), focus: { kind: "distance", distance: v(distance) } },
  });
  const behind = -300;
  const doc = single({
    objects: [
      eye,
      // Two right-hand edges at x = 0 on screen: one in focus, one far behind.
      plane(lit, [-60, 30, 0], [120, 50]),
      plane(lit, [-200, -80, behind], [400, 130]),
    ],
    materials: [lit],
    cameraId: eye.id,
    set: dark,
  });
  const f = await pixels(doc, { sceneSamples: 256 });
  const width = (row: number) => {
    const line = Array.from({ length: f.width }, (_, x) =>
      f.at(x, row)[3] === 0 ? 0 : (f.at(x, row)[0] as number),
    );
    const from = line.findIndex((n, x) => x > 40 && n < 0.9);
    const to = line.findIndex((n, x) => x >= from && n < 0.1);
    return to - from;
  };
  const sharpRow = 100 - Math.round((30 * lens * W) / 36 / distance);
  const softRow = 100 + Math.round((80 * lens * W) / 36 / (distance - behind));
  expect(width(sharpRow)).toBeLessThanOrEqual(2);
  const diameter = blurSize({ lens, blur: { fStop: 2, distance } }, distance - behind) * W;
  expect(diameter).toBeGreaterThan(20);
  // From 10 to 90 % a disc's edge takes about 0.69 of its width.
  expect(width(softRow)).toBeGreaterThan(diameter * 0.55);
  expect(width(softRow)).toBeLessThan(diameter * 0.85);
});

test("a larger light casts a softer shadow", async () => {
  const floor = material("matte", { color: v("#ffffff") });
  const block = material("matte");
  const penumbra = async (size: number) => {
    const eye = camera([0, 0, 800]);
    const row = async (blocked: boolean) => {
      const doc = single({
        objects: [
          eye,
          plane(floor, [0, 0, -100], [600, 400]),
          // Hangs in front of the wall, its right edge in the middle.
          ...(blocked ? [plane(block, [-100, 0, 0], [200, 120])] : []),
          light({
            position: v([-300, 0, 500]),
            size: v([size, size]),
            intensity: v(120 / Math.max(size / 100, 1) ** 2),
          }),
        ],
        materials: [floor, block],
        cameraId: eye.id,
        set: dark,
      });
      const f = await pixels(doc, { sceneSamples: 96 });
      // Right of the block's own picture, across the shadow's edge.
      return Array.from({ length: 80 }, (_, i) => f.at(162 + i, 100)[0] as number);
    };
    const [shadowed, open] = [await row(true), await row(false)];
    // In light, not in display values.
    const share = shadowed.map((n, i) => (n / (open[i] as number)) ** 2.2);
    return share.filter((n) => n > 0.1 && n < 0.9).length;
  };
  const [small, large] = [await penumbra(20), await penumbra(240)];
  expect(small).toBeLessThan(8);
  expect(large).toBeGreaterThan(16);
});

test("a shadow on the ground fades out, it does not end in a line", async () => {
  // The ground runs on behind everything that casts a shadow, and the shadow with it.
  for (const lit of [{ sky: false }, { key: false }, {}]) {
    const [shaded, open] = [
      await pixels(standing(lit), { sceneSamples: 96 }),
      await pixels(standing({ ...lit, shadow: 0 }), { sceneSamples: 96 }),
    ];
    let [darkest, jump] = [1, 0];
    // Lines across the ground, at both sides of the box.
    for (const y of [255, 265, 275, 285, 295]) {
      const share = (x: number) => (shaded.at(x, y)[0] as number) / (open.at(x, y)[0] as number);
      for (const [from, to] of [
        [12, 260],
        [380, 628],
      ] as const) {
        for (let x = from; x < to; x++) {
          darkest = Math.min(darkest, share(x));
          jump = Math.max(jump, Math.abs(share(x + 1) - share(x)));
        }
      }
    }
    console.log(`shadow ${JSON.stringify(lit)}: down to ${darkest}, steps up to ${jump}`);
    expect(darkest, "there is a shadow").toBeLessThan(0.95);
    expect(jump, "the brightness has no jump").toBeLessThan(0.02);
  }
});

test("a see-through background stays see-through, under glass too", async () => {
  const solidOne = material("matte");
  const glass = material("glass");
  const doc = flat(
    [
      solid("box", solidOne, [-70, 0, 0], [80, 80, 80]),
      solid("sphere", glass, [70, 0, 0], [90, 90, 90]),
    ],
    [solidOne, glass],
    studio("soft"),
  );
  const f = await pixels(doc, { transparent: true });
  expect(f.at(5, 5)).toEqual([0, 0, 0, 0]);
  expect(f.at(90, 100)[3]).toBeCloseTo(1, 2);
  const through = f.at(230, 100);
  expect(through[3]).toBeGreaterThan(0.01);
  expect(through[3]).toBeLessThan(0.6);
  expect(f.data.every((n, i) => n <= f.data[i - (i % 4) + 3]! + 0.01)).toBe(true);
});

test("an evenly lit matte brand colour comes out as itself", async () => {
  for (const hex of ["#6c4fd8", "#d8232a", "#0f6b4f", "#111114"]) {
    const brand = material("matte", { color: v({ token: "color.accent" }), roughness: v(1) });
    const doc = flat([plane(brand, [0, 0, 0], [500, 300])], [brand], white);
    (doc.dna.color as Record<string, { value: string }>).accent = { value: hex };
    const got = (await pixels(doc, { sceneSamples: 8 })).at(160, 100);
    const want = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
    // Next to black the curve's toe leaves a little more of the shine in.
    want.forEach((n, i) => {
      expect(Math.abs(got[i]! - n), `${hex} ${got}`).toBeLessThan((n < 0.08 ? 8 : 5) / 255);
    });
  }
});

test("a background colour is exact", async () => {
  const lit = glow();
  const doc = flat([solid("sphere", lit, [0, 0, 0], [40, 40, 40])], [lit], {
    background: "#f4efe4",
  });
  const got = (await pixels(doc)).at(10, 10);
  [0xf4, 0xef, 0xe4].forEach((n, i) => {
    expect(Math.abs(got[i]! - n / 255)).toBeLessThan(1 / 255);
  });
});

test("preview and export have the same exposure", async () => {
  const [few, many] = [
    await pixels(rich(), { sceneSamples: 4 }),
    await pixels(rich(), { sceneSamples: 96 }),
  ];
  expect(Math.abs(few.mean() / many.mean() - 1)).toBeLessThan(0.04);
});

test("a composition on a surface, the right way up", async () => {
  const label = material("matte", {
    color: v("#ffffff"),
    maps: { color: { source: { kind: "comp", compId: "k_label000", offset: 0 } } },
  });
  const made = scene({
    objects: [plane(label, [0, 0, 0], [200, 120])],
    materials: [label],
    set: white,
  });
  const inner = composition(
    [
      shape([50, 30], "#c80000", { position: [25, 15] }),
      shape([50, 30], "#0000c8", { position: [75, 45] }),
    ],
    { id: "k_label000", width: 100, height: 60, background: "#00c800" },
  );
  const main = composition([sceneLayer(made, { width: W, height: H })], { width: W, height: H });
  const doc = withScenes(document(main, inner), made);
  const f = await pixels(doc, { sceneSamples: 8 });
  const near = (x: number, y: number, rgb: number[]) => {
    rgb.forEach((n, i) => {
      expect(Math.abs(f.at(x, y)[i]! - n), `${x},${y} ${f.at(x, y)}`).toBeLessThan(0.08);
    });
  };
  near(110, 70, [0.784, 0, 0]);
  near(210, 130, [0, 0, 0.784]);
  near(210, 70, [0, 0.784, 0]);
});

test("a label shows its picture and words as soon as they are loaded", async () => {
  const label = material("matte", {
    color: v("#ffffff"),
    maps: { color: { source: { kind: "comp", compId: "k_label000", offset: 0 } } },
  });
  const made = scene({
    objects: [plane(label, [0, 0, 0], [200, 120])],
    materials: [label],
    set: white,
  });
  const inner = composition(
    [
      layer("image", { assetId: "a_photo000", fit: "contain" }, { position: [200, 150] }),
      text("Rune", 90, { position: [200, 60] }, { font: { token: "font.display" } }),
    ],
    { id: "k_label000", width: 400, height: 300 },
  );
  const main = composition([sceneLayer(made, { width: W, height: H })], { width: W, height: H });
  const doc = withScenes(document(main, inner), made);
  Object.assign(doc.dna.font, {
    display: { family: "Geist", source: "google", weights: [700], fallback: "sans-serif" },
  });
  const f = await page.evaluate(
    (a) => window.harness.late(a.doc, a.id, { scale: 1, sceneSamples: 4 }),
    { doc, id },
  );
  const differ = (a: number[], b: number[]) => a.filter((n, i) => n !== b[i]).length;
  expect(differ(f.before, f.right)).toBeGreaterThan(10_000);
  expect(differ(f.after, f.right)).toBe(0);
});

test("masks, effects, blend modes and nesting work on a scene layer", async () => {
  const lit = glow("#804020");
  const made = scene({
    objects: [plane(lit, [0, 0, 0], [600, 400])],
    materials: [lit],
    set: dark,
  });
  const view = { width: W, height: H };
  const under = shape([W, H], "#406080", { position: [160, 100] });
  const run = async (extra: object, nested = false) => {
    const inner = composition([under, sceneLayer(made, view, extra)], {
      id: nested ? "k_inner000" : id,
      width: W,
      height: H,
    });
    const outer = composition(
      [layer("comp", { compId: "k_inner000", offset: 0, speed: 1 }, { position: [160, 100] })],
      { width: W, height: H },
    );
    const doc = withScenes(nested ? document(outer, inner) : document(inner), made);
    return pixels(doc, { sceneSamples: 4 });
  };
  const plain = (await run({})).at(160, 100);
  expect(plain[0]).toBeGreaterThan(0.3);
  const nested = (await run({}, true)).at(160, 100);
  nested.forEach((n, i) => {
    expect(Math.abs(n - plain[i]!)).toBeLessThan(2 / 255);
  });
  const masked = await run({ masks: [mask(box(-160, -100, 160, 200))] });
  expect(masked.at(80, 100)[0]).toBeCloseTo(plain[0]!, 2);
  expect(masked.at(240, 100)[0]).toBeCloseTo(0x40 / 255, 2);
  const multiplied = (await run({ blend: "multiply" })).at(160, 100);
  expect(multiplied[0]).toBeCloseTo((plain[0]! * 0x40) / 255, 2);
  const grey = (await run({ effects: [effect("adjust", { saturation: -1 })] })).at(160, 100);
  expect(grey[0]).toBeCloseTo(grey[1]!, 2);
  expect(grey[1]).toBeCloseTo(grey[2]!, 2);
  expect(grey[0]).toBeLessThan(plain[0]! - 0.1);
});

test("glass shows the layers below the scene layer", async () => {
  const glass = material("glass", { thickness: v(0) });
  const made = scene({
    objects: [solid("sphere", glass, [0, 0, 0], [120, 120, 120])],
    materials: [glass],
    set: studio("soft", 0.2),
  });
  const under = shape([W, H], "#c03060", { position: [160, 100] });
  const main = composition([under, sceneLayer(made, { width: W, height: H })], {
    width: W,
    height: H,
  });
  const f = await pixels(withScenes(document(main), made));
  const middle = f.at(160, 100);
  expect(Math.abs(middle[0]! - 0xc0 / 255)).toBeLessThan(0.08);
  expect(Math.abs(middle[2]! - 0x60 / 255)).toBeLessThan(0.08);
});

test("what moves inside a scene is blurred, and a moving layer too", async () => {
  const lit = glow();
  const moving = {
    ...solid("box", lit, [0, 0, 0], [30, 30, 2]),
    position: keys<Vec3>([0, [-600, 0, 0]], [2, [600, 0, 0]]),
  };
  const spread = async (move: boolean, blur: boolean) => {
    const made = scene({
      objects: [move ? moving : solid("box", lit, [0, 0, 0], [30, 30, 2])],
      materials: [lit],
      set: dark,
    });
    const sliding = keys<[number, number]>([0, [-440, 100]], [2, [760, 100]]);
    const main = composition(
      [
        sceneLayer(
          made,
          { width: W, height: H },
          {
            motionBlur: true,
            ...(!move && {
              transform: {
                anchor: v([0, 0]),
                position: sliding,
                scale: v([1, 1]),
                rotation: v(0),
                opacity: v(1),
              },
            }),
          },
        ),
      ],
      { width: W, height: H, motionBlur: { enabled: blur, shutter: 360, samples: 64 } },
    );
    const f = await pixels(withScenes(document(main), made), { sceneSamples: 64 }, 1);
    return Array.from({ length: W }, (_, x) => f.at(x, 100)[0]!).filter((n) => n > 0.02).length;
  };
  // 600 units a second at 30 fps and a full turn of the shutter: 20 pixels.
  for (const move of [true, false]) {
    expect(await spread(move, false)).toBeLessThan(34);
    expect(await spread(move, true)).toBeGreaterThan(44);
  }
});

test("32 shadowed lights of every kind draw", async () => {
  const floor = material("matte");
  const kinds = ["sun", "point", "spot", "area"] as const;
  const lights = Array.from({ length: 32 }, (_, i) =>
    light({
      light: kinds[i % 4],
      position: v([((i % 8) - 3.5) * 40, 90, (Math.floor(i / 8) - 1.5) * 40]),
      rotation: v([-90, 0, 0]),
      intensity: v(i % 4 === 3 ? 0.4 : 0.2),
    }),
  );
  const doc = flat(
    [
      ...lights,
      plane(floor, [0, 0, -100], [600, 400]),
      solid("sphere", floor, [0, 0, 0], [60, 60, 60]),
    ],
    [floor],
  );
  const f = await pixels(doc, { sceneSamples: 4 });
  expect(f.at(60, 100)[0]).toBeGreaterThan(0.05);
});

test("50,000 copies", async () => {
  const gold = material("gold");
  const copies = {
    kind: "grid" as const,
    count: [100, 50, 10] as [number, number, number],
    gap: v<Vec3>([3, 4, 6]),
  };
  const doc = flat(
    [
      solid("sphere", gold, [0, 0, 0], [2, 2, 2], { copies }),
      light({ light: "sun", rotation: v([-40, 20, 0]) }),
    ],
    [gold],
    studio("soft"),
  );
  const f = await pixels(doc, { sceneSamples: 8, transparent: true });
  const covered = f.data.filter((n, i) => i % 4 === 3 && n > 0.3).length;
  expect(covered).toBeGreaterThan(8000);
});

test("after a lost context the picture is the same", async () => {
  const worst = await page.evaluate((a) => window.harness.loseContext(a.doc, a.id), {
    doc: rich(),
    id,
  });
  expect(worst).toBeLessThan(2 / 255);
});

test("memory stays level over 200 changing frames", async () => {
  const docs = Array.from({ length: 10 }, (_, i) => rich(i * 12));
  const held = await page.evaluate((a) => window.harness.sceneMemory(a.docs, a.id, 200), {
    docs,
    id,
  });
  const early = Math.max(...held.slice(10, 50));
  expect(Math.max(...held.slice(150))).toBeLessThanOrEqual(early * 1.05);
});

test("glass does not show what stands in front of it a second time", async () => {
  const glass = material("glass", { thickness: v(80) });
  const red = material("light", {
    color: v("#000000"),
    emissive: { color: v("#ff0000"), intensity: v(1) },
  });
  // A bar in front of a turned slab, which bends what is behind it to the side.
  const doc = single({
    objects: [
      solid("box", glass, [0, 0, 0], [200, 140, 20], { rotation: v([0, 40, 0]) }),
      solid("box", red, [0, 0, 110], [16, 60, 4]),
    ],
    materials: [glass, red],
    set: { ...dark, background: "#000000" },
  });
  const f = await pixels(doc, { sceneSamples: 8 });
  let bars = 0;
  let before = false;
  for (let x = 0; x < W; x++) {
    const [r, g] = f.at(x, H / 2) as [number, number];
    const on = r > 0.35 && g < 0.2;
    if (on && !before) bars++;
    before = on;
  }
  expect(bars).toBe(1);
});

test("a wide lens leaves no copies, even with few renders", async () => {
  const white2 = material("light", {
    color: v("#000000"),
    emissive: { color: v("#ffffff"), intensity: v(1) },
  });
  const doc = single({
    objects: [
      camera([0, 0, 444], {
        blur: { fStop: v(0.9), focus: { kind: "distance", distance: v(444) } },
      }),
      solid("box", white2, [0, 0, -300], [3, 300, 3]),
    ],
    materials: [white2],
    set: { ...dark, background: "#000000" },
  });
  const profile = async (sceneSamples: number) => {
    const f = await pixels(doc, { sceneSamples });
    return Array.from({ length: W }, (_, x) => (f.at(x, H / 2) as number[])[0] as number);
  };
  const [few, many] = [await profile(24), await profile(400)];
  // Rises once and falls once, like the picture with far more renders.
  const wrong = few.map((n, x) => Math.abs(n - (many[x] as number)));
  expect(Math.max(...many)).toBeGreaterThan(0.05);
  expect(Math.max(...wrong)).toBeLessThan(0.3 * Math.max(...many));
});

test("a brand colour reaches a solid logo in two advert sizes", async () => {
  const finish = material("matte");
  const mark = logo(finish, [0, 0, 0], { frontColor: "drawing", scale: v([0.4, 0.4, 0.4]) });
  const made = scene({ objects: [mark], materials: [finish], set: studio("soft") });
  const wide = composition([sceneLayer(made, { width: 320, height: 180 })], {
    width: 320,
    height: 180,
  });
  const tall = composition([sceneLayer(made, { width: 180, height: 320 })], {
    id: "k_tall0000",
    width: 180,
    height: 320,
  });
  const plain = withScenes(document(wide, tall), made);
  const drawing = structuredClone(plain.assets.a_logo0000) as { nodes: Record<string, object> };
  drawing.nodes.v_disc0000 = { ...drawing.nodes.v_disc0000, fill: { token: "color.accent" } };
  const doc = (accent: string) =>
    ({
      ...plain,
      dna: { ...plain.dna, color: { accent: { value: accent } } },
      assets: { ...plain.assets, a_logo0000: drawing },
    }) as unknown as RuneDocument;
  for (const [comp, w, h] of [
    [id, 320, 180],
    ["k_tall0000", 180, 320],
  ] as const) {
    const disc = async (accent: string) => {
      const f = await page.evaluate((a) => window.harness.pixels(a.doc, a.comp, 0, a.options), {
        doc: doc(accent),
        comp,
        options: { scale: 1, sceneSamples: 8 },
      });
      const i = ((h / 2 - 50) * w + w / 2) * 4;
      return f.data.slice(i, i + 3) as [number, number, number];
    };
    const [r, , b] = await disc("#0030e0");
    expect(b).toBeGreaterThan(r + 0.4);
    const [r2, , b2] = await disc("#e03000");
    expect(r2).toBeGreaterThan(b2 + 0.4);
  }
});

test("a gradient of a drawing runs across its solid, plain and path-traced", async () => {
  // The first path-traced picture waits for its programs, as in trace.spec.ts.
  test.setTimeout(240_000);
  const finish = material("matte", { roughness: v(1) });
  const mark = logo(finish, [0, 0, 0], {
    frontColor: "drawing",
    depth: v(10),
    materials: { front: finish.id, side: finish.id, bevel: finish.id },
    scale: v([0.5, 0.5, 0.5]),
  });
  const plain = flat([mark], [finish], white);
  const stops = [
    { color: "#d02020", at: 0 },
    { color: "#2020d0", at: 100 },
  ];
  const doc = {
    ...plain,
    assets: {
      ...plain.assets,
      a_logo0000: {
        ...plain.assets.a_logo0000,
        rootIds: ["v_bar00000"],
        nodes: {
          v_bar00000: {
            id: "v_bar00000",
            type: "rect",
            x: 20,
            y: 120,
            width: 360,
            height: 160,
            fillGradient: { type: "linear", angle: 90, stops },
          },
        },
      },
    },
  } as unknown as RuneDocument;
  const usual = await pixels(doc, { sceneSamples: 8 });
  const traced = await page.evaluate(
    (a) =>
      window.harness.traced(a.doc, a.id, 0, { scale: 1, traced: { samples: 64, clean: true } }),
    { doc, id },
  );
  console.log(`path-traced in ${(traced.took / 1000).toFixed(1)} s on ${traced.device}`);
  for (const { data, width } of [usual, traced]) {
    // The bar is 180 pixels wide around the middle of 320.
    const [left, middle, right] = [76, 160, 244].map((x) =>
      Array.from(data.slice((100 * width + x) * 4, (100 * width + x) * 4 + 3)),
    ) as [number[], number[], number[]];
    expect(left[0]! - left[2]!, `${left}`).toBeGreaterThan(0.45);
    expect(Math.abs(middle[0]! - middle[2]!), `${middle}`).toBeLessThan(0.08);
    expect(right[2]! - right[0]!, `${right}`).toBeGreaterThan(0.45);
  }
});

test("words of an animated solid title can be changed", async () => {
  const gold = material("gold");
  const moving = (words: string) => {
    const rise = createTextAnimator({ opacity: v(0), position: v([0, -80]) } as object);
    rise.id = "x_rise0000";
    rise.selector.offset = keys([0, 0], [1, 1]);
    const o = title(words, gold, [0, 0, 0], 60, { animators: [rise] });
    return single({
      objects: [{ ...o, id: "o_title000" }],
      materials: [gold],
      set: studio("soft"),
    });
  };
  const [none, some, before, after] = [
    await pixels(moving("IO"), {}, 0),
    await pixels(moving("IO"), {}, 0.5),
    await pixels(moving("IO"), {}, 1.5),
    await pixels(moving("MOVE"), {}, 1.5),
  ];
  expect(none.mean()).toBeLessThan(0.002);
  expect(some.mean()).toBeGreaterThan(none.mean());
  expect(before.mean()).toBeGreaterThan(some.mean());
  expect(after.mean()).toBeGreaterThan(before.mean() * 1.5);
  expect((await pixels(moving("MOVE"), {}, 0)).mean()).toBeLessThan(0.002);
});

test("a frame exports the same twice, from whichever frame the export starts", async () => {
  const doc = rich(10);
  const run = (start: number) =>
    page.evaluate((a) => window.harness.sequence(a.doc, a.id, a.start), { doc, id, start });
  const [whole, again, part] = [await run(0), await run(0), await run(0.1)];
  expect(again).toEqual(whole);
  expect(part.length).toBeLessThan(whole.length);
  expect(part.map((f) => f.digest)).toEqual(whole.slice(-part.length).map((f) => f.digest));
});
