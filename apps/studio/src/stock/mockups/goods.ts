/** Mock-ups of packaging and of things that are worn and carried. */
import type { Vec3 } from "@rune/document";
import { type Crease, creased, dice, Form, type P2, type P3, through } from "./forms.ts";
import type { FaceSpec, Mockup } from "./kit.ts";

const print = (id: string, label: string, width: number, height: number): FaceSpec => ({
  id,
  label,
  width,
  height,
  kind: "print",
});
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── packaging ───────────────────────────────────────────────────────────────

const carton: Mockup = {
  id: "box",
  name: "Folding box",
  words: "carton packaging product tea cosmetics",
  group: "Packaging",
  faces: [print("front", "Front", 1000, 1500), print("side", "Side", 600, 1500)],
  build(k) {
    k.backdrop("#c9b7d0", { back: 8 });
    const board = k.paint("matte", "Board", "#f1ede6", { roughness: { v: 0.8 } });
    const front = k.printed("front", "Front", { roughness: { v: 0.5 } });
    const side = k.printed("side", "Side", { roughness: { v: 0.5 } });
    const [w, h, d] = [5, 7.5, 3];
    const one = (at: Vec3, turn: Vec3) => {
      const all = k.group("Box", { at, turn });
      k.solid("box", "Box", [w, h, d], board, { parent: all }, 0.05);
      const skin = (name: string, m: string, size: P2, p: Vec3, t: Vec3) =>
        k.plane(name, size, m, { parent: all, at: p, turn: t, more: { bothSides: false } });
      const e = 0.02;
      skin("Front", front, [w - 0.06, h - 0.06], [0, 0, d / 2 + e], [0, 0, 0]);
      skin("Back", front, [w - 0.06, h - 0.06], [0, 0, -d / 2 - e], [0, 180, 0]);
      skin("Side", side, [d - 0.06, h - 0.06], [w / 2 + e, 0, 0], [0, 90, 0]);
      skin("Side", side, [d - 0.06, h - 0.06], [-w / 2 - e, 0, 0], [0, -90, 0]);
    };
    one([-0.4, h / 2, 0], [0, -31, 0]);
    one([5.6, d / 2, 1.9], [-90, 24, 0]);
    const drum = k.paint("matte", "Plaster", "#b39dbd");
    k.solid("cylinder", "Drum", [4.6, 2.2, 4.6], drum, { at: [-5.8, 1.1, -2.4] }, 0.08);
    k.solid("sphere", "Ball", [1.7, 1.7, 1.7], drum, { at: [-5.5, 3.05, -2.2] });
    k.light("sun", "Sun", [-7, 13, 9], [0, 2, 0], 2.7, "#fff1dc");
    k.soft([10, 8, 7], [0, 3, 0], 2, "#e0e7ff");
    k.view3({ holds: [18, 11.6], to: [0.6, 3.6, 0], around: 0, above: 12, travel: 20 });
  },
};

