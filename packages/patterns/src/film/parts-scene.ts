/** Things for a 3D scene. Each stands on the ground, in one group that can be moved as a whole. */
import type { Vec3 } from "@rune/document";
import { dice } from "../art.ts";
import type { ScenePart } from "./part-kit.ts";
import { type Ease, even, path } from "./stage.ts";

const suits = ["three-d"] as const;
const f = (v: number) => Math.round(v * 1000) / 1000;
const LYING: Vec3 = [90, 0, 0];

// ── stages ────────────────────────────────────────────────────────────────────

const podium: ScenePart = {
  id: "scene-podium",
  name: "Round steps",
  group: "Stages",
  words: "podium product plinth display winner",
  suits,
  wide: 10,
  tall: 3,
  build(s, parent) {
    const stone = s.paint("matte", "Stone", "surface", { roughness: { v: 0.7 } });
    const colour = s.paint("matte", "Colour", "accent", { roughness: { v: 0.45 } });
    s.solid("cylinder", "Lower step", [10, 0.9, 10], stone, { parent, at: [0, 0.45, 0] }, 0.06);
    s.solid(
      "cylinder",
      "Middle step",
      [7, 0.9, 7],
      colour,
      { parent, at: [-0.7, 1.35, -0.4] },
      0.06,
    );
    s.solid("cylinder", "Upper step", [4, 1.2, 4], stone, { parent, at: [-1.1, 2.4, -0.6] }, 0.06);
  },
};

const arch: ScenePart = {
  id: "scene-arch",
  name: "Arch with stairs",
  group: "Stages",
  words: "door gate opening set steps",
  suits,
  wide: 9,
  tall: 9,
  build(s, parent) {
    const wall = s.paint("matte", "Plaster", "accent", { roughness: { v: 0.9 } });
    const step = s.paint("matte", "Steps", "surface", { roughness: { v: 0.8 } });
    // Built from wedges, as a real one.
    const r = 2.6;
    const n = 15;
    for (const x of [-1, 1])
      s.solid("box", "Pillar", [1.5, 4.6, 1.8], wall, { parent, at: [x * (r + 0.75), 2.3, 0] });
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI;
      s.solid("box", "Wedge", [1.5, f((Math.PI * (r + 1.5)) / n + 0.02), 1.8], wall, {
        parent,
        at: [f(Math.cos(a) * (r + 0.75)), f(4.6 + Math.sin(a) * (r + 0.75)), 0],
        turn: [0, 0, f((a * 180) / Math.PI)],
      });
    }
    for (let i = 0; i < 4; i++) {
      const high = 0.36 * (4 - i);
      s.solid(
        "box",
        "Step",
        [5.1, high, 0.8],
        step,
        { parent, at: [0, high / 2, 0.5 + i * 0.8] },
        0.02,
      );
    }
  },
};

const column: ScenePart = {
  id: "scene-column",
  name: "Column",
  group: "Stages",
  words: "greek pillar museum bust pedestal",
  suits,
  wide: 3.6,
  tall: 8,
  build(s, parent) {
    const stone = s.paint("matte", "Marble", "#ece7dc", { roughness: { v: 0.42 } });
    s.solid("box", "Foot", [3.6, 0.5, 3.6], stone, { parent, at: [0, 0.25, 0] }, 0.05);
    s.solid("torus", "Lower ring", [3.2, 3.2, 0.6], stone, {
      parent,
      at: [0, 0.72, 0],
      turn: LYING,
    });
    s.solid("cylinder", "Core", [2.3, 6, 2.3], stone, { parent, at: [0, 3.8, 0] });
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      s.solid("cylinder", "Rib", [0.36, 6, 0.36], stone, {
        parent,
        at: [f(Math.cos(a) * 1.14), 3.8, f(Math.sin(a) * 1.14)],
      });
    }
    s.solid("torus", "Upper ring", [2.9, 2.9, 0.5], stone, {
      parent,
      at: [0, 6.9, 0],
      turn: LYING,
    });
    s.solid("box", "Plate", [3.4, 0.55, 3.4], stone, { parent, at: [0, 7.4, 0] }, 0.05);
  },
};

