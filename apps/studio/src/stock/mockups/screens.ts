/** Mock-ups with a lit screen. */
import type { Vec3 } from "@rune/document";
import { Form } from "./forms.ts";
import { APART, type FaceSpec, type Kit, type Mockup } from "./kit.ts";

const phone = (id = "screen", label = "Screen"): FaceSpec => ({
  id,
  label,
  width: 1170,
  height: 2532,
  kind: "screen",
});

const stone: Mockup = {
  id: "phone-stone",
  name: "Phone on a stone",
  words: "mobile app iphone android sand sun warm hands-free",
  group: "Screens",
  faces: [phone()],
  build(k) {
    k.backdrop("#d8c3a5", { back: 7 });
    const rock = k.paint("matte", "Sandstone", "#b99a78", { roughness: { v: 0.98 } });
    const pale = k.paint("matte", "Limestone", "#e9dfcf", { roughness: { v: 0.95 } });
    k.solid("box", "Step", [9.2, 1.1, 4.6], pale, { at: [0.5, 0.55, 0], turn: [0, -9, 0] }, 0.1);
    k.solid("sphere", "Stone", [4.6, 4.1, 3.6], rock, {
      at: [1.7, 2.9, -1.5],
      turn: [6, 20, -9],
    });
    k.solid("sphere", "Pebble", [1.7, 1.05, 1.4], pale, { at: [3.9, 1.56, 0.7], turn: [0, 30, 4] });
    k.solid("sphere", "Pebble", [0.9, 0.6, 0.8], rock, { at: [-3.5, 0.28, 2.6] });
    k.phone("screen", 8.2, { at: [-0.7, 5.12, 0.75], turn: [-11, 14, 0] }, "#2c2a28");
    const from: Vec3 = [-9, 13, 10];
    k.window(from, [0, 3, 0], 3.4, "#ffe2b8", 3, 3.4);
    k.soft([9, 7, 8], [0, 4, 0], 1.2, "#dfeaff", [8, 8]);
    k.view3({ holds: [13, 11.4], to: [0.2, 4.7, 0], around: -9, above: 7, travel: 16 });
  },
};

const pair: Mockup = {
  id: "phones",
  name: "Two phones",
  words: "mobile app store screens floating pair",
  group: "Screens",
  faces: [phone("front", "In front"), phone("behind", "Behind")],
  build(k) {
    k.wall("#c7d2cc", -3.4, { roughness: { v: 0.95 } });
    k.phone(
      "behind",
      9,
      {
        at: { v: [2.3, 9.4, -1.6], keys: rise([2.3, 9.4, -1.6], 0.35, 1.4) },
        turn: [-4, -24, 7],
      },
      "#e4e2dc",
    );
    k.phone(
      "front",
      10,
      {
        at: { v: [-1.8, 10, 1], keys: rise([-1.8, 10, 1], 0.3, 0) },
        turn: [-3, 19, -5],
      },
      "#26282b",
    );
    k.light("sun", "Sun", [-8, 20, 14], [0, 10, 0], 2.6, "#fff3df");
    k.soft([10, 12, 9], [0, 10, 0], 1.6, "#e6efff");
    k.view3({ holds: [14.5, 12.4], to: [0.2, 9.9, 0], around: 3, above: 2, lens: 70 });
  },
};
/** Up and down once in six seconds, so that it can be repeated. */
function rise(at: Vec3, by: number, late: number) {
  const up = (t: number): Vec3 => [
    at[0],
    at[1] + Math.sin(((t + late) / 6) * Math.PI * 2) * by,
    at[2],
  ];
  return Array.from({ length: 13 }, (_, i) => ({ t: i / 2, v: up(i / 2) }));
}