const bag: Mockup = {
  id: "paper-bag",
  name: "Paper bag",
  words: "shopping carrier kraft shop gift handles",
  group: "Packaging",
  faces: [print("front", "Front", 1000, 1250)],
  build(k) {
    k.backdrop("#e8a48c", { back: 7 });
    const [w, h, d] = [7.2, 9, 3];
    const inside = k.paint("matte", "Paper", "#f4efe6", { roughness: { v: 0.85 } });
    const front = k.printed("front", "Front", { roughness: { v: 0.6 } });
    const all = k.group("Bag", { at: [0, 0, 0], turn: [0, 24, 0] });
    // Paper that was folded flat keeps its folds: the sides go in, the front stays nearly even.
    const wave = creased([
      { from: [-2.9, 1.2], to: [-0.6, 0.6], wide: 0.5, high: 0.07 },
      { from: [3.1, 3.2], to: [0.8, 2.3], wide: 0.7, high: -0.08 },
      { from: [-3.4, 7.6], to: [1.6, 7.1], wide: 0.7, high: 0.06 },
    ]);
    const face =
      (s: 1 | -1) =>
      (u: number, v: number): P3 => {
        const x = (u - 0.5) * w * s;
        const y = v * h;
        return [
          x,
          y,
          s * (d / 2 - 0.35 * v * v) + s * wave(x * s, y) * Math.sin(Math.PI * u) ** 0.5,
        ];
      };
    k.form("Front", new Form().net(28, 32, face(1)), [front], { parent: all });
    k.form("Back", new Form().net(28, 32, face(-1)), [front], { parent: all });
    k.form(
      "Inside",
      new Form()
        .net(
          28,
          32,
          (u, v) => {
            const [x, y, z] = face(1)(u, v);
            return [x, y, z - 0.03];
          },
          { flip: true },
        )
        .net(
          28,
          32,
          (u, v) => {
            const [x, y, z] = face(-1)(u, v);
            return [x, y, z + 0.03];
          },
          { flip: true },
        ),
      [inside],
      { parent: all },
    );
    const gusset = new Form();
    for (const s of [1, -1] as const)
      for (const flip of [false, true])
        gusset.net(
          2,
          24,
          (u, v) => {
            const half = d / 2 - 0.35 * v * v;
            const inwards = 0.18 + 0.75 * smooth(0.18, 1, v);
            return [s * (w / 2 - (u === 0.5 ? inwards : 0)), v * h, (0.5 - u) * 2 * half * s];
          },
          { flip },
        );
    k.form("Sides", gusset, [inside], { parent: all }, 20);
    k.solid("box", "Bottom", [w - 0.1, 0.05, d - 0.1], inside, { parent: all, at: [0, 0.04, 0] });
    const cord = k.paint("matte", "Cord", "#e9e1d3");
    for (const s of [1, -1]) {
      const line = through(
        [
          [-1.6, h - 0.75, s * 1.27],
          [-1.55, h + 0.5, s * 1.2],
          [-1.05, h + 1.85, s * 1.02 + 0.2],
          [0, h + 2.35, s * 0.95 + 0.3],
          [1.05, h + 1.85, s * 1.02 + 0.2],
          [1.55, h + 0.5, s * 1.2],
          [1.6, h - 0.75, s * 1.27],
        ],
        44,
      );
      k.form("Handle", new Form().cord(line, 0.1), [cord], { parent: all }, 70);
    }
    k.light("sun", "Sun", [-9, 13, 9], [0, 3, 0], 2.7, "#fff0dc");
    k.soft([10, 9, 8], [0, 5, 0], 2, "#ffe9ea");
    k.view3({ holds: [17, 13.6], to: [0, 5.6, 0], around: 0, above: 7, travel: 14 });
  },
};

const bottle: Mockup = {
  id: "bottle",
  name: "Bottle",
  words: "label wine oil gin drink glass shadow",
  group: "Packaging",
  faces: [print("label", "Label", 1100, 1200)],
  build(k) {
    k.backdrop("#d7cbb2", { back: 7 });
    const glass = k.paint("plastic", "Dark glass", "#16301f", {
      roughness: { v: 0.07 },
      clearcoat: { v: 1 },
      clearcoatRoughness: { v: 0.03 },
    });
    const r = 1.95;
    const body: P2[] = [
      [0, 0.18],
      [1.2, 0.05],
      [1.72, 0],
      [1.9, 0.1],
      [r, 0.35],
      [r, 6.4],
    ];
    for (let i = 1; i <= 14; i++) {
      const t = i / 14;
      body.push([r - (r - 0.62) * smooth(0, 1, t), 6.4 + t * 2.1]);
    }
    body.push(
      [0.6, 10.7],
      [0.72, 10.75],
      [0.74, 11.05],
      [0.62, 11.12],
      [0.5, 11.12],
      [0.48, 10.9],
      [0, 10.9],
    );
    const all = k.group("Bottle", { at: [0.2, 0, 0], turn: [0, 7, 0] });
    k.form("Bottle", new Form().turned(body, 0, 96), [glass], { parent: all }, 50);
    k.form(
      "Label",
      new Form().wrap(1.05, 5.55, () => r + 0.03, 130),
      [k.printed("label", "Label", { roughness: { v: 0.78 } })],
      { parent: all },
    );
    const foil = k.paint("matte", "Capsule", "#a8412b", {
      roughness: { v: 0.42 },
      metalness: { v: 0.35 },
    });
    k.form(
      "Capsule",
      new Form().turned(
        [
          [0.64, 8.7],
          [0.62, 10.68],
          [0.745, 10.74],
          [0.765, 11.08],
          [0.62, 11.17],
          [0, 11.17],
        ],
        0,
        64,
      ),
      [foil],
      { parent: all },
      40,
    );
    const clear = k.paint("glass", "Glass", "#ffffff", { thickness: { v: 0.08 } });
    k.form(
      "Tumbler",
      new Form().turned(
        [
          [0, 0],
          [1.1, 0],
          [1.24, 0.12],
          [1.34, 2.7],
          [1.27, 2.7],
          [1.17, 0.42],
          [0, 0.36],
        ],
        0,
        64,
      ),
      [clear],
      { at: [4.4, 0, 1.3] },
      40,
    );
    const olive = k.paint("plastic", "Olive", "#7d8b3a", { roughness: { v: 0.35 } });
    for (const [x, z] of [
      [-3.9, 1.9],
      [-4.7, 1.1],
      [-3.4, 0.9],
    ] as const)
      k.solid("sphere", "Olive", [1.05, 0.82, 0.82], olive, {
        at: [x, 0.41, z],
        turn: [0, x * 60, 0],
      });
    const from: Vec3 = [-10, 13, 9];
    k.light("sun", "Sun", from, [0, 3, 0], 2.9, "#ffe7c4");
    k.leaves(from, [1, 6, -3], 2);
    k.soft([9, 9, 8], [0, 5, 0], 2.2, "#e8f0ff", [4, 12]);
    k.view3({ holds: [16, 13.4], to: [0.1, 5.6, 0], around: 0, above: 5, travel: 12 });
  },
};

