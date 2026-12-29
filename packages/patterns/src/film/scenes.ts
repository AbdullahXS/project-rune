/** Films in 3D that are built from solids, so that every part can be taken and changed. */
import type { Vec3 } from "@rune/document";
import { type Art, dice, type Ink } from "../art.ts";
import { lineWidth } from "../measure.ts";
import type { Reel } from "./reel.ts";
import { type Ease, even, type Keys, path, Stage } from "./stage.ts";

type Film = (r: Reel) => void;
const f = (v: number) => Math.round(v * 100) / 100;

const stage = (r: Reel, set: ConstructorParameters<typeof Stage>[2]) =>
  new Stage(r.comp, r.ids, set);
const floor = (y: number, shadow = 0.5, reflection = 0.06) => ({
  y: { v: y },
  shadow: { v: shadow },
  softness: { v: 0.6 },
  reflection: { v: reflection },
});
const studio = (preset: "soft" | "contrast" | "rim" | "daylight", intensity = 1, rotation = 0) => ({
  source: { kind: "studio" as const, preset },
  intensity: { v: intensity },
  rotation: { v: rotation },
});

// ── a town of boxes ───────────────────────────────────────────────────────────

/** Houses come up street by street while the sun does; in a few of them the light is on. */
export const town: Film = (r) => {
  const s = stage(r, {
    name: "Town",
    ground: floor(0, 0.55, 0),
    environment: studio("daylight", 0.55, 40),
  });
  const wall = [
    s.paint("matte", "Plaster", "surface"),
    s.paint("matte", "Clay", "accent"),
    s.paint("matte", "Shade", "muted"),
  ];
  const lit = s.paint("light", "Lamp on", "pop", {
    emissive: { color: { v: { token: "color.pop" } }, intensity: { v: 1.6 } },
  });
  const roll = dice(21);
  const n = 12;
  for (let x = 0; x < n; x++)
    for (let z = 0; z < n; z++) {
      const px = x - (n - 1) / 2;
      const pz = z - (n - 1) / 2;
      const out = Math.hypot(px, pz);
      // A round town with a river through it and one open square.
      if (
        out > n / 2 + 0.2 ||
        Math.abs(px - pz * 0.45 - 1.4) < 0.72 ||
        Math.hypot(px + 2.4, pz - 1.6) < 1.2
      )
        continue;
      const tower = roll() > 0.93;
      const h = tower ? 3.6 : roll(0.6, 1.2) + Math.max(0, 3.4 - out) * roll(0.3, 0.75);
      const pick = roll();
      const start = 0.15 + out * 0.2 + roll(0, 0.18);
      const at = (k: number): Vec3 => [f(px * 1.18), f(h * (k - 0.5)), f(pz * 1.18)];
      s.solid(
        "box",
        tower ? "Tower" : "House",
        [f(tower ? 0.72 : roll(0.82, 1)), h, f(tower ? 0.72 : roll(0.82, 1))],
        pick > 0.94
          ? lit
          : pick > 0.74
            ? (wall[1] as string)
            : pick > 0.62
              ? (wall[2] as string)
              : (wall[0] as string),
        {
          at: path<Vec3>([0, at(0)], [r.frame(start), at(0)], [r.frame(start + 0.75), at(1)]),
        },
        0.03,
      );
    }
  s.light("sun", "Morning sun", [-9, 5, 5], [0, 0, 0], 3.2, "#ffdcae");
  s.shoot({ holds: [15.5, 11], to: [0, 0.6, 0], around: 32, above: 34, lens: 60, travel: 34 });
  r.stage(s, "Town");
};

// ── a mobile ──────────────────────────────────────────────────────────────────