const laptop: Mockup = {
  id: "laptop",
  name: "Laptop by the window",
  words: "computer macbook notebook desk website wood morning coffee",
  group: "Screens",
  faces: [{ id: "screen", label: "Screen", width: 1920, height: 1200, kind: "screen" }],
  build(k) {
    k.backdrop("#c9cfc4", { back: 11, round: 0.4 });
    const wood = k.paint("matte", "Oak", "#b58a5e", { roughness: { v: 0.6 } });
    k.solid("box", "Table", [40, 0.6, 15], wood, { at: [0, -0.3, -2] }, 0.08);
    laptopBody(k, "screen", { at: [0, 0, 0], turn: [0, 12, 0] });
    k.mug("#e7dfd2", { at: [7.4, 0, 1.6], turn: [0, -40, 0] }, 2.2);
    const book = k.paint("matte", "Book", "#8c3b2a");
    const page = k.paint("matte", "Pages", "#f2ead9");
    k.solid(
      "box",
      "Notebook",
      [3.6, 0.3, 5],
      book,
      { at: [-8.2, 0.16, 1.2], turn: [0, 24, 0] },
      0.04,
    );
    k.solid("box", "Pages", [3.4, 0.22, 4.86], page, { at: [-8.12, 0.17, 1.24], turn: [0, 24, 0] });
    k.window([-11, 12, 9], [0, 1.5, -1], 3, "#ffe7c6", 4, 2.8);
    k.soft([10, 9, 8], [0, 3, 0], 1.4, "#dce8ff");
    k.view3({ holds: [19, 11.6], to: [0, 3.2, 0], around: 4, above: 13, travel: -9, lens: 55 });
  },
};
function laptopBody(k: Kit, face: string, p: { at: Vec3; turn: Vec3 }) {
  const all = k.group("Laptop", p);
  const metal = k.paint("steel", "Aluminium", "#c6c8ca", { roughness: { v: 0.42 } });
  const dark = k.paint("plastic", "Keys", "#1d1e20", { roughness: { v: 0.6 } });
  const glass = k.paint("plastic", "Bezel", "#0a0a0c", { roughness: { v: 0.1 } });
  const w = 11.4;
  const d = 7.8;
  k.form("Base", new Form().slab(w, d, 0.3, 0.42, 0.09, 8), [metal, metal], {
    parent: all,
    at: [0, 0.2, 0],
    turn: [-90, 0, 0],
  });
  k.form(
    "Trackpad",
    new Form().slab(3.7, 2.3, 0.01, 0.12, 0, 6),
    [k.paint("steel", "Trackpad", "#b7b9bc", { roughness: { v: 0.5 } }), metal],
    { parent: all, at: [0, 0.356, 2.35], turn: [-90, 0, 0] },
  );
  k.solid("box", "Key", [0.62, 0.07, 0.56], dark, {
    parent: all,
    at: [0, 0.37, -0.9],
    more: {
      copies: { kind: "grid", count: [14, 1, 5], gap: { v: [0.72, 0, 0.66] } },
      radius: { v: 0.05 },
    },
  });
  k.solid("box", "Space bar", [3.8, 0.07, 0.5], dark, { parent: all, at: [0, 0.37, 1.04] }, 0.05);
  const lid = k.group("Lid", { parent: all, at: [0, 0.34, -d / 2 + 0.12], turn: [-19, 0, 0] });
  k.form("Lid", new Form().slab(w, 7.5, 0.16, 0.42, 0.05, 8), [metal, metal], {
    parent: lid,
    at: [0, 3.75, 0],
  });
  k.form("Bezel", new Form().slab(w - 0.12, 7.38, 0.02, 0.36, 0, 8), [glass, glass], {
    parent: lid,
    at: [0, 3.75, 0.08 + APART],
  });
  k.form("Display", new Form().slab(10.9, 6.81, 0.01, 0.16, 0, 6), [k.lit(face), glass], {
    parent: lid,
    at: [0, 3.86, 0.09 + APART * 2],
  });
  k.solid("cylinder", "Hinge", [0.26, 9.4, 0.26], dark, {
    parent: all,
    at: [0, 0.32, -d / 2 + 0.08],
    turn: [0, 0, 90],
  });
}