const can: Mockup = {
  id: "can",
  name: "Drinks can",
  words: "beer soda aluminium cold tin",
  group: "Packaging",
  faces: [print("label", "Label", 1500, 1250)],
  build(k) {
    k.backdrop("#2f7f86", { back: 7 });
    const metal = k.paint("steel", "Aluminium", "#d5d8da", { roughness: { v: 0.26 } });
    const label = k.printed("label", "Print", {
      roughness: { v: 0.3 },
      metalness: { v: 0.25 },
      clearcoat: { v: 0.6 },
      clearcoatRoughness: { v: 0.1 },
    });
    const r = 1.9;
    const one = (at: Vec3, turn: Vec3) => {
      const all = k.group("Can", { at, turn });
      k.form(
        "Can",
        new Form().turned(
          [
            [0, 0.35],
            [1.1, 0.22],
            [1.3, 0],
            [1.42, 0],
            [1.55, 0.18],
            [r - 0.01, 0.62],
            [r - 0.01, 6.7],
            [1.62, 7.32],
            [1.62, 7.42],
            [1.68, 7.5],
            [1.6, 7.55],
            [1.52, 7.42],
            [1.45, 7.3],
            [0, 7.3],
          ],
          0,
          96,
        ),
        [metal],
        { parent: all },
        45,
      );
      // The print is whole at the front and goes on behind.
      k.form(
        "Print",
        new Form().wrap(0.66, 6.66, () => r, 217),
        [label],
        { parent: all },
      );
      k.form(
        "Print behind",
        new Form().wrap(0.66, 6.66, () => r, 143),
        [label],
        {
          parent: all,
          turn: [0, 180, 0],
        },
      );
      k.form("Tab", new Form().slab(0.62, 1.15, 0.06, 0.3, 0.02, 8), [metal, metal], {
        parent: all,
        at: [0, 7.37, 0.28],
        turn: [-90, 0, 0],
      });
    };
    one([-1.5, 0, 0.6], [0, 26, 0]);
    one([3.1, 0, -1.6], [0, -40, 0]);
    // Ice that somebody has just tipped out.
    const ice = k.paint("glass", "Ice", "#f4fdff", {
      roughness: { v: 0.08 },
      ior: 1.31,
      thickness: { v: 0.9 },
    });
    const roll = dice(8);
    for (const [x, z] of [
      [2.2, 2.3],
      [3.7, 2.9],
      [4.9, 1.5],
      [-4.8, 2],
      [-5.6, 0.5],
    ] as const)
      k.solid(
        "box",
        "Ice",
        [1.25, 1.1, 1.2],
        ice,
        {
          at: [x, 0.55, z],
          turn: [0, roll(0, 90), 0],
        },
        0.16,
      );
    k.light("sun", "Sun", [-8, 12, 9], [0, 3, 0], 2.8, "#fff4e2");
    k.soft([9, 9, 8], [0, 4, 0], 2.6, "#dff4ff", [4, 12]);
    k.view3({ holds: [16, 11], to: [0, 3.7, 0], around: 0, above: 9, travel: 14 });
  },
};