const curtain: ScenePart = {
  id: "scene-curtain",
  name: "Theatre curtain",
  group: "Stages",
  words: "stage open show velvet reveal",
  suits,
  wide: 15,
  tall: 8.8,
  seconds: 5,
  build(s, parent) {
    const velvet = s.paint("matte", "Velvet", "accent", { roughness: { v: 0.95 } });
    const brass = s.paint("gold", "Brass");
    const n = 11;
    for (const side of [-1, 1])
      for (let i = 0; i < n; i++) {
        const z = i % 2 ? 0.2 : 0;
        const closed: Vec3 = [f(side * (0.32 + i * 0.64)), 4, z];
        const open: Vec3 = [f(side * (5.1 + i * 0.19)), 4, z];
        const lag = s.view.duration * 0.08 + (n - i) * 0.03;
        s.solid("cylinder", "Fold", [0.92, 8, i % 2 ? 0.7 : 1.05], velvet, {
          parent,
          at: path<Vec3>([0, closed], [lag, closed], [lag + s.view.duration * 0.48, open]),
        });
      }
    for (let i = 0; i < 9; i++)
      s.solid("sphere", "Swag", [1.9, 1.7, 0.9], velvet, {
        parent,
        at: [f(-6.4 + i * 1.6), 7.9, 0.75],
      });
    s.solid("cylinder", "Rail", [0.28, 15, 0.28], brass, {
      parent,
      at: [0, 8.5, 0.4],
      turn: [0, 0, 90],
    });
  },
};

// ── furniture ─────────────────────────────────────────────────────────────────

const table: ScenePart = {
  id: "scene-table",
  name: "Table and two stools",
  group: "Furniture",
  words: "cafe bistro round chair",
  suits,
  wide: 10,
  tall: 4.6,
  build(s, parent) {
    const top = s.paint("matte", "Table top", "surface", {
      roughness: { v: 0.3 },
      clearcoat: { v: 0.5 },
    });
    const metal = s.paint("matte", "Metal", "text", { roughness: { v: 0.4 } });
    const seat = s.paint("matte", "Seat", "accent", { roughness: { v: 0.6 } });
    s.solid("cylinder", "Table top", [4.6, 0.22, 4.6], top, { parent, at: [0, 4.4, 0] }, 0.08);
    s.solid("cylinder", "Table leg", [0.3, 4.2, 0.3], metal, { parent, at: [0, 2.2, 0] });
    s.solid("cylinder", "Table foot", [2.7, 0.14, 2.7], metal, { parent, at: [0, 0.07, 0] }, 0.05);
    for (const [x, z] of [
      [-3.9, 0.8],
      [3.7, 1.3],
    ] as const) {
      const stool = s.group("Stool", { parent, at: [x, 0, z] });
      s.solid("cylinder", "Seat", [2, 0.4, 2], seat, { parent: stool, at: [0, 2.75, 0] }, 0.18);
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + (i * Math.PI) / 2;
        s.solid("cylinder", "Leg", [0.16, 2.72, 0.16], metal, {
          parent: stool,
          at: [f(Math.cos(a) * 0.78), 1.33, f(Math.sin(a) * 0.78)],
          turn: [f(-Math.sin(a) * 9), 0, f(Math.cos(a) * 9)],
        });
      }
      s.solid("torus", "Foot ring", [1.95, 1.95, 0.12], metal, {
        parent: stool,
        at: [0, 0.9, 0],
        turn: LYING,
      });
    }
  },
};

const lamp: ScenePart = {
  id: "scene-lamp",
  name: "Floor lamp",
  group: "Furniture",
  words: "light glow standing reading",
  suits,
  wide: 6,
  tall: 9,
  build(s, parent) {
    const brass = s.paint("gold", "Brass");
    const shade = s.paint("matte", "Shade", "accent", { roughness: { v: 0.6 } });
    const glow = s.paint("light", "Bulb", "#ffe1ac", {
      emissive: { color: { v: "#ffd08a" }, intensity: { v: 3 } },
    });
    s.solid("cylinder", "Foot", [2.6, 0.24, 2.6], brass, { parent, at: [-1.6, 0.12, 0] }, 0.08);
    s.solid("cylinder", "Pole", [0.16, 8, 0.16], brass, { parent, at: [-1.6, 4.2, 0] });
    s.solid("sphere", "Joint", [0.42, 0.42, 0.42], brass, { parent, at: [-1.6, 8.2, 0] });
    s.solid("cylinder", "Arm", [0.14, 3.3, 0.14], brass, {
      parent,
      at: [0.02, 8.37, 0],
      turn: [0, 0, -84],
    });
    const head = s.group("Head", { parent, at: [1.7, 7.7, 0], turn: [0, 0, 12] });
    s.solid("cone", "Shade", [2.8, 1.9, 2.8], shade, { parent: head });
    s.solid("sphere", "Bulb", [1.2, 0.8, 1.2], glow, { parent: head, at: [0, -0.92, 0] });
  },
};