const desk: Mockup = {
  id: "desktop",
  name: "Screen under the lamp",
  words: "monitor computer display desk dark evening studio website",
  group: "Screens",
  faces: [{ id: "screen", label: "Screen", width: 1920, height: 1080, kind: "screen" }],
  build(k) {
    k.wall("#3f4a41", -5.4);
    const top = k.paint("matte", "Walnut", "#5a3b28", { roughness: { v: 0.5 } });
    k.solid("box", "Desk", [44, 0.7, 13], top, { at: [0, -0.35, 0] }, 0.06);
    const metal = k.paint("steel", "Stand", "#a9abae", { roughness: { v: 0.4 } });
    const glass = k.paint("plastic", "Bezel", "#0b0b0d", { roughness: { v: 0.1 } });
    k.solid("box", "Foot", [4.6, 0.16, 3.4], metal, { at: [0, 0.08, -1.5] }, 0.06);
    k.solid("box", "Neck", [1.5, 4, 0.2], metal, { at: [0, 2, -2.3], turn: [4, 0, 0] }, 0.05);
    k.form("Case", new Form().slab(15, 8.72, 0.42, 0.26, 0.12, 8), [glass, metal], {
      at: [0, 6.6, -1.75],
      turn: [-3, 0, 0],
    });
    k.form("Display", new Form().slab(14.6, 8.21, 0.01, 0.1, 0, 5), [k.lit("screen"), glass], {
      at: [0, 6.62, -1.54 + APART],
      turn: [-3, 0, 0],
    });
    const white = k.paint("plastic", "Keys", "#dcdad4", { roughness: { v: 0.6 } });
    const plate = k.paint("matte", "Keyboard", "#b8b6b0");
    k.solid("box", "Keyboard", [8.1, 0.2, 2.7], plate, { at: [-0.6, 0.1, 3.1] }, 0.08);
    k.solid("box", "Key", [0.46, 0.12, 0.42], white, {
      at: [-0.6, 0.24, 3.05],
      more: {
        copies: { kind: "grid", count: [15, 1, 5], gap: { v: [0.52, 0, 0.49] } },
        radius: { v: 0.05 },
      },
    });
    k.solid("capsule", "Mouse", [1.05, 1.75, 0.62], white, {
      at: [5.2, 0.3, 3.3],
      turn: [-90, 0, 0],
    });
    // The lamp: a foot, two rods and a shade that is lit from within.
    const brass = k.paint("gold", "Brass", "#c99a4b", { roughness: { v: 0.34 } });
    k.solid("cylinder", "Lamp foot", [2.2, 0.2, 2.2], brass, { at: [-10.4, 0.1, -1.6] }, 0.05);
    k.solid("cylinder", "Rod", [0.14, 7.6, 0.14], brass, { at: [-10.4, 3.9, -1.6] });
    k.solid("cylinder", "Arm", [0.14, 4, 0.14], brass, {
      at: [-8.9, 8.2, -1.2],
      turn: [0, 14, -67],
    });
    k.form(
      "Shade",
      new Form().turned([
        [1.75, 0],
        [0.5, 1.5],
        [0.32, 1.7],
        [0.3, 1.66],
        [0.46, 1.44],
        [1.68, 0],
      ]),
      [k.paint("matte", "Shade", "#d8a24a", { roughness: { v: 0.5 } })],
      { at: [-6.9, 7.5, -0.8] },
      60,
    );
    const bulb = k.paint("light", "Bulb", "#fff1d6", {
      emissive: { color: { v: "#ffd9a0" }, intensity: { v: 5 } },
    });
    k.solid("sphere", "Bulb", [0.9, 0.9, 0.9], bulb, {
      at: [-6.9, 8.1, -0.8],
      more: { castShadow: false },
    });
    k.light("spot", "Lamp", [-6.9, 8, -0.8], [-6.4, 0, 0.4], 6, "#ffcf8d", {
      angle: { v: 96 },
      softness: { v: 0.6 },
    });
    k.soft([4, 13, 12], [0, 4, 0], 2.2, "#c3d4f0", [10, 6]);
    k.view3({ holds: [25, 15.4], to: [-1.2, 5, 0], around: 6, above: 5, travel: -10, lens: 50 });
  },
};