const cup: Mockup = {
  id: "cup",
  name: "Cup to go",
  words: "coffee tea paper takeaway lid cafe",
  group: "Packaging",
  faces: [print("wrap", "Wrap", 1350, 1200)],
  build(k) {
    k.backdrop("#efe5d6", { back: 7 });
    const radius = (v: number) => 1.42 + v * 0.62;
    const paper = k.paint("matte", "Paper", "#f7f3ea");
    const lid = k.paint("plastic", "Lid", "#26231f", {
      roughness: { v: 0.42 },
      clearcoat: { v: 0.2 },
    });
    const wrap = k.printed("wrap", "Wrap", { roughness: { v: 0.62 } });
    const one = (at: Vec3, turn: Vec3, s: number, face = true) => {
      const all = k.group("Cup", { at, turn, scale: [s, s, s] });
      const high = 5.9;
      k.form(
        "Paper",
        new Form().turned(
          [
            [0, 0.25],
            [1.3, 0.25],
            [1.34, 0],
            [1.41, 0],
            [radius(0), 0.06],
            [radius(1), high],
            [2.12, high + 0.02],
            [2.12, high + 0.16],
            [1.98, high + 0.14],
          ],
          0,
          96,
        ),
        [paper],
        { parent: all },
        40,
      );
      if (face)
        k.form(
          "Wrap",
          new Form().wrap(0.12, high - 0.1, (v) => radius(0.01 + v * 0.973) + 0.03, 170),
          [wrap],
          { parent: all },
        );
      k.form(
        "Lid",
        new Form().turned(
          [
            [2.13, high + 0.02],
            [2.2, high + 0.06],
            [2.2, high + 0.24],
            [2.08, high + 0.3],
            [1.97, high + 0.78],
            [1.9, high + 0.84],
            [1.8, high + 0.82],
            [1.72, high + 0.6],
            [0, high + 0.58],
          ],
          0,
          96,
        ),
        [lid],
        { parent: all },
        35,
      );
      k.form("Sip", new Form().slab(0.52, 0.2, 0.02, 0.1, 0, 6), [paper, paper], {
        parent: all,
        at: [0, high + 0.6, 1.28],
        turn: [-90, 0, 0],
      });
    };
    one([-0.6, 0, 0.4], [0, 6, 0], 1.1);
    one([3.9, 0, -1.9], [0, -22, 0], 0.86);
    const bean = k.paint("plastic", "Coffee bean", "#4a2b19", { roughness: { v: 0.45 } });
    const roll = dice(21);
    for (let i = 0; i < 17; i++)
      k.solid("sphere", "Bean", [0.62, 0.34, 0.42], bean, {
        at: [-5.4 + roll(0, 3.2) - (i % 3) * 0.4, 0.17, 1 + roll(0, 2.4)],
        turn: [0, roll(0, 180), roll(-12, 12)],
      });
    k.window([-10, 12, 9], [0, 3, 0], 2.9, "#ffe9c8", 3, 3.4);
    k.soft([9, 9, 8], [0, 4, 0], 2, "#e8efff");
    k.view3({ holds: [15.6, 10.6], to: [0.2, 3.6, 0], around: 0, above: 11, travel: 12 });
  },
};