/** Discs in balance, each arm turning at its own pace; it runs in a loop. */
export const balance: Film = (r) => {
  const T = r.comp.duration;
  const s = stage(r, {
    name: "Mobile",
    environment: studio("soft", 0.9),
    ground: floor(-6.4, 0.32, 0.03),
  });
  const wire = s.paint("matte", "Wire", "text");
  const coat = (name: string, ink: Ink) => s.paint("matte", name, ink, { roughness: { v: 0.55 } });
  const red = coat("Red", "accent");
  const sun = coat("Yellow", "pop");
  const black = coat("Black", "text");
  const pale = coat("Pale", "surface");
  const rod = (parent: string, length: number, x: number) =>
    s.solid("capsule", "Rod", [0.07, length, 0.07], wire, {
      parent,
      at: [x, 0, 0],
      turn: [0, 0, 90],
    });
  const thread = (parent: string, x: number, length: number) =>
    s.solid("cylinder", "Thread", [0.03, length, 0.03], wire, { parent, at: [x, -length / 2, 0] });
  const leaf = (parent: string, x: number, y: number, d: number, paint: string, turn: Vec3) =>
    s.solid(
      "cylinder",
      "Leaf",
      [d, 0.07, f(d * 0.72)],
      paint,
      { parent, at: [x, y, 0], turn },
      0.03,
    );
  const arm = (name: string, parent: string | undefined, at: Vec3, turns: number, start: number) =>
    s.group(name, {
      ...(parent && { parent }),
      at,
      turn: even<Vec3>(T, [0, start, 0], [0, start + turns * 360, 0]),
    });

  const a = arm("First arm", undefined, [0, 3.4, 0], 1, -14);
  s.solid("cylinder", "Cord", [0.03, 6, 0.03], wire, { at: [0, 6.4, 0] });
  rod(a, 8.4, -0.4);
  thread(a, -4.4, 1.1);
  leaf(a, -4.4, -2.2, 2.7, red, [90, 0, 24]);
  thread(a, 3.7, 1.3);
  const b = arm("Second arm", a, [3.7, -1.3, 0], -2, 40);
  rod(b, 5.6, -0.4);
  thread(b, 2.3, 0.9);
  leaf(b, 2.3, -1.7, 1.9, sun, [90, 30, -18]);
  thread(b, -3.1, 1.2);
  const c = arm("Third arm", b, [-3.1, -1.2, 0], 3, 110);
  rod(c, 3.6, 0.2);
  leaf(c, -1.6, -0.7, 1.35, black, [90, 0, 10]);
  thread(c, 1.9, 0.9);
  const d = arm("Fourth arm", c, [1.9, -0.9, 0], -3, 10);
  rod(d, 2.4, 0);
  leaf(d, 1.15, -0.55, 1, red, [90, 20, 30]);
  leaf(d, -1.15, -0.45, 0.8, pale, [90, 0, -30]);
  s.light("area", "Window", [-7, 9, 8], [0, 0, 0], 5, "#fff4e2", { size: { v: [6, 6] } });
  s.shoot({ holds: [11.4, 9.4], to: [0.2, -0.35, 0], around: 10, above: 4, lens: 55 });
  r.stage(s, "Mobile");
};

// ── dominoes ──────────────────────────────────────────────────────────────────