const easel: ScenePart = {
  id: "scene-easel",
  name: "Easel with a canvas",
  group: "Furniture",
  words: "painting picture art studio poster stand",
  suits,
  wide: 6.4,
  tall: 9.6,
  build(s, parent) {
    const wood = s.paint("matte", "Wood", "#a8743f", { roughness: { v: 0.6 } });
    const linen = s.paint("matte", "Linen", "#efe9dc");
    const beam = (name: string, size: Vec3, at: Vec3, turn: Vec3) =>
      s.solid("box", name, size, wood, { parent, at, turn }, 0.04);
    for (const x of [-1, 1])
      beam("Front leg", [0.34, 9.4, 0.3], [x * 1.55, 4.6, 0], [-8, 0, x * 13]);
    beam("Back leg", [0.3, 9, 0.3], [0, 4.3, -2.2], [18, 0, 0]);
    beam("Ledge", [5, 0.28, 0.8], [0, 2.75, 0.62], [0, 0, 0]);
    const board = s.group("Picture", { parent, at: [0, 5.7, 0.4], turn: [-8, 0, 0] });
    s.solid("box", "Canvas", [6.2, 5.3, 0.3], linen, { parent: board }, 0.03);
    const paint = (name: string, ink: "surface" | "accent" | "pop") => s.paint("matte", name, ink);
    s.plane("Ground of the picture", [6.1, 5.2], paint("Ground", "surface"), {
      parent: board,
      at: [0, 0, 0.16],
    });
    s.solid("cylinder", "Sun", [1.9, 0.03, 1.9], paint("Sun", "accent"), {
      parent: board,
      at: [1, 0.8, 0.18],
      turn: LYING,
    });
    s.plane("Sea", [6.1, 1.7], paint("Sea", "pop"), { parent: board, at: [0, -1.75, 0.18] });
  },
};

// ── nature ────────────────────────────────────────────────────────────────────

const cactus: ScenePart = {
  id: "scene-cactus",
  name: "Cactus in a pot",
  group: "Nature",
  words: "plant green pot desert",
  suits,
  wide: 5.4,
  tall: 7.6,
  build(s, parent) {
    const green = s.paint("matte", "Cactus", "#3f7a55", { roughness: { v: 0.75 } });
    const clay = s.paint("matte", "Clay", "accent", { roughness: { v: 0.9 } });
    const earth = s.paint("matte", "Earth", "#4a3527");
    const bloom = s.paint("matte", "Bloom", "pop");
    s.solid("cylinder", "Pot", [3, 1.9, 3], clay, { parent, at: [0, 0.95, 0] }, 0.1);
    s.solid("cylinder", "Rim", [3.5, 0.6, 3.5], clay, { parent, at: [0, 1.95, 0] }, 0.12);
    s.solid("cylinder", "Earth", [3.1, 0.1, 3.1], earth, { parent, at: [0, 2.24, 0] });
    s.solid("capsule", "Trunk", [1.7, 5.4, 1.7], green, { parent, at: [0, 4.6, 0] });
    for (const [side, y, up] of [
      [-1, 4.1, 2.2],
      [1, 4.9, 1.7],
    ] as const) {
      s.solid("capsule", "Elbow", [0.95, 2, 0.95], green, {
        parent,
        at: [side * 1.15, y, 0],
        turn: [0, 0, 90],
      });
      s.solid("capsule", "Arm", [0.95, up, 0.95], green, {
        parent,
        at: [side * 1.7, f(y + up / 2 - 0.45), 0],
      });
    }
    for (const at of [
      [0, 7.3, 0],
      [0.4, 7.12, 0.35],
      [-1.7, 5.85, 0],
    ] as Vec3[])
      s.solid("sphere", "Bloom", [0.6, 0.42, 0.6], bloom, { parent, at });
  },
};