const pouch: Mockup = {
  id: "pouch",
  name: "Stand-up pouch",
  words: "coffee bag snack refill packaging foil",
  group: "Packaging",
  faces: [print("front", "Front", 1000, 1420)],
  build(k) {
    k.backdrop("#7c8f5f", { back: 7 });
    const [w, h] = [6.4, 9.1];
    const folds: Crease[] = [
      { from: [-2.8, 1.5], to: [-1.2, 2.9], wide: 0.4, high: 0.1 },
      { from: [2.9, 1.3], to: [1.1, 2.7], wide: 0.45, high: 0.12 },
      { from: [-2.6, 7.3], to: [-0.5, 6.4], wide: 0.35, high: 0.09 },
      { from: [2.7, 7.4], to: [0.9, 6.3], wide: 0.35, high: 0.08 },
      { from: [-0.4, 7.7], to: [0.3, 5.9], wide: 0.4, high: -0.06 },
    ];
    const lift = creased(folds);
    // Full at the bottom, a seam at the top and down both sides.
    const belly = (u: number, y: number) => {
      const t = y / h;
      const across = Math.max(0, 1 - Math.abs(u * 2 - 1) ** 2.6);
      const up =
        0.9 * (1 - smooth(0.3, 0.9, t)) + 0.62 * smooth(0, 0.16, t) * (1 - smooth(0.55, 0.92, t));
      return (0.42 + up) * across ** 0.62;
    };
    const side =
      (s: 1 | -1) =>
      (u: number, v: number): P3 => {
        const y = v * h;
        const x = (u - 0.5) * w * (1 - 0.035 * Math.sin(Math.PI * v)) * s;
        const inner = Math.sin(Math.PI * u) ** 0.4 * (1 - smooth(0.88, 0.93, v));
        return [x, y, s * (belly(u, y) * (1 - smooth(0.82, 0.92, v)) + lift(x, y) * inner + 0.02)];
      };
    const all = k.group("Pouch", { at: [-0.5, 0, 0], turn: [-2, 12, 0] });
    k.form(
      "Pouch",
      new Form().net(44, 60, side(1)).net(44, 60, side(-1), { material: 1 }),
      [
        k.printed("front", "Print", {
          roughness: { v: 0.46 },
          clearcoat: { v: 0.25 },
          clearcoatRoughness: { v: 0.4 },
        }),
        k.paint("matte", "Back", "#e6e0d3", { roughness: { v: 0.5 } }),
      ],
      { parent: all },
      120,
    );
    const wood = k.paint("matte", "Scoop", "#a9753f", { roughness: { v: 0.6 } });
    const scoop = k.group("Scoop", { at: [4.7, 0.78, 1.9], turn: [0, -38, 0] });
    k.form(
      "Bowl",
      new Form().turned(
        [
          [0, -0.75],
          [0.55, -0.68],
          [0.95, -0.35],
          [1.05, 0.1],
          [0.97, 0.1],
          [0.86, -0.28],
          [0.5, -0.56],
          [0, -0.6],
        ],
        0,
        48,
      ),
      [wood],
      { parent: scoop },
      60,
    );
    k.form(
      "Grip",
      new Form().cord(
        through(
          [
            [0.95, 0, 0],
            [2, 0.2, 0],
            [3.4, 0.34, 0],
          ],
          16,
        ),
        0.24,
        0.12,
        0,
        [0, 1, 0],
      ),
      [wood],
      { parent: scoop },
      60,
    );
    const bean = k.paint("plastic", "Coffee bean", "#3f2415", { roughness: { v: 0.45 } });
    const roll = dice(4);
    for (let i = 0; i < 22; i++) {
      const a = roll(0, 6.28);
      const far = roll(0, 1) ** 0.5;
      const inBowl = i < 9;
      k.solid("sphere", "Bean", [0.58, 0.32, 0.4], bean, {
        at: inBowl
          ? [4.7 + Math.cos(a) * far * 0.55, 0.62 + roll(0, 0.22), 1.9 + Math.sin(a) * far * 0.55]
          : [2.7 + roll(0, 4.4), 0.16, 2.6 + roll(0, 1.8)],
        turn: [roll(-20, 20), roll(0, 180), roll(-20, 20)],
      });
    }
    k.light("sun", "Sun", [-9, 12, 9], [0, 3, 0], 2.8, "#fff0d4");
    k.soft([9, 9, 7], [0, 4, 0], 2.2, "#e9f2e2");
    k.view3({ holds: [16, 11.6], to: [0.5, 4.4, 0], around: 0, above: 10, travel: 14 });
  },
};

// ── worn and carried ────────────────────────────────────────────────────────