/** Forty tiles fall along a bend; the last one gives a ball a push. */
export const dominoes: Film = (r) => {
  const s = stage(r, {
    name: "Dominoes",
    environment: studio("soft", 0.85, 30),
    ground: floor(0, 0.5, 0.12),
  });
  const pale = s.paint("plastic", "Tile", "surface");
  const odd = s.paint("plastic", "The odd one", "accent");
  const gloss = s.paint("paint", "Ball", "pop", { metalness: { v: 0 }, roughness: { v: 0.25 } });
  const [w, h, t] = [1.05, 2.1, 0.3];
  // An S that ends straight; the points are one gap apart.
  const gap = 0.98;
  const spots: { x: number; z: number; way: number }[] = [];
  let x = -10.4;
  let z = -3.6;
  let way = 74;
  const count = 34;
  for (let i = 0; i < count; i++) {
    spots.push({ x, z, way });
    way += i < 9 ? 5.4 : i < 24 ? -5.2 : 2;
    const a = (way * Math.PI) / 180;
    x += Math.sin(a) * gap;
    z += Math.cos(a) * gap;
  }
  // The whole row stands in the middle of the picture.
  const cx = (Math.min(...spots.map((p) => p.x)) + Math.max(...spots.map((p) => p.x))) / 2 + 1.2;
  const cz = (Math.min(...spots.map((p) => p.z)) + Math.max(...spots.map((p) => p.z))) / 2;
  const first = 0.7;
  const each = 0.085;
  const fallen = (Math.acos(t / gap) * 180) / Math.PI - 1;
  spots.forEach((p, i) => {
    const at = first + i * each;
    const last = i === count - 1;
    const turn: Keys<Vec3> = {
      v: [0, p.way, 0],
      keys: [
        { t: r.frame(at), v: [0, p.way, 0], out: [0.6, 0] as Ease },
        { t: r.frame(at + 0.42), v: [last ? 90 : fallen, p.way, 0], in: [0.7, 0.7] as Ease },
      ],
    };
    const foot = s.group(`Tile ${i + 1}`, { at: [f(p.x - cx), 0, f(p.z - cz)], turn });
    s.solid(
      "box",
      "Tile",
      [w, h, t],
      i === 17 ? odd : pale,
      { parent: foot, at: [0, h / 2, -t / 2] },
      0.07,
    );
  });
  const end = spots[count - 1] as (typeof spots)[number];
  const a = (end.way * Math.PI) / 180;
  const hit = first + (count - 1) * each + 0.34;
  const R = 0.85;
  const ball = (d: number): Vec3 => [
    f(end.x - cx + Math.sin(a) * (h + 0.35 + d)),
    R,
    f(end.z - cz + Math.cos(a) * (h + 0.35 + d)),
  ];
  const roll = 4.6;
  s.solid("sphere", "Ball", [R * 2, R * 2, R * 2], gloss, {
    at: {
      v: ball(0),
      keys: [
        { t: r.frame(hit), v: ball(0), out: [0.1, 0.5] },
        { t: r.frame(hit + 2.4), v: ball(roll), in: [0.4, 1] },
      ],
    },
  });
  s.light("area", "Window", [-8, 14, 6], [0, 0, 0], 6, "#fff6e8", { size: { v: [8, 8] } });
  s.shoot({
    holds: [23.5, 11],
    to: [0.9, 0, 0.6],
    around: -14,
    above: 40,
    lens: 50,
    travel: 30,
  });
  r.stage(s, "Dominoes");
};

// ── letters that land ─────────────────────────────────────────────────────────

