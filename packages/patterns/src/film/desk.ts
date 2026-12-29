/** Two things for a table top, in 3D: five balls that pass on a blow, and a theatre cut from paper. */
import type { Vec3 } from "@rune/document";
import { type Art, dice, type Ink } from "../art.ts";
import type { Reel } from "./reel.ts";
import { type Ease, type Keys, path, Stage } from "./stage.ts";

type Film = (r: Reel) => void;
const f = (v: number) => Math.round(v * 100) / 100;
/** Between two colours, both as #rrggbb. */
const between = (a: string, b: string, k: number): `#${string}` => {
  const part = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(part(a, i) + (part(b, i) - part(a, i)) * k)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
};

// ── five balls ────────────────────────────────────────────────────────────────

/** The first one falls, the last one flies. One swing takes two seconds, so that it loops. */
export const cradle: Film = (r) => {
  const T = r.comp.duration;
  const s = new Stage(r.comp, r.ids, {
    name: "Five balls",
    environment: {
      source: { kind: "studio", preset: "contrast" },
      intensity: { v: 1 },
      rotation: { v: 35 },
    },
    ground: { y: { v: 0 }, shadow: { v: 0.5 }, softness: { v: 0.5 }, reflection: { v: 0.08 } },
  });
  const wood = s.paint("matte", "Lacquered wood", "accent", {
    roughness: { v: 0.34 },
    clearcoat: { v: 0.6 },
  });
  const steel = s.paint("chrome", "Steel", "#dfe3e6", { roughness: { v: 0.08 } });
  const thread = s.paint("matte", "Thread", "text");
  const d = 1.3;
  const high = 5.6;
  const drop = 4;
  const deep = 1.7;
  const long = 5 * d + 3.4;
  s.solid("box", "Base", [long, 0.5, deep * 2 + 0.9], wood, { at: [0, 0.25, 0] }, 0.14);
  for (const z of [-deep, deep]) {
    s.solid("cylinder", "Rail", [0.2, long - 0.9, 0.2], wood, {
      at: [0, high, z],
      turn: [0, 0, 90],
    });
    for (const x of [-1, 1]) {
      s.solid("cylinder", "Post", [0.2, high - 0.4, 0.2], wood, {
        at: [(x * (long - 0.9)) / 2, high / 2 + 0.2, z],
      });
      s.solid("sphere", "Corner", [0.34, 0.34, 0.34], wood, {
        at: [(x * (long - 0.9)) / 2, high, z],
      });
    }
  }
  const fall = { out: [0.47, 0] as Ease, in: [0.745, 0.715] as Ease };
  const rise = { out: [0.39, 0.575] as Ease, in: [0.565, 1] as Ease };
  const A = 40;
  // Seconds within one swing: the first is away around 0, the last around 1.
  const swing = (side: -1 | 1): Keys<Vec3> => {
    const keys: Keys<Vec3>["keys"] = [];
    const put = (t: number, angle: number, end?: Ease, next?: Ease) =>
      t <= T + 1e-6 &&
      keys.push({
        t: r.frame(t),
        v: [0, 0, angle * side],
        ...(end && t > 0 && { in: end }),
        ...(next && t < T - 1e-6 && { out: next }),
      });
    for (let t = 0; t < T + 0.01; t += 2) {
      if (side < 0) {
        put(t, A, rise.in, fall.out);
        put(t + 0.5, 0, fall.in);
        put(t + 1.5, 0, undefined, rise.out);
      } else {
        if (t === 0) put(0, 0);
        put(t + 0.5, 0, undefined, rise.out);
        put(t + 1, A, rise.in, fall.out);
        put(t + 1.5, 0, fall.in);
        if (Math.abs(t + 2 - T) < 0.01) put(T, 0);
      }
    }
    return { v: keys[0]?.v ?? [0, 0, 0], keys };
  };
  const slope = (Math.atan2(deep, drop) * 180) / Math.PI;
  const reach = Math.hypot(deep, drop);
  for (let i = 0; i < 5; i++) {
    const hang = s.group(`Ball ${i + 1}, hung`, {
      at: [f((i - 2) * d), high, 0],
      ...(i === 0 && { turn: swing(-1) }),
      ...(i === 4 && { turn: swing(1) }),
    });
    for (const z of [-1, 1])
      s.solid("cylinder", "Thread", [0.03, reach, 0.03], thread, {
        parent: hang,
        at: [0, -drop / 2, (z * deep) / 2],
        turn: [z * slope, 0, 0],
      });
    s.solid("sphere", "Ball", [d, d, d], steel, { parent: hang, at: [0, -drop, 0] });
  }
  s.light("area", "Window", [-7, 11, 8], [0, 2, 0], 6, "#fff4e2", { size: { v: [6, 6] } });
  s.shoot({ holds: [13.6, 8.4], to: [0, 2.9, 0], around: 26, above: 13, lens: 60 });
  r.stage(s, "Five balls");
};