/** Cloth of a T-shirt: its body, two sleeves and the ribbed collar, hung on a rail. */
const shirt: Mockup = {
  id: "shirt",
  name: "T-shirt",
  words: "tshirt clothing fashion merch hanger cotton",
  group: "Goods",
  faces: [{ ...print("chest", "Chest", 1200, 1400), cloth: "#f1ede4" }],
  build(k) {
    k.wall("#d5d0c6", -1.5);
    const cotton = k.paint("matte", "Cotton", "#f1ede4", { roughness: { v: 0.97 } });
    const rib = k.paint("matte", "Collar", "#e6e1d6", { roughness: { v: 0.97 } });
    const lift = creased([
      { from: [-3.1, 9.6], to: [-1.5, 5.6], wide: 0.5, high: 0.2 },
      { from: [3.2, 9.5], to: [1.7, 5], wide: 0.55, high: 0.22 },
      { from: [-2.2, 4.4], to: [-2.7, 0.3], wide: 0.6, high: 0.22 },
      { from: [0.5, 3.6], to: [0.1, 0.2], wide: 0.7, high: 0.18 },
      { from: [2.6, 4.2], to: [2.9, 0.1], wide: 0.5, high: 0.24 },
      { from: [-0.9, 2.6], to: [-1.1, 0.1], wide: 0.45, high: -0.14 },
    ]);
    const half = (y: number) =>
      3.75 - 0.22 * Math.sin((y / 10.6) * Math.PI) + 0.12 * (1 - y / 10.6);
    // The upper edge: from the shoulder up to the neck, and the opening that dips between.
    const top = (x: number) => {
      const a = Math.abs(x);
      const shoulder = 11.55 - 0.34 * Math.max(0, a - 1.35) - 0.5 * Math.max(0, a - 3) ** 2;
      return a < 1.35 ? 11.5 - 1.25 * Math.sqrt(Math.max(0, 1 - (a / 1.35) ** 2)) : shoulder;
    };
    // Behind, the neck is cut much less deep.
    const nape = (x: number) =>
      Math.abs(x) < 1.35 ? 11.5 - 0.28 * Math.sqrt(1 - (x / 1.35) ** 2) : top(x) - 0.02;
    const cloth = (x: number, y: number) =>
      0.34 * Math.sqrt(Math.max(0, 1 - (x / (half(y) + 0.02)) ** 4)) +
      lift(x, y) * Math.max(0, 1 - (Math.abs(x) / half(y)) ** 6);
    const body =
      (s: 1 | -1) =>
      (u: number, v: number): P3 => {
        const wide = half(v * 10.6);
        const x = (u - 0.5) * 2 * wide * s;
        const y = v * (s > 0 ? top(x) : nape(x));
        return [x, y, s > 0 ? cloth(x, y) : -0.05];
      };
    const sleeve = (s: 1 | -1) => {
      const at =
        (f: 1 | -1) =>
        (u: number, v: number): P3 => {
          // u runs along the arm, v from the armpit to the shoulder.
          const t = f > 0 === s > 0 ? u : 1 - u;
          const inner: P2 = [3.66 - 0.1 * v, 7.55 + v * 2.95];
          const outer: P2 = [5.55 + 0.55 * v, 6.25 + v * 2.55];
          const x = inner[0] + (outer[0] - inner[0]) * t;
          const y = inner[1] + (outer[1] - inner[1]) * t;
          const round = Math.sqrt(Math.max(0, 1 - (v * 2 - 1) ** 2));
          const fold = 0.12 * Math.sin(t * 7 + v * 5) * round * (1 - t * 0.5);
          return [s * x, y, f > 0 ? 0.05 + 0.42 * round + fold : -0.05 - 0.12 * round];
        };
      return new Form().net(20, 16, at(1)).net(20, 16, at(-1));
    };
    const hang = k.group("Shirt", { at: [0, 0, 0] });
    k.form(
      "Body",
      new Form().net(64, 64, body(1)).net(32, 32, body(-1)),
      [cotton],
      { parent: hang },
      180,
    );
    for (const s of [1, -1] as const) k.form("Sleeve", sleeve(s), [cotton], { parent: hang }, 180);
    k.form(
      "Print",
      new Form().net(40, 46, (u, v) => {
        const [x, y] = [(u - 0.5) * 4.4, 4.05 + v * 5.13];
        return [x, y, cloth(x, y) + 0.02];
      }),
      [k.printed("chest", "Print", { roughness: { v: 0.95 } })],
      { parent: hang, more: { castShadow: false } },
      180,
    );
    const collar = Array.from({ length: 33 }, (_, i): P3 => {
      const x = -1.35 + (i / 32) * 2.7;
      return [x, top(x) + 0.05, 0.36 - 0.1 * (Math.abs(x) / 1.35) ** 2];
    });
    k.form("Collar", new Form().cord(collar, 0.2, 0.09), [rib], { parent: hang }, 180);
    k.form(
      "Neck",
      new Form().cord(
        [
          [-1.35, 11.5, 0.1],
          [-0.6, 11.66, 0],
          [0, 11.7, -0.03],
          [0.6, 11.66, 0],
          [1.35, 11.5, 0.1],
        ],
        0.2,
        0.09,
      ),
      [rib],
      { parent: hang },
      180,
    );
    const wood = k.paint("matte", "Hanger", "#9c6b3e", { roughness: { v: 0.5 } });
    const steel = k.paint("steel", "Hook", "#b9bcc0");
    k.form(
      "Hanger",
      new Form().cord(
        through(
          [
            [-3.4, 10.7, 0.08],
            [-1.7, 11.32, 0.08],
            [0, 11.95, 0.08],
            [1.7, 11.32, 0.08],
            [3.4, 10.7, 0.08],
          ],
          40,
        ),
        0.2,
        0.12,
      ),
      [wood],
      {},
      60,
    );
    k.form(
      "Hook",
      new Form().cord(
        through(
          [
            [0, 11.9, 0.08],
            [0, 12.7, 0.08],
            [0.42, 13.1, 0.08],
            [0.34, 13.75, 0.08],
            [-0.2, 13.86, 0.08],
            [-0.5, 13.5, 0.08],
          ],
          36,
        ),
        0.06,
      ),
      [steel],
      {},
      80,
    );
    k.solid("cylinder", "Rail", [0.3, 40, 0.3], steel, { at: [0, 13.62, 0.08], turn: [0, 0, 90] });
    k.light("sun", "Sun", [-10, 17, 13], [0, 7, 0], 2.5, "#fff0da");
    k.soft([10, 10, 11], [0, 7, 0], 1.8, "#e6edff", [9, 9]);
    k.view3({ holds: [17, 15], to: [0, 7.1, 0], around: -5, above: 2, travel: 10 });
  },
};