/** A word falls letter by letter, gives way a little and stands. */
export const landing: Film = (r) => {
  const s = stage(r, {
    name: "Letters",
    environment: studio("soft", 1, 20),
    ground: floor(0, 0.5, 0.1),
  });
  const word = "JUMP";
  const size = 4.4;
  const { family } = r.theme.fonts.display;
  const wide = (c: string) => lineWidth(c, family, 900) * size;
  const gap = 0.24;
  const total = [...word].reduce((sum, c) => sum + wide(c) + gap, -gap);
  const inks: Ink[] = ["accent", "text", "pop", "accent"];
  let x = -total / 2;
  const cap = size * 0.72;
  [...word].forEach((c, i) => {
    const w = wide(c);
    const face = s.paint("plastic", `Letter ${c}`, inks[i] ?? "text", { roughness: { v: 0.42 } });
    const from = 0.15 + i * 0.32;
    const down = from + 0.5;
    const up = down + 0.26;
    const again = up + 0.24;
    const px = f(x + w / 2);
    const lean = [7, -5, 6, -8][i] as number;
    const y = (v: number): Vec3 => [px, v, 0];
    const hop = s.group(`${c} jumps`, {
      at: {
        v: y(0),
        keys: [
          { t: 0, v: y(11) },
          { t: r.frame(from), v: y(11), out: [0.55, 0] },
          { t: r.frame(down), v: y(0), in: [0.85, 0.6], out: [0.15, 0.6] },
          { t: r.frame(up), v: y(1.5), in: [0.5, 1], out: [0.5, 0] },
          { t: r.frame(again), v: y(0), in: [0.85, 0.6] },
        ],
      },
      turn: {
        v: [0, 0, 0],
        keys: [
          { t: r.frame(from), v: [0, 0, lean * 2] },
          { t: r.frame(down), v: [0, 0, lean], out: [0.3, 0] },
          { t: r.frame(again), v: [0, 0, 0], in: [0.4, 1] },
        ],
      },
      scale: {
        v: [1, 1, 1],
        keys: [
          { t: 0, v: [1, 1, 1] },
          { t: r.frame(down), v: [0.94, 1.1, 0.94], out: [0.2, 0.4] },
          { t: r.frame(down + 0.07), v: [1.14, 0.78, 1.14], in: [0.5, 1], out: [0.4, 0] },
          { t: r.frame(down + 0.2), v: [0.98, 1.05, 0.98], in: [0.4, 1], out: [0.4, 0] },
          { t: r.frame(again), v: [1, 1, 1], in: [0.4, 1], out: [0.2, 0.4] },
          { t: r.frame(again + 0.07), v: [1.06, 0.91, 1.06], in: [0.5, 1], out: [0.4, 0] },
          { t: r.frame(again + 0.26), v: [1, 1, 1], in: [0.4, 1] },
        ],
      },
    });
    s.text(
      c,
      c,
      size,
      1.5,
      { front: face },
      {
        parent: hop,
        at: [0, cap / 2, 0],
        more: { weight: nearest(r), bevel: { size: { v: 0.16 }, profile: "round", segments: 8 } },
      },
    );
    x += w + gap;
  });
  s.light("area", "Softbox", [-7, 10, 9], [0, 1, 0], 6, "#ffffff", { size: { v: [7, 7] } });
  s.shoot({
    holds: [total * 1.24, 6.4],
    to: [0, 1.75, 0],
    around: -16,
    above: 9,
    lens: 45,
    travel: 26,
  });
  r.stage(s, "Letters");
};
const nearest = (r: Reel) =>
  r.theme.fonts.display.weights.reduce((a, b) => (Math.abs(b - 900) < Math.abs(a - 900) ? b : a));

// ── an orrery ─────────────────────────────────────────────────────────────────