// ── a theatre of paper ────────────────────────────────────────────────────────

const SHEET = [1200, 760] as const;
const sheet = (name: string, d: string): Art => ({
  name,
  width: SHEET[0],
  height: SHEET[1],
  parts: [{ d, fill: "text" }],
});
/** A sheet with a drawn upper edge; `edge` gives its height at every x. */
const cut = (name: string, edge: (x: number) => number, step = 24): Art => {
  const [w, h] = SHEET;
  let d = `M0 ${h}L0 ${f(edge(0))}`;
  for (let x = step; x <= w; x += step) d += `L${x} ${f(edge(x))}`;
  return sheet(name, `${d}L${w} ${h}Z`);
};
const ridge = (name: string, seed: number, base: number, tall: number): Art => {
  const roll = dice(seed);
  const [w, h] = SHEET;
  let d = `M0 ${h}L0 ${base}`;
  let x = 0;
  let up = true;
  while (x < w) {
    x = Math.min(w, x + roll(50, 130));
    d += `L${f(x)} ${f(up ? base - roll(0.45, 1) * tall : base - roll(0, 0.35) * tall)}`;
    up = !up;
  }
  return sheet(name, `${d}L${w} ${h}Z`);
};
/** Pines in a row, with the ground they stand on, cut from one piece. */
const wood = (name: string, seed: number, ground: number, least: number, most: number): Art => {
  const roll = dice(seed);
  const [w, h] = SHEET;
  let d = `M0 ${h}L0 ${ground}`;
  let x = 0;
  while (x < w - 20) {
    const tall = roll(least, most);
    const half = tall * 0.2;
    const mid = x + half;
    const steps = 4;
    d += `L${f(x)} ${ground}`;
    for (let i = 0; i < steps; i++) {
      const y = ground - (tall * (i + 1)) / (steps + 0.4);
      d += `L${f(mid - half * (1 - i / steps) * 0.52)} ${f(y)}L${f(mid - half * (1 - (i + 1) / steps) * 1.02 - 2)} ${f(y + tall * 0.03)}`;
    }
    d += `L${f(mid)} ${f(ground - tall)}`;
    for (let i = steps - 1; i >= 0; i--) {
      const y = ground - (tall * (i + 1)) / (steps + 0.4);
      d += `L${f(mid + half * (1 - (i + 1) / steps) * 1.02 + 2)} ${f(y + tall * 0.03)}L${f(mid + half * (1 - i / steps) * 0.52)} ${f(y)}`;
    }
    x = mid + half;
    d += `L${f(x)} ${ground}`;
    x += roll(4, 70);
  }
  return sheet(name, `${d}L${w} ${ground}L${w} ${h}Z`);
};