const tote: Mockup = {
  id: "tote",
  name: "Tote bag",
  words: "cotton canvas bag shopper merch hook",
  group: "Goods",
  faces: [{ ...print("front", "Front", 1100, 1200), cloth: "#efe7d6" }],
  build(k) {
    k.wall("#93a7a0", -0.6);
    const board = k.paint("matte", "Rail", "#c08a54", { roughness: { v: 0.55 } });
    k.solid("box", "Rail", [16, 0.95, 0.4], board, { at: [0.4, 13.4, -0.4] }, 0.05);
    for (const x of [-4.8, 0, 4.8])
      k.solid(
        "cylinder",
        "Peg",
        [0.5, 1.4, 0.5],
        board,
        { at: [x, 13.4, 0.4], turn: [90, 0, 0] },
        0.08,
      );
    const canvas = k.paint("matte", "Canvas", "#efe7d6", { roughness: { v: 0.98 } });
    const [w, h] = [8, 8.7];
    const lift = creased([
      { from: [-2.1, 8.6], to: [-2.9, 4.6], wide: 0.5, high: 0.26 },
      { from: [2.1, 8.6], to: [2.8, 4.2], wide: 0.55, high: 0.28 },
      { from: [-1.7, 8.2], to: [0.3, 5.7], wide: 0.45, high: 0.13 },
      { from: [1.6, 8.1], to: [-0.2, 6.2], wide: 0.45, high: 0.12 },
      { from: [-3.6, 1.8], to: [-1.4, 0.5], wide: 0.6, high: 0.18 },
      { from: [3.7, 2.2], to: [1.7, 0.4], wide: 0.6, high: 0.2 },
    ]);
    const cloth = (x: number, y: number) =>
      0.62 *
        Math.sqrt(Math.max(0, 1 - (x / (w / 2 + 0.05)) ** 4)) *
        (0.35 + 0.65 * smooth(0, 0.3, y / h)) *
        (1 - 0.35 * smooth(0.7, 1, y / h)) +
      lift(x, y) * Math.max(0, 1 - (Math.abs(x) / (w / 2)) ** 6);
    // Two straps pull the upper edge up; between them it sags.
    const top = (x: number) =>
      h - 0.26 * Math.cos((x / 2.1) * Math.PI * 0.5) ** 2 - 0.16 * smooth(2.2, 4, Math.abs(x));
    const side =
      (s: 1 | -1) =>
      (u: number, v: number): P3 => {
        const x = (u - 0.5) * w * (1 - 0.05 * smooth(0.5, 1, v)) * s;
        const y = v * top(x);
        return [x, y, s > 0 ? cloth(x, y) : -0.04];
      };
    const bagGroup = k.group("Tote", { at: [0, 0.8, 0], turn: [0, 0, -1.4] });
    k.form(
      "Canvas",
      new Form().net(64, 56, side(1)).net(24, 24, side(-1)),
      [canvas],
      { parent: bagGroup },
      180,
    );
    k.form(
      "Print",
      new Form().net(44, 48, (u, v) => {
        const [x, y] = [(u - 0.5) * 5.2, 1.15 + v * 5.67];
        return [x, y, cloth(x, y) + 0.02];
      }),
      [k.printed("front", "Print", { roughness: { v: 0.96 } })],
      { parent: bagGroup, more: { castShadow: false } },
      180,
    );
    for (const [z, up] of [
      [0.42, 0],
      [-0.02, 0.16],
    ] as const)
      k.form(
        "Strap",
        new Form().cord(
          through(
            [
              [-2.1, h - 1.1, z + 0.12],
              [-2.05, h - 0.1, z + 0.06],
              [-1.5, h + 1.9, 0.34],
              [-0.36, h + 3.86 + up, 0.6],
              [0, h + 4.06 + up, 0.6],
              [0.36, h + 3.86 + up, 0.6],
              [1.5, h + 1.9, 0.34],
              [2.05, h - 0.1, z + 0.06],
              [2.1, h - 1.1, z + 0.12],
            ],
            60,
          ),
          0.3,
          0.05,
        ),
        [canvas],
        { parent: bagGroup },
        60,
      );
    k.light("sun", "Sun", [-10, 17, 12], [0, 6, 0], 2.6, "#fff0d8");
    k.soft([10, 9, 11], [0, 6, 0], 1.8, "#e6f0ff", [9, 9]);
    k.view3({ holds: [17, 15.4], to: [0.2, 7.1, 0], around: 5, above: 2, travel: -12 });
  },
};