const tablet: Mockup = {
  id: "tablet",
  name: "Tablet in the kitchen",
  words: "ipad recipe stand hands-free cooking lemon home",
  group: "Screens",
  faces: [{ id: "screen", label: "Screen", width: 1600, height: 1200, kind: "screen" }],
  build(k) {
    k.backdrop("#f0ebe2", { back: 8, round: 0.6 });
    const tile = k.paint("plastic", "Tile", "#a9c3bd", { roughness: { v: 0.28 } });
    k.solid("box", "Tile", [2.3, 2.3, 0.16], tile, {
      at: [0, 5.8, -7.8],
      more: {
        copies: { kind: "grid", count: [16, 5, 1], gap: { v: [2.42, 2.42, 0] } },
        radius: { v: 0.05 },
      },
    });
    const oak = k.paint("matte", "Beech", "#c99b69", { roughness: { v: 0.62 } });
    k.solid("box", "Stand", [7.4, 0.8, 2.6], oak, { at: [0, 0.4, 0.2] }, 0.14);
    const all = k.group("Tablet", { at: [0, 4.75, -0.25], turn: [-15, 0, 0] });
    const metal = k.paint("steel", "Aluminium", "#8f9194", { roughness: { v: 0.4 } });
    const glass = k.paint("plastic", "Glass", "#0a0a0c", { roughness: { v: 0.09 } });
    k.form("Case", new Form().slab(11, 8.35, 0.32, 0.6, 0.1, 12), [glass, metal], { parent: all });
    k.form("Display", new Form().slab(10.4, 7.8, 0.01, 0.32, 0, 10), [k.lit("screen"), glass], {
      parent: all,
      at: [0, 0, 0.16 + APART],
    });
    const peel = k.paint("plastic", "Lemon", "#f2c417", {
      roughness: { v: 0.5 },
      clearcoat: { v: 0.15 },
    });
    for (const [x, z, a] of [
      [6.9, 1.4, 20],
      [8.6, 0.4, -50],
      [7.9, 2.9, 80],
    ] as const) {
      const lemon = k.group("Lemon", { at: [x, 0.82, z], turn: [0, a, 8] });
      k.solid("sphere", "Lemon", [2.15, 1.65, 1.65], peel, { parent: lemon });
      k.solid("sphere", "Tip", [0.6, 0.42, 0.42], peel, { parent: lemon, at: [1.02, 0, 0] });
    }
    const board = k.paint("matte", "Board", "#8a5a36", { roughness: { v: 0.7 } });
    k.solid(
      "box",
      "Chopping board",
      [6.4, 0.42, 4],
      board,
      { at: [-8.6, 0.21, 1.2], turn: [0, 18, 0] },
      0.14,
    );
    const bowl: [number, number][] = [
      [0.02, 0],
      [0.9, 0],
      [1.9, 0.75],
      [2.25, 1.65],
      [2.14, 1.65],
      [1.8, 0.85],
      [0.8, 0.14],
      [0.02, 0.12],
    ];
    k.form(
      "Bowl",
      new Form().turned(bowl),
      [k.paint("plastic", "Glaze", "#2f4f5c", { roughness: { v: 0.32 } })],
      { at: [-8.4, 0.42, 1] },
      60,
    );
    k.window([10, 12, 9], [0, 3, 0], 2.7, "#fff0d2", 4, 3);
    k.soft([-9, 9, 10], [0, 4, 0], 2, "#e8f0ff");
    k.view3({ holds: [20, 12], to: [0, 4.1, 0], around: -10, above: 9, travel: 12, lens: 55 });
  },
};

export const SCREENS: readonly Mockup[] = [stone, pair, laptop, desk, tablet];