/** Sheets come up one behind the other; the sun rises, a boat crosses the lake. */
export const theatre: Film = (r) => {
  const T = r.comp.duration;
  const s = new Stage(r.comp, r.ids, {
    name: "Paper theatre",
    environment: {
      source: { kind: "studio", preset: "soft" },
      intensity: { v: 0.42 },
      rotation: { v: 0 },
    },
  });
  const { bg, pop, text } = r.theme.colors;
  const paper = (name: string, colour: Ink | `#${string}`) =>
    s.paint("matte", name, colour, { roughness: { v: 0.92 } });
  const wide = 15;
  const tall = (wide * SHEET[1]) / SHEET[0];
  s.plane("Sky", [wide * 1.5, tall * 1.7], paper("Sky", "bg"), { at: [0, 0.6, -5] });
  s.solid(
    "cylinder",
    "Sun",
    [3, 0.08, 3],
    paper("Sun", "accent"),
    {
      at: path<Vec3>(
        [0, [2.3, -4.2, -4.5]],
        [1.2, [2.3, -4.2, -4.5]],
        [T * 0.82, [2.3, 2.1, -4.5]],
      ),
      turn: [90, 0, 0],
    },
    0.02,
  );
  const sheets: [Art, `#${string}`, number][] = [
    [ridge("Far mountains", 5, 430, 210), between(bg, pop, 0.42), -3.7],
    [ridge("Near mountains", 14, 500, 170), between(bg, pop, 0.78), -2.9],
    [
      cut("Hills", (x) => 520 - 46 * Math.sin(x / 150) - 22 * Math.sin(x / 61)),
      between(pop, text, 0.12),
      -2.1,
    ],
    [cut("Lake", () => 596), between(pop, text, 0.42), -1.3],
    [wood("Far wood", 3, 660, 60, 150), between(pop, text, 0.72), -0.5],
    [wood("Near wood", 8, 730, 120, 330), text as `#${string}`, 0.5],
  ];
  sheets.forEach(([art, colour, z], i) => {
    const from = 0.25 + i * 0.22;
    s.drawing(art, wide, 0.07, paper(art.name, colour), {
      at: path<Vec3>([0, [0, -tall, z]], [from, [0, -tall, z]], [from + 1.3, [0, 0, z]]),
      more: { frontColor: "material", receiveShadow: true },
    });
  });
  // The boat stands in the lake, behind the wood.
  const boat: Art = {
    name: "Boat",
    width: 200,
    height: 190,
    parts: [
      {
        d: "M8 132H94V8C130 40 152 82 158 118H102V132H192C182 166 164 186 144 188H54C32 184 16 162 8 132ZM86 34V118H34C40 86 58 54 86 34Z",
        fill: "text",
      },
    ],
  };
  s.drawing(boat, 1.5, 0.06, paper("Boat", "surface"), {
    at: path<Vec3>([0, [-6.4, -2.5, -0.95]], [1.9, [-6.4, -2.5, -0.95]], [T, [-0.4, -2.5, -0.95]]),
    turn: {
      v: [0, 0, -3],
      keys: [0, 1, 2, 3, 4, 5, 6].map((i) => ({
        t: (T * i) / 6,
        v: [0, 0, i % 2 ? 3 : -3] as Vec3,
        ...(i < 6 && { out: [0.4, 0] as Ease }),
        ...(i > 0 && { in: [0.6, 1] as Ease }),
      })),
    },
    more: { frontColor: "material" },
  });
  const [w, h] = SHEET;
  const arch = sheet(
    "Stage",
    `M-160 -150H${w + 160}V${h + 70}H-160ZM70 ${h - 44}H${w - 70}V250C${w - 70} 60 ${w - 260} 36 ${w / 2} 36C260 36 70 60 70 250Z`,
  );
  s.drawing({ ...arch, width: w, height: h }, wide, 0.16, paper("Stage", "surface"), {
    at: [0, 0, 1.5],
    more: { frontColor: "material" },
  });
  s.light("spot", "Lamp", [-6, 9, 13], [0, 0, -1], 9, "#fff0d6", {
    angle: { v: 66 },
    softness: { v: 0.7 },
  });
  s.light("area", "Back light", [6, 6, -1], [0, 0, -5], 3, "#ffc98a", {
    size: { v: [5, 3] },
    castShadow: false,
  });
  s.shoot({ holds: [17, 10.4], to: [0, 0, 0], around: -13, above: 5, lens: 50, travel: 26 });
  r.stage(s, "Paper theatre");
};