const pass: Mockup = {
  id: "pass",
  name: "Badge on a ribbon",
  words: "name lanyard conference event ticket id pass",
  group: "Goods",
  faces: [print("badge", "Badge", 900, 1260)],
  build(k) {
    k.wall("#f0c94d", -0.9);
    const [w, h] = [5.8, 8.12];
    const swing = {
      v: [0, 0, 3] as Vec3,
      keys: Array.from({ length: 13 }, (_, i) => ({
        t: i / 2,
        v: [
          0,
          Math.sin((i / 12) * Math.PI * 2) * 9 + 7,
          Math.cos((i / 12) * Math.PI * 2) * 2.2,
        ] as Vec3,
      })),
    };
    const hang = k.group("Badge", { at: [0, 11, 0.4], turn: swing });
    const card = k.paint("matte", "Card", "#f5f2ec");
    k.form(
      "Badge",
      new Form().slab(w, h, 0.07, 0.28, 0.02, 8),
      [k.printed("badge", "Print", { roughness: { v: 0.4 } }), card],
      { parent: hang, at: [0, -6.1, 0] },
    );
    const steel = k.paint("steel", "Clip", "#c3c7cb", { roughness: { v: 0.24 } });
    const dark = k.paint("matte", "Ribbon", "#22314a", { roughness: { v: 0.85 } });
    k.solid(
      "box",
      "Slot",
      [1.3, 0.2, 0.09],
      k.paint("matte", "Slot", "#5b5650"),
      {
        parent: hang,
        at: [0, -2.42, 0],
      },
      0.04,
    );
    const loop = Array.from({ length: 25 }, (_, i): P3 => {
      const a = (i / 24) * Math.PI * 2;
      return [Math.sin(a) * 0.36, -2 + Math.cos(a) * 0.52, Math.sin(a * 0.5) * 0.02];
    });
    k.form("Ring", new Form().cord(loop, 0.07), [steel], { parent: hang }, 80);
    k.solid("box", "Clip", [0.62, 0.95, 0.26], steel, { parent: hang, at: [0, -1.12, 0] }, 0.08);
    for (const s of [1, -1])
      k.form(
        "Ribbon",
        new Form().cord(
          through(
            [
              [s * 0.04, -0.72, s * 0.05],
              [s * 0.5, 2.2, s * 0.06],
              [s * 1.7, 6.4, s * 0.1],
              [s * 2.6, 10, s * 0.1],
            ],
            30,
          ),
          0.44,
          0.03,
        ),
        [dark],
        { parent: hang },
        60,
      );
    k.light("sun", "Sun", [-9, 15, 13], [0, 6, 0], 2.6, "#fff4dc");
    k.soft([10, 9, 10], [0, 6, 0], 1.8, "#eef3ff");
    k.view3({ holds: [15, 12.4], to: [0, 6.6, 0], around: 0, above: 1, travel: 8, lens: 70 });
  },
};

export const PACKAGING: readonly Mockup[] = [carton, bag, bottle, can, cup, pouch];
export const GOODS: readonly Mockup[] = [shirt, tote, pass];