/** Brass rings with five planets that all come back to where they were. */
export const orrery: Film = (r) => {
  const T = r.comp.duration;
  const s = stage(r, {
    name: "Orrery",
    environment: studio("contrast", 0.8, 60),
    ground: floor(-3.6, 0.55, 0.16),
  });
  const brass = s.paint("gold", "Brass", "#d9a653", { roughness: { v: 0.26 } });
  const dark = s.paint("matte", "Ebony", "#1b1512", {
    roughness: { v: 0.45 },
    clearcoat: { v: 0.7 },
  });
  const glow = s.paint("light", "Sun", "#ffdf9a", {
    emissive: { color: { v: "#ffc870" }, intensity: { v: 3.2 } },
  });
  s.solid("sphere", "Sun", [1.7, 1.7, 1.7], glow, { at: [0, 0.35, 0] });
  s.solid("cylinder", "Column", [0.34, 3.2, 0.34], brass, { at: [0, -1.9, 0] }, 0.05);
  s.solid("sphere", "Knob", [0.72, 0.52, 0.72], brass, { at: [0, -1.5, 0] });
  s.solid("cylinder", "Foot", [3, 0.5, 3], dark, { at: [0, -3.35, 0] }, 0.14);
  s.solid("cylinder", "Plate", [2.2, 0.16, 2.2], brass, { at: [0, -3.02, 0] }, 0.05);
  const planets: [string, number, number, string, number, number][] = [
    ["Small one", 1.9, 0.36, "#b9b2a6", 5, 20],
    ["Blue one", 2.8, 0.62, "#3e7fa3", 3, 150],
    ["Red one", 3.7, 0.5, "#b5492e", 2, 255],
    ["Great one", 5, 1.2, "#cfa277", 1, 330],
    ["Far one", 6.2, 0.78, "#6f9c94", 1, 95],
  ];
  planets.forEach(([name, far, d, colour, turns, start], i) => {
    const y = -0.72 - i * 0.17;
    const arm = s.group(`${name}, arm`, {
      at: [0, y, 0],
      turn: even<Vec3>(T, [0, start, 0], [0, start + turns * 360, 0]),
    });
    s.solid("cylinder", "Collar", [0.62, 0.14, 0.62], brass, { parent: arm }, 0.03);
    s.solid("capsule", "Arm", [0.08, far, 0.08], brass, {
      parent: arm,
      at: [far / 2, 0, 0],
      turn: [0, 0, 90],
    });
    const post = 0.35 - y;
    s.solid("cylinder", "Post", [0.06, post, 0.06], brass, { parent: arm, at: [far, post / 2, 0] });
    s.solid(
      "sphere",
      name,
      [d, d, d],
      s.paint("plastic", name, colour as `#${string}`, { roughness: { v: 0.38 } }),
      { parent: arm, at: [far, post, 0] },
    );
    if (i === 3)
      s.solid("torus", "Ring of the great one", [2.1, 2.1, 0.1], brass, {
        parent: arm,
        at: [far, post, 0],
        turn: [68, 0, 12],
      });
    if (i === 1) {
      const moon = s.group("Moon, arm", {
        parent: arm,
        at: [far, post, 0],
        turn: even<Vec3>(T, [0, 0, 14], [0, 360 * 6, 14]),
      });
      s.solid("sphere", "Moon", [0.18, 0.18, 0.18], s.paint("plastic", "Moon", "#e8e2d4"), {
        parent: moon,
        at: [0.62, 0, 0],
      });
    }
  });
  for (const [i, d] of [9.6, 13].entries())
    s.solid("torus", "Circle", [d, d, 0.09], brass, {
      at: [0, 0.35, 0],
      turn: [90 - (i ? 0 : 23), 0, i ? 0 : 14],
    });
  s.light("point", "Glow", [0, 0.35, 0], [0, 0, 0], 0.35, "#ffc877", { castShadow: false });
  s.light("area", "Window", [-8, 8, 7], [0, 0, 0], 4, "#dfe9ff", { size: { v: [5, 5] } });
  s.shoot({ holds: [14.6, 9], to: [0, -0.9, 0], around: 0, above: 19, lens: 55 });
  r.stage(s, "Orrery");
};

// ── a rosette ─────────────────────────────────────────────────────────────────

const pleats = (n: number, outer: number, inner: number, c = 200): string => {
  const p = (i: number, radius: number) => {
    const a = (i / n) * Math.PI * 2;
    return `${f(c + Math.sin(a) * radius)} ${f(c - Math.cos(a) * radius)}`;
  };
  let d = `M${p(0, inner)}`;
  for (let i = 0; i < n; i++)
    d += `Q${p(i + 0.12, outer * 1.03)} ${p(i + 0.5, outer)}Q${p(i + 0.88, outer * 1.03)} ${p(i + 1, inner)}`;
  return `${d}Z`;
};
const flat = (name: string, d: string, fill: Ink, size = 400): Art => ({
  name,
  width: size,
  height: size,
  parts: [{ d, fill }],
});