const pines: ScenePart = {
  id: "scene-pines",
  name: "Three pines",
  group: "Nature",
  words: "tree forest wood winter",
  suits,
  wide: 9,
  tall: 8.4,
  build(s, parent) {
    const needles = s.paint("matte", "Needles", "#2f5d4a", { roughness: { v: 0.9 } });
    const bark = s.paint("matte", "Bark", "#6b4a32", { roughness: { v: 0.95 } });
    for (const [x, z, k, turn] of [
      [0, 0, 1, 0],
      [-3, 1, 0.68, 40],
      [2.9, 0.8, 0.54, 15],
    ] as const) {
      const tree = s.group("Pine", { parent, at: [x, 0, z], scale: [k, k, k], turn: [0, turn, 0] });
      s.solid("cylinder", "Trunk", [0.7, 2, 0.7], bark, { parent: tree, at: [0, 1, 0] });
      for (let i = 0; i < 5; i++) {
        const w = f(4.2 - i * 0.72);
        s.solid(
          "cone",
          "Tier",
          [w, 2.5, w],
          needles,
          { parent: tree, at: [0, f(2.5 + i * 1.18), 0] },
          0.1,
        );
      }
    }
  },
};

const clouds: ScenePart = {
  id: "scene-clouds",
  name: "Drifting clouds",
  group: "Nature",
  words: "sky weather soft floating",
  suits,
  wide: 12,
  tall: 7,
  seconds: 6,
  build(s, parent) {
    const white = s.paint("matte", "Cloud", "#fbfaf6", { roughness: { v: 1 } });
    const roll = dice(9);
    for (const [x, y, z, k, way] of [
      [-2.6, 2.4, 1, 1, 1],
      [3, 5, -1.4, 0.72, -1],
      [2.8, 1.3, 2.2, 0.48, 1],
    ] as const) {
      const cloud = s.group("Cloud", {
        parent,
        at: even<Vec3>(s.view.duration, [f(x - way * 0.7), y, z], [f(x + way * 0.7), y, z]),
        scale: [k, k, k],
      });
      for (const [px, py, d] of [
        [-2, 0, 1.9],
        [-0.9, 0.55, 2.6],
        [0.7, 0.7, 2.9],
        [2, 0.1, 2.1],
        [0.2, -0.1, 2.5],
      ] as const)
        s.solid("sphere", "Puff", [d, f(d * 0.86), f(d * roll(0.8, 1))], white, {
          parent: cloud,
          at: [px, py, f(roll(-0.4, 0.4))],
        });
    }
  },
};

// ── moving ────────────────────────────────────────────────────────────────────

const orbit: ScenePart = {
  id: "scene-orbit",
  name: "Moon on a ring",
  group: "Moving",
  words: "orbit planet ring turning loop",
  suits,
  wide: 9,
  tall: 7,
  seconds: 6,
  build(s, parent) {
    const planet = s.paint("plastic", "Planet", "accent", { roughness: { v: 0.35 } });
    const moon = s.paint("plastic", "Moon", "pop", { roughness: { v: 0.3 } });
    const all = s.group("Tilt", { parent, at: [0, 3.5, 0], turn: [16, 0, 14] });
    s.solid("sphere", "Planet", [4.2, 4.2, 4.2], planet, { parent: all });
    s.solid("torus", "Ring", [8, 8, 0.12], s.paint("gold", "Ring"), { parent: all, turn: LYING });
    const way = s.group("Way of the moon", {
      parent: all,
      turn: even<Vec3>(s.view.duration, [0, 0, 0], [0, 360, 0]),
    });
    s.solid("sphere", "Moon", [1.15, 1.15, 1.15], moon, { parent: way, at: [3.95, 0, 0] });
  },
};

