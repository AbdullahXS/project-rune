/** Three pieces for the first try in 3D: a word in gold, a jar on its stage, shapes that float. */
import type { Vec3 } from "@rune/document";
import type { Ink } from "../art.ts";
import { lineWidth } from "../measure.ts";
import type { Reel } from "./reel.ts";
import { even, path, Stage } from "./stage.ts";

type Film = (r: Reel) => void;
const f = (v: number) => Math.round(v * 100) / 100;
const studio = (
  preset: "soft" | "contrast" | "rim" | "daylight",
  intensity: number,
  rotation: number | ReturnType<typeof even<number>>,
) => ({
  source: { kind: "studio" as const, preset },
  intensity: { v: intensity },
  rotation: typeof rotation === "number" ? { v: rotation } : rotation,
});

/** The heaviest weight the display face has, up to `most`. */
const heavy = (r: Reel, most = 700) =>
  Math.max(...r.theme.fonts.display.weights.filter((w) => w <= most), 400);

/** Gold letters before a ring. The studio turns, so light runs over every edge. */
export const goldTitle: Film = (r) => {
  const T = r.comp.duration;
  const s = new Stage(r.comp, r.ids, {
    name: "Gold",
    environment: studio("contrast", 1.5, even(T, -40, 80)),
    ground: { y: { v: 0 }, shadow: { v: 0.6 }, softness: { v: 0.7 }, reflection: { v: 0.32 } },
  });
  const gold = s.paint("gold", "Gold", undefined, { roughness: { v: 0.2 } });
  const satin = s.paint("gold", "Satin gold", undefined, { roughness: { v: 0.42 } });
  const word = "GILDED";
  const size = 4;
  const weight = heavy(r);
  const { family } = r.theme.fonts.display;
  const gap = 0.22;
  const wide = (c: string) => lineWidth(c, family, weight) * size;
  const total = [...word].reduce((sum, c) => sum + wide(c) + gap, -gap);
  let x = -total / 2;
  [...word].forEach((c, i) => {
    const w = wide(c);
    const from = 0.1 + i * 0.12;
    s.text(
      c,
      c,
      size,
      0.9,
      { front: satin, side: gold, bevel: gold },
      {
        at: [f(x + w / 2), size * 0.36, 0],
        turn: path<Vec3>([0, [0, -78, 0]], [from, [0, -78, 0]], [from + 1.5, [0, 0, 0]]),
        more: { weight, bevel: { size: { v: 0.11 }, profile: "round", segments: 6 } },
      },
    );
    x += w + gap;
  });
  const d = f(total * 0.62);
  s.solid("torus", "Ring", [d, d, 0.16], gold, {
    at: [0, f(d * 0.42), -2.6],
    turn: even<Vec3>(T, [0, -16, 0], [0, 16, 0]),
  });
  s.light("area", "Strip light", [-9, 7, 6], [0, 1.4, 0], 7, "#fff1d8", { size: { v: [1.6, 9] } });
  s.light("area", "Strip light", [9, 5, 3], [0, 1.4, 0], 5, "#ffe3b8", { size: { v: [1, 8] } });
  s.shoot({
    holds: [total * 1.36, Math.max(7.4, d * 1.12)],
    to: [0, f(d * 0.4), 0],
    around: -11,
    above: 5,
    lens: 60,
    travel: 22,
  });
  r.stage(s, "Gold");
};

/** A jar with its name on it, before a disc, with what is in it lying around. */
export const jarStage: Film = (r) => {
  const s = new Stage(r.comp, r.ids, {
    name: "Product stage",
    environment: studio("soft", 0.95, 30),
    ground: { y: { v: 0 }, shadow: { v: 0.45 }, softness: { v: 0.7 }, reflection: { v: 0.04 } },
  });
  const plaster = (name: string, ink: Ink) =>
    s.paint("matte", name, ink, { roughness: { v: 0.8 } });
  const stone = plaster("Stone", "surface");
  const accent = plaster("Colour", "accent");
  s.solid(
    "cylinder",
    "Disc",
    [8.4, 0.5, 8.4],
    accent,
    {
      at: [0.9, 4.1, -3.4],
      turn: [90, 0, 0],
    },
    0.06,
  );
  s.solid("cylinder", "Plinth", [6.2, 1, 6.2], stone, { at: [0, 0.5, 0] }, 0.08);
  s.solid(
    "box",
    "Step",
    [3.4, 2.1, 2.6],
    stone,
    { at: [4.2, 1.05, -1.1], turn: [0, -16, 0] },
    0.08,
  );
  const jar = s.group("Jar", {
    at: [0, 1, 0],
    turn: path<Vec3>([0, [0, -34, 0]], [r.comp.duration * 0.6, [0, 6, 0]]),
  });
  const glaze = s.paint("plastic", "Porcelain", "#fdf8f3", {
    roughness: { v: 0.24 },
    clearcoat: { v: 0.7 },
  });
  const gold = s.paint("gold", "Lid", undefined, { roughness: { v: 0.28 } });
  s.solid("box", "Body", [3.7, 3.3, 3.7], glaze, { parent: jar, at: [0, 1.65, 0] }, 0.62);
  s.solid("cylinder", "Neck", [2.7, 0.3, 2.7], glaze, { parent: jar, at: [0, 3.38, 0] });
  s.solid("cylinder", "Lid", [3.1, 1.05, 3.1], gold, { parent: jar, at: [0, 4, 0] }, 0.14);
  const ink = s.paint("matte", "Print", "text");
  const { family } = r.theme.fonts.display;
  const weight = heavy(r, 600);
  const words = (text: string, wide: number, y: number) => {
    const size = f(Math.min(1.1, wide / lineWidth(text, family, weight)));
    s.text(
      text,
      text,
      size,
      0.02,
      { front: ink, side: ink },
      {
        parent: jar,
        at: [0, y, 1.86],
        more: { weight, bevel: { size: { v: 0 }, profile: "round", segments: 1 } },
      },
    );
  };
  words("Sorrel", 2.5, 1.95);
  words("night balm", 1.7, 1.12);
  const leaf = s.paint("matte", "Leaf", "#5f7a4c", { roughness: { v: 0.6 } });
  for (const [x, y, z, turn, k] of [
    [-2.3, 1.12, 1.5, 24, 1],
    [-1.5, 1.2, 2.2, 64, 0.8],
    [4, 2.2, -0.4, -30, 1],
  ] as const)
    s.solid("sphere", "Leaf", [f(1.9 * k), 0.1, f(0.82 * k)], leaf, {
      at: [x, y, z],
      turn: [8, turn, 6],
    });
  const berry = s.paint("plastic", "Berry", "accent", { roughness: { v: 0.35 } });
  s.solid("sphere", "Berry", [0.9, 0.9, 0.9], berry, { at: [4.9, 2.55, -0.6] });
  s.solid("sphere", "Pearl", [0.7, 0.7, 0.7], glaze, { at: [-3.7, 0.35, 1.9] });
  s.light("sun", "Sun", [-8, 11, 9], [0, 2, 0], 2.6, "#fff0dc", { softness: { v: 0.35 } });
  s.light("area", "Softbox", [8, 7, 8], [0, 2, 0], 1.8, "#ffffff", { size: { v: [6, 6] } });
  s.shoot({
    holds: [13.4, 9.6],
    to: [0.7, 3.5, 0],
    around: -9,
    above: 9,
    lens: 65,
    travel: 18,
    nearer: 0.06,
  });
  r.stage(s, "Product stage");
};