/** A prize ribbon swings into the picture and gets its word. */
export const rosette: Film = (r) => {
  const s = stage(r, { name: "Rosette", environment: studio("soft", 1.05, 15) });
  const cloth = (name: string, ink: Ink) => s.paint("matte", name, ink, { roughness: { v: 0.62 } });
  const outer = cloth("Outer ribbon", "accent");
  const inner = cloth("Inner ribbon", "surface");
  const gold = s.paint("gold", "Button");
  const board = cloth("Card", "surface");
  const swing: Keys<Vec3> = {
    v: [0, 0, 0],
    keys: [
      { t: 0, v: [0, -70, 26] },
      { t: 0.7, v: [0, 30, -11], out: [0.4, 0], in: [0.4, 1] },
      { t: 1.35, v: [0, -18, 6], out: [0.4, 0], in: [0.6, 1] },
      { t: 2.1, v: [0, 10, -2.5], out: [0.4, 0], in: [0.6, 1] },
      { t: 3, v: [0, -7, 1], out: [0.4, 0], in: [0.6, 1] },
      { t: r.comp.duration, v: [0, 9, 0], in: [0.6, 1] },
    ],
  };
  // It hangs from a pin above, so it swings and does not spin.
  const pin = s.group("Pin", { at: path<Vec3>([0, [0, 16, 0]], [0.6, [0, 5.4, 0]]), turn: swing });
  const on = { parent: pin };
  const y = -4.2;
  const ribbon = "M150 0H250V330L200 290L150 330Z";
  for (const [x, turn, ink] of [
    [-1.2, -11, outer],
    [1.2, 11, outer],
    [0, 0, inner],
  ] as [number, number, string][])
    s.drawing(
      { name: "Tail", width: 400, height: 330, parts: [{ d: ribbon, fill: "accent" }] },
      7.4,
      0.08,
      ink,
      {
        ...on,
        at: [x, y - 4, -0.5 - Math.abs(x) * 0.06],
        turn: [0, 0, turn],
        more: { frontColor: "material" },
      },
    );
  const layer = (
    name: string,
    n: number,
    big: number,
    small: number,
    width: number,
    z: number,
    material: string,
    tilt = 0,
  ) =>
    s.drawing(flat(name, pleats(n, big, small), "accent"), width, 0.3, material, {
      ...on,
      at: [0, y, z],
      turn: [0, 0, tilt],
      more: { frontColor: "material" },
    });
  layer("Outer pleats", 30, 196, 168, 7.6, -0.2, outer);
  layer("Inner pleats", 26, 196, 166, 6, 0.12, inner, 6);
  layer("Small pleats", 24, 196, 170, 4.8, 0.4, outer, 3);
  s.solid(
    "cylinder",
    "Card",
    [3.8, 0.3, 3.8],
    board,
    { ...on, at: [0, y, 0.7], turn: [90, 0, 0] },
    0.08,
  );
  s.solid("torus", "Edge", [3.95, 3.95, 0.16], gold, { ...on, at: [0, y, 0.86] });
  const letters = s.paint("plastic", "Letters", "text");
  s.text(
    "Place",
    "1",
    2.5,
    0.22,
    { front: letters },
    {
      ...on,
      at: [-0.05, y, 0.95],
      scale: path<Vec3>([0, [0, 0, 1]], [1.3, [0, 0, 1]], [1.7, [1, 1, 1]]),
    },
  );
  s.light("area", "Softbox", [-6, 7, 9], [0, 1, 0], 5, "#ffffff", { size: { v: [5, 5] } });
  s.light("area", "Edge light", [8, 2, -3], [0, 1, 0], 4, "#ffe7c4", { size: { v: [3, 6] } });
  const tall = r.H > r.W;
  s.shoot({ holds: tall ? [9.4, 15] : [22, 12.6], to: tall ? [0, -1.6, 0] : [5, -1, 0], lens: 60 });
  r.stage(s, "Rosette");
  const { W, H, u } = r;
  const lines = tall ? ["Best at", "sitting still"] : ["Best at", "sitting", "still"];
  const size = r.most(lines, tall ? W * 0.84 : W * 0.36, u * 17, 700, -0.03);
  const at: [number, number] = tall
    ? [W * 0.08, H - W * 0.08 - size * 2.05]
    : [W * 0.56, H / 2 - size * 1.6];
  r.letters({ name: "Prize", in: 1.5 }, lines.join("\n"), at, {
    size,
    weight: 700,
    unit: "word",
    over: 0.8,
    tracking: -0.03,
    leading: 1.03,
  });
};
