/** Pictures of 3D scenes to look at (.tmp/scene3d/*.png). Run by name: they take a while. */
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import type { Harness } from "../harness/main.ts";
import { v } from "./scene.ts";
import {
  camera,
  group,
  light,
  logo,
  material,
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

const out = "../../.tmp/scene3d";
const size = { width: 1280, height: 720 };
const errors: string[] = [];
let page: Page;
test.skip(!process.env.RUNE_GALLERY, "set RUNE_GALLERY=1 to render the pictures");
test.beforeAll(async ({ browser }) => {
  mkdirSync(out, { recursive: true });
  page = await browser.newPage();
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.waitForFunction(() => Boolean(window.harness));
});
test.afterAll(() => page.close());
test.afterEach(() => expect(errors.filter((e) => /shader|WebGL|GL_|Error:/i.test(e))).toEqual([]));

async function save(name: string, doc: unknown, sceneSamples = 128) {
  const data = await page.evaluate(
    async (a) => {
      await window.harness.load(a.doc as never, "k_main0000");
      return window.harness.png(a.doc as never, "k_main0000", 0.5, {
        scale: 1,
        sceneSamples: a.sceneSamples,
      });
    },
    { doc, sceneSamples },
  );
  writeFileSync(`${out}/${name}.png`, Buffer.from(data, "base64"));
}

/** A row of the material looks on a floor, seen from a little above. */
function product(preset: Parameters<typeof studio>[0], options: { backdrop?: string | null } = {}) {
  const chrome = material("chrome");
  const gold = material("gold");
  const glass = material("glass");
  const frosted = material("frosted");
  const paint = material("paint");
  const matte = material("matte", { color: v("#e9e4da") });
  const target = group([0, -20, 0]);
  const eye = camera([0, 330, 1650], { targetId: target.id, lens: v(70) });
  const objects = [
    target,
    eye,
    solid("sphere", chrome, [-290, 0, -40], [240, 240, 240]),
    solid("torus", gold, [20, 0, -130], [260, 260, 70], { rotation: v([-18, 24, 0]) }),
    solid("sphere", glass, [-95, -45, 190], [150, 150, 150]),
    solid("box", frosted, [130, -40, 170], [150, 160, 150], { rotation: v([0, 32, 0]) }),
    solid("cylinder", paint, [330, -20, -20], [180, 200, 180]),
    solid("box", matte, [-30, -85, 40], [90, 70, 90], { rotation: v([0, -20, 0]) }),
  ];
  return single(
    {
      ...size,
      objects,
      cameraId: eye.id,
      materials: [chrome, gold, glass, frosted, paint, matte],
      set: {
        ...studio(preset),
        background: options.backdrop === undefined ? "#b9bcc2" : options.backdrop,
        ground: { y: v(-120), shadow: v(0.75), softness: v(0.45), reflection: v(0.18) },
      },
    },
    "#000000",
  );
}

for (const preset of ["soft", "contrast", "rim", "daylight"] as const) {
  test(`studio ${preset}`, async () => {
    const backdrop = { soft: "#b9bcc2", contrast: "#17181b", rim: "#050507", daylight: "#cfd8e6" };
    await save(`studio-${preset}`, product(preset, { backdrop: backdrop[preset] }));
  });
}

test("lens blur over a row", async () => {
  const looks = [material("chrome"), material("paint"), material("gold"), material("plastic")];
  const eye = camera([0, 190, 900], {
    lens: v(85),
    targetId: undefined,
    rotation: v([-11, 0, 0]),
    blur: { fStop: v(2.8), focus: { kind: "distance", distance: v(1040) } },
  });
  const objects = [
    eye,
    ...Array.from({ length: 7 }, (_, i) =>
      solid(
        i % 2 ? "sphere" : "torus",
        looks[i % 4]!,
        [-240 + i * 90, -20, 320 - i * 230],
        i % 2 ? [120, 120, 120] : [130, 130, 40],
      ),
    ),
  ];
  await save(
    "lens-blur",
    single({
      ...size,
      objects,
      cameraId: eye.id,
      materials: looks,
      set: {
        ...studio("soft"),
        background: "#101114",
        ground: { y: v(-90), shadow: v(0.8), softness: v(0.4), reflection: v(0.3) },
      },
    }),
    192,
  );
});

test("coloured area lights", async () => {
  const floor = material("matte", { color: v("#d8d8d8") });
  const glossy = material("plastic", { color: v("#f0f0f0") });
  const chrome = material("chrome");
  const target = group([0, -40, 0]);
  const eye = camera([0, 420, 1500], { targetId: target.id, lens: v(60) });
  const panel = (color: string, x: number, z: number, turn: number) =>
    light({
      position: v([x, 260, z]),
      rotation: v([-25, turn, 0]),
      color: v(color),
      intensity: v(9),
      size: v([260, 260]),
    });
  const objects = [
    target,
    eye,
    panel("#ff3048", -620, 140, -75),
    panel("#2a78ff", 620, 140, 75),
    panel("#ffd9a0", 0, -560, 180),
    solid("box", floor, [0, -175, 0], [1500, 30, 1000]),
    solid("sphere", glossy, [-170, -40, 40], [240, 240, 240]),
    solid("torus", chrome, [170, -40, -30], [260, 260, 80], { rotation: v([-30, -20, 0]) }),
    solid("box", glossy, [20, -110, 250], [100, 100, 100], { rotation: v([0, 40, 0]) }),
  ];
  await save(
    "area-lights",
    single({
      ...size,
      objects,
      cameraId: eye.id,
      materials: [floor, glossy, chrome],
      set: { ...studio("soft", 0.06), background: "#06070a" },
    }),
  );
});

test("matte shapes with soft shadows", async () => {
  const floor = material("matte", { color: v("#d9d4cc") });
  const terracotta = material("matte", { color: v("#c96a48") });
  const blue = material("matte", { color: v("#31507e") });
  const sand = material("matte", { color: v("#e6d3ac") });
  const target = group([0, -20, 0]);
  const eye = camera([330, 520, 1500], { targetId: target.id, lens: v(70) });
  const objects = [
    target,
    eye,
    light({ light: "sun", rotation: v([-42, -38, 0]), intensity: v(3.6), softness: v(0.35) }),
    solid("box", floor, [0, -130, 0], [6000, 20, 6000], { radius: v(0) }),
    solid("sphere", terracotta, [-190, -10, 0], [220, 220, 220]),
    solid("cylinder", blue, [90, 0, -110], [150, 240, 150]),
    solid("torus", sand, [200, -75, 130], [220, 220, 70], { rotation: v([90, 0, 0]) }),
    solid("box", sand, [-40, -80, 200], [80, 80, 80], { rotation: v([0, 25, 0]) }),
  ];
  await save(
    "matte-shadows",
    single({
      ...size,
      objects,
      cameraId: eye.id,
      materials: [floor, terracotta, blue, sand],
      set: { ...studio("soft", 0.55), background: "#cfc9bf" },
    }),
  );
});

test("motion blur", async () => {
  const gold = material("gold");
  const paint = material("paint");
  const chrome = material("chrome");
  const moving = (from: number, to: number) => ({
    v: [from, 0, 0] as [number, number, number],
    keys: [
      { t: 0, v: [from, 0, 0] as [number, number, number] },
      { t: 1, v: [to, 0, 0] as [number, number, number] },
    ],
  });
  const doc = single({
    ...size,
    objects: [
      solid("sphere", chrome, [0, 0, 0], [220, 220, 220]),
      { ...solid("sphere", paint, [0, 0, 0], [150, 150, 150]), position: moving(-2400, 1900) },
      solid("box", gold, [320, 0, 0], [180, 180, 180], {
        rotation: {
          v: [20, 0, 0],
          keys: [
            { t: 0, v: [20, 0, 0] },
            { t: 1, v: [20, 900, 0] },
          ],
        },
      }),
    ],
    materials: [gold, paint, chrome],
    set: { ...studio("soft"), background: "#14151a" },
  });
  const comp = doc.compositions!.k_main0000!;
  comp.motionBlur = { enabled: true, shutter: 180, samples: 64 };
  for (const l of Object.values(comp.layers)) (l as { motionBlur?: boolean }).motionBlur = true;
  await save("motion-blur", doc);
});

/** One solid thing in front of a camera that looks a little down, on a floor. */
function hero(
  objects: Parameters<typeof single>[0]["objects"],
  materials: ReturnType<typeof material>[],
  options: { preset?: Parameters<typeof studio>[0]; background?: string; floor?: number } = {},
) {
  const target = group([0, 0, 0]);
  const eye = camera([-260, 250, 1500], { targetId: target.id, lens: v(60) });
  return single({
    ...size,
    objects: [target, eye, ...objects],
    cameraId: eye.id,
    materials,
    set: {
      ...studio(options.preset ?? "soft"),
      background: options.background ?? "#15161a",
      ground: {
        y: v(options.floor ?? -130),
        shadow: v(0.8),
        softness: v(0.4),
        reflection: v(0.25),
      },
    },
  });
}

const bevelled = (size: number, profile: "round" | "chamfer" = "round", depth = 70) => ({
  depth: v(depth),
  bevel: { size: v(size), profile, segments: 8 },
});

test("gold title", async () => {
  const gold = material("gold");
  const objects = [title("AURUM", gold, [0, 0, 0], 220, bevelled(7))];
  await save("title-gold", hero(objects, [gold], { preset: "contrast", floor: -84 }));
});

test("glass title", async () => {
  const glass = material("glass");
  const paint = material("paint", { color: v("#e2521f") });
  const teal = material("plastic", { color: v("#1fa39a") });
  const objects = [
    title("Clear", glass, [0, 0, 60], 300, bevelled(12, "round", 60)),
    solid("sphere", paint, [-230, 6, -220], [240, 240, 240]),
    solid("torus", teal, [240, 26, -200], [280, 280, 80]),
  ];
  await save(
    "title-glass",
    hero(objects, [glass, paint, teal], { background: "#c9ccd2", floor: -114 }),
  );
});

test("logo in its drawing colours", async () => {
  const lacquer = material("plastic", { clearcoat: v(1), roughness: v(0.45) });
  const objects = [
    logo(lacquer, [0, 50, 0], {
      frontColor: "drawing",
      ...bevelled(5, "round", 50),
      scale: v([1.1, 1.1, 1.1]),
    }),
  ];
  await save("logo-colours", hero(objects, [lacquer], { background: "#e8e6e1", floor: -160 }));
});

test("wide chamfer", async () => {
  const steel = material("steel");
  const front = material("chrome");
  const objects = [
    title("RUNE", front, [0, 0, 0], 270, {
      ...bevelled(20, "chamfer", 80),
      materials: { front: front.id, side: steel.id, bevel: front.id },
    }),
  ];
  await save(
    "title-chamfer",
    hero(objects, [front, steel], { preset: "rim", background: "#07080a", floor: -102 }),
  );
});