/** Metal and paint around a ring; everything is back where it was at the end. */
export const floating: Film = (r) => {
  const T = r.comp.duration;
  const s = new Stage(r.comp, r.ids, {
    name: "Floating shapes",
    environment: studio("contrast", 1.05, 20),
    ground: { y: { v: -6.2 }, shadow: { v: 0.32 }, softness: { v: 1 }, reflection: { v: 0 } },
  });
  const paint = (name: string, ink: Ink) =>
    s.paint("plastic", name, ink, { roughness: { v: 0.3 }, clearcoat: { v: 0.6 } });
  const chrome = s.paint("chrome", "Chrome");
  const copper = s.paint("copper", "Copper", undefined, { roughness: { v: 0.24 } });
  const accent = paint("Paint", "accent");
  const pop = paint("Second paint", "pop");
  const dark = paint("Dark paint", "text");
  /** Rises and sinks once, each thing at its own moment. */
  const drift = (at: Vec3, by: number, late: number) => ({
    v: at,
    keys: Array.from({ length: 9 }, (_, i) => ({
      t: (T * i) / 8,
      v: [at[0], f(at[1] + Math.sin((i / 8 + late) * Math.PI * 2) * by), at[2]] as Vec3,
    })),
  });
  s.solid("torus", "Ring", [6.6, 6.6, 1.7], chrome, {
    at: drift([0, 0, 0], 0.16, 0),
    turn: even<Vec3>(T, [16, 24, 0], [16, 384, 0]),
  });
  s.solid("sphere", "Pearl", [2.3, 2.3, 2.3], accent, { at: drift([0, 0, 0], 0.3, 0.5) });
  s.solid(
    "box",
    "Cube",
    [2.5, 2.5, 2.5],
    pop,
    {
      at: drift([-4.9, 2.1, -1.2], 0.3, 0.2),
      turn: even<Vec3>(T, [24, 30, 12], [24, -330, 12]),
    },
    0.24,
  );
  s.solid(
    "cone",
    "Cone",
    [2.5, 2.7, 2.5],
    copper,
    {
      at: drift([4.3, 3.1, -1.6], 0.26, 0.7),
      turn: even<Vec3>(T, [24, 0, -22], [24, 360, -22]),
    },
    0.1,
  );
  s.solid("capsule", "Pill", [1.25, 3.5, 1.25], dark, {
    at: drift([4.9, -1.9, 0.8], 0.32, 0.35),
    turn: even<Vec3>(T, [10, 0, 38], [10, 360, 38]),
  });
  s.solid(
    "cylinder",
    "Coin",
    [2.5, 0.7, 2.5],
    accent,
    {
      at: drift([-4.3, -2.5, 0.6], 0.34, 0.85),
      turn: even<Vec3>(T, [62, 0, 24], [62, 360, 24]),
    },
    0.16,
  );
  s.solid("sphere", "Small one", [0.8, 0.8, 0.8], chrome, { at: drift([-6.6, -1.1, 0], 0.4, 0.6) });
  s.solid("sphere", "Small one", [0.62, 0.62, 0.62], pop, { at: drift([2.4, -3.5, 2], 0.4, 0.1) });
  s.light("area", "Window", [-7, 10, 9], [0, 0, 0], 6, "#ffffff", { size: { v: [7, 7] } });
  s.shoot({ holds: [16.4, 10.4], to: [-0.4, 0, 0], around: 0, above: 6, lens: 60 });
  r.stage(s, "Floating shapes");
};