const gift: ScenePart = {
  id: "scene-gift",
  name: "Box that opens",
  group: "Moving",
  words: "gift present surprise lid ribbon open",
  suits,
  wide: 7,
  tall: 7,
  seconds: 4,
  build(s, parent) {
    const paper = s.paint("matte", "Paper", "accent", { roughness: { v: 0.6 } });
    const band = s.paint("matte", "Ribbon", "pop", { roughness: { v: 0.4 } });
    const w = 4.4;
    const t = 0.14;
    s.solid("box", "Floor", [w, t, w], paper, { parent, at: [0, t / 2, 0] });
    for (const [x, z] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const side = (name: string, across: number, thick: number, m: string) =>
        s.solid("box", name, x ? [thick, 3.6, across] : [across, 3.6, thick], m, {
          parent,
          at: [(x * w) / 2, 1.8, (z * w) / 2],
        });
      side("Side", w, t, paper);
      side("Ribbon", 0.7, t + 0.08, band);
    }
    const [a, b] = [s.view.duration * 0.25, s.view.duration * 0.45];
    const lid = s.group("Lid", {
      parent,
      at: {
        v: [0, 3.75, 0],
        keys: [
          { t: a, v: [0, 3.75, 0], out: [0.3, 0] as Ease },
          { t: b, v: [1.6, 6.3, -0.9], in: [0.3, 1] as Ease },
        ],
      },
      turn: path<Vec3>([a, [0, 0, 0]], [b, [-14, 10, -38]]),
    });
    s.solid("box", "Lid", [w + 0.5, 0.7, w + 0.5], paper, { parent: lid }, 0.05);
    s.solid("box", "Ribbon across", [w + 0.58, 0.78, 0.7], band, { parent: lid }, 0.02);
    s.solid("box", "Ribbon along", [0.7, 0.78, w + 0.58], band, { parent: lid }, 0.02);
    for (const x of [-1, 1])
      s.solid("torus", "Bow", [1.5, 1.1, 0.4], band, {
        parent: lid,
        at: [x * 0.72, 0.8, 0],
        turn: [0, 0, x * 24],
      });
    s.solid("sphere", "Surprise", [2.4, 2.4, 2.4], s.paint("plastic", "Surprise", "pop"), {
      parent,
      at: path<Vec3>([a * 1.1, [0, 1.4, 0]], [b * 1.1, [-0.3, 4.6, 0]]),
    });
  },
};

// ── words and light ───────────────────────────────────────────────────────────

const signpost: ScenePart = {
  id: "scene-signpost",
  name: "Signpost",
  group: "Words and light",
  words: "direction arrow way text wood",
  suits,
  wide: 8,
  tall: 9,
  build(s, parent) {
    const wood = s.paint("matte", "Post", "#8a5d38", { roughness: { v: 0.8 } });
    s.solid("cylinder", "Post", [0.55, 9, 0.55], wood, { parent, at: [0, 4.5, 0] }, 0.08);
    const letters = s.paint("matte", "Letters", "#ffffff");
    const red = s.paint("matte", "Boards", "accent", { roughness: { v: 0.6 } });
    const dark = s.paint("matte", "Dark board", "#2a2a28", { roughness: { v: 0.6 } });
    for (const [text, y, side, paint, turn] of [
      ["Here", 7.6, 1, red, 9],
      ["There", 5.8, -1, dark, -6],
      ["Home", 4, 1, red, -12],
    ] as const) {
      const board = s.group(text, { parent, at: [0, y, 0.42], turn: [0, turn, 0] });
      s.solid("box", "Board", [4.6, 1.3, 0.26], paint, { parent: board, at: [side * 0.9, 0, 0] });
      s.solid("box", "Point", [0.92, 0.92, 0.25], paint, {
        parent: board,
        at: [side * 3.2, 0, 0],
        turn: [0, 0, 45],
      });
      s.text(
        text,
        text,
        1,
        0.08,
        { front: letters, side: letters },
        { parent: board, at: [side * 0.9, 0, 0.17] },
      );
    }
  },
};

const neon: ScenePart = {
  id: "scene-neon",
  name: "Light tubes",
  group: "Words and light",
  words: "neon glow ring circle night",
  suits,
  wide: 9,
  tall: 9,
  build(s, parent) {
    const tube = (name: string, colour: "accent" | "pop") =>
      s.paint("light", name, colour, {
        emissive: { color: { v: { token: `color.${colour}` } as never }, intensity: { v: 2.3 } },
      });
    const [first, second] = [tube("First tube", "accent"), tube("Second tube", "pop")];
    s.solid("torus", "Large ring", [8.4, 8.4, 0.24], first, { parent, at: [0, 4.4, 0] });
    s.solid("torus", "Small ring", [5.2, 5.2, 0.24], second, {
      parent,
      at: [0.9, 3.6, 0.8],
      turn: [0, 14, 0],
    });
    s.solid("capsule", "Bar", [0.24, 9.6, 0.24], first, {
      parent,
      at: [-0.4, 4.6, -0.6],
      turn: [0, 0, 62],
    });
  },
};

export const SCENE_PARTS: readonly ScenePart[] = [
  podium,
  arch,
  column,
  curtain,
  table,
  lamp,
  easel,
  cactus,
  pines,
  clouds,
  orbit,
  gift,
  signpost,
  neon,
];
