/**
 * The flat shapes of boxes and labels. Sizes are millimetres.
 *
 * A crease takes up the thickness of the board: two walls that stand 100 mm apart inside are
 * creased 100 mm plus one thickness apart, and measure 100 mm plus two thicknesses outside.
 */
import { type Corner, type Line, rect } from "./shape.ts";

export interface Panel {
  id: string;
  /** Unique in the net: frames for artwork are found by it. */
  name: string;
  outline: Corner[];
  holes?: Corner[][];
  /** The panel it hangs on, and the crease between them. */
  parent?: string;
  hinge?: Line;
  /** Degrees it is folded back, away from the printed side. */
  angle?: number;
  /** Its turn when the box is folded up. */
  stage: number;
  /** `face` can be seen when the box is closed and takes artwork. It is a rectangle. */
  use: "face" | "flap" | "glue";
  /** Rolled into a tube with this radius instead of lying flat. */
  roll?: number;
}

/** Two edges that lie on each other once everything is folded. */
export interface Seam {
  a: { panel: string; edge: Line };
  b: { panel: string; edge: Line };
}

export interface Net {
  panels: Panel[];
  seams: Seam[];
}

export interface Size {
  key: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
}
export type Values = Record<string, number | string>;
export interface Choice {
  key: string;
  label: string;
  value: string;
  options: [string, string][];
}

export interface Kind {
  id: string;
  label: string;
  sizes: Size[];
  choices: Choice[];
  presets: { label: string; values: Values }[];
  build(v: { size: (key: string) => number; choice: (key: string) => string; t: number }): Net;
}

const size = (
  key: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step = 1,
): Size => ({
  key,
  label,
  value,
  min,
  max,
  step,
});
const LENGTH = (v: number) => size("length", "Length", v, 10, 1500);
const WIDTH = (v: number) => size("width", "Width", v, 5, 1500);
const HEIGHT = (v: number) => size("height", "Height", v, 5, 1500);
export const BOARD = size("board", "Board", 0.5, 0.1, 8, 0.1);
export const BLEED = size("bleed", "Bleed", 3, 0, 20, 0.5);
const MEASURE: Choice = {
  key: "measure",
  label: "Sizes are",
  value: "inside",
  options: [
    ["inside", "Inside"],
    ["outside", "Outside"],
    ["crease", "Crease to crease"],
  ],
};

type Build = Parameters<Kind["build"]>[0];
/** Distance between two creases for a size as it was asked for. */
const creased = ({ size, choice, t }: Build) => {
  const more = { inside: t, outside: -t, crease: 0 }[choice("measure")] ?? t;
  return (key: string) => Math.max(1, size(key) + more);
};
const across = (x: number, y: number, w: number): Line => [
  [x, y],
  [x + w, y],
];
const down = (x: number, y: number, h: number): Line => [
  [x, y],
  [x, y + h],
];
const face = (id: string, name: string, x: number, y: number, w: number, h: number, stage = 0) => ({
  id,
  name,
  outline: rect(x, y, w, h),
  use: "face" as const,
  stage,
});
/** Flaps go a little further than square, so that they lie inside the panel they meet. */
const INSIDE = 92;

const tuck: Kind = {
  id: "tuck",
  label: "Tuck end",
  sizes: [
    LENGTH(80),
    WIDTH(40),
    HEIGHT(120),
    size("glue", "Glue flap", 14, 5, 60),
    size("tuck", "Tuck flap", 16, 5, 80),
  ],
  choices: [
    MEASURE,
    {
      key: "style",
      label: "Lids",
      value: "reverse",
      options: [
        ["reverse", "Reverse tuck"],
        ["straight", "Straight tuck"],
      ],
    },
  ],
  presets: [
    { label: "Soap 90 × 60 × 30", values: { length: 90, width: 30, height: 60 } },
    { label: "Cosmetics 45 × 45 × 130", values: { length: 45, width: 45, height: 130 } },
    { label: "Tea 75 × 65 × 130", values: { length: 75, width: 65, height: 130 } },
    { label: "Cereal 190 × 60 × 280", values: { length: 190, width: 60, height: 280 } },
  ],
  build(v) {
    const { t } = v;
    const at = creased(v);
    const [l, w] = [at("length"), at("width")];
    // The lids lie on the dust flaps, which takes one thickness more at both ends together.
    const h = at("height") + (v.choice("measure") === "inside" ? t : 0);
    const g = Math.min(v.size("glue"), l - 1);
    const lip = Math.min(v.size("tuck"), h * 0.45);
    // The last side goes over the glue flap and stops short of the front.
    const last = Math.max(1, w - t);
    const top = w + lip;
    const bottom = top + h;
    const x = { front: g, right: g + l, back: g + l + w, left: g + 2 * l + w };
    const slope = Math.min(g * 0.3, h / 4);
    const panels: Panel[] = [
      face("front", "Front", x.front, top, l, h),
      {
        id: "glue",
        name: "Glue flap",
        use: "glue",
        outline: [
          [0, top + slope],
          [g, top],
          [g, bottom],
          [0, bottom - slope],
        ],
        parent: "front",
        hinge: down(g, top, h),
        angle: INSIDE,
        stage: 0,
      },
      {
        ...face("right", "Right side", x.right, top, w, h),
        parent: "front",
        hinge: down(x.right, top, h),
      },
      {
        ...face("back", "Back", x.back, top, l, h, 1),
        parent: "right",
        hinge: down(x.back, top, h),
      },
      {
        ...face("left", "Left side", x.left, top, last, h, 2),
        parent: "back",
        hinge: down(x.left, top, h),
      },
    ];
    const dust = (side: "right" | "left", up: boolean) => {
      const wide = side === "left" ? last : w;
      const long = Math.max(2, Math.min(l / 2 - 1, w * 0.75, 45));
      const s = Math.min(Math.max(1.5 * t, long * 0.14), wide / 4);
      const y = up ? top : bottom;
      const end = up ? y - long : y + long;
      const x0 = x[side];
      panels.push({
        id: `${side}-${up ? "top" : "bottom"}`,
        name: `${side === "left" ? "Left" : "Right"} dust flap ${up ? "above" : "below"}`,
        use: "flap",
        outline: [
          [x0, y],
          [x0 + s, end, 3],
          [x0 + wide - s, end, 3],
          [x0 + wide, y],
        ],
        parent: side,
        hinge: across(x0, y, wide),
        angle: INSIDE,
        stage: 3,
      });
    };
    const lid = (on: "front" | "back", up: boolean) => {
      const y = up ? top - w : bottom;
      const name = up ? "Top" : "Bottom";
      const id = name.toLowerCase();
      const inset = Math.min(Math.max(t, 0.5), l / 10);
      const edge = up ? top - w : bottom + w;
      panels.push(
        {
          ...face(id, name, x[on], y, l, w, 4),
          parent: on,
          hinge: across(x[on], up ? top : bottom, l),
        },
        {
          id: `${id}-tuck`,
          name: `${name} tuck flap`,
          use: "flap",
          outline: up
            ? [
                [x[on] + inset, edge],
                [x[on] + inset, edge - lip, lip * 0.7],
                [x[on] + l - inset, edge - lip, lip * 0.7],
                [x[on] + l - inset, edge],
              ]
            : [
                [x[on] + inset, edge],
                [x[on] + l - inset, edge],
                [x[on] + l - inset, edge + lip, lip * 0.7],
                [x[on] + inset, edge + lip, lip * 0.7],
              ],
          parent: id,
          hinge: across(x[on] + inset, edge, l - 2 * inset),
          angle: INSIDE + 1,
          stage: 5,
        },
      );
      const other = on === "front" ? "back" : "front";
      seams.push({
        a: { panel: id, edge: across(x[on], edge, l) },
        b: { panel: other, edge: across(x[other], up ? top : bottom, l) },
      });
      seams.push({
        a: { panel: id, edge: down(on === "back" ? x.back : x.right, y, w) },
        b: { panel: "right", edge: across(x.right, up ? top : bottom, w) },
      });
    };
    const seams: Seam[] = [
      {
        a: { panel: "left", edge: down(x.left + last, top, h) },
        b: { panel: "front", edge: down(x.front, top, h) },
      },
    ];
    for (const up of [true, false]) for (const side of ["right", "left"] as const) dust(side, up);
    lid("back", true);
    lid(v.choice("style") === "straight" ? "back" : "front", false);
    return { panels, seams };
  },
};

const mailer: Kind = {
  id: "mailer",
  label: "Mailer",
  sizes: [LENGTH(240), WIDTH(170), HEIGHT(60)],
  choices: [MEASURE],
  presets: [
    {
      label: "Small parcel 200 × 140 × 50",
      values: { length: 200, width: 140, height: 50, board: 1.5 },
    },
    { label: "Book 230 × 165 × 30", values: { length: 230, width: 165, height: 30, board: 1.5 } },
    { label: "Shoes 330 × 200 × 120", values: { length: 330, width: 200, height: 120, board: 3 } },
  ],
  build(v) {
    const { t } = v;
    const at = creased(v);
    const [l, w, h] = [at("length"), at("width"), at("height")];
    // Between the outer and the inner side wall stand the corner flaps.
    const rim = Math.max(2 * t, 1);
    const inner = Math.max(2, h - t);
    const tab = Math.max(t, 1);
    const lip = Math.max(3, h - t);
    const corner = Math.max(3, Math.min(h, w / 2 - 2));
    const x0 = Math.max(inner + tab + rim + h, corner);
    const y = { lid: lip, back: lip + w, base: lip + w + h, front: lip + 2 * w + h };
    const [x1, bottom] = [x0 + l, y.front + h];
    const tabs = [0.3, 0.7].map((c) => ({ from: y.base + w * c - w * 0.08, long: w * 0.16 }));
    const lip2 = Math.min(rim + t + 0.5, l / 6);
    const panels: Panel[] = [
      {
        ...face("base", "Bottom", x0, y.base, l, w),
        holes: [x0 + rim - t / 2 - 0.25, x1 - rim - t / 2 - 0.25].flatMap((x) =>
          tabs.map((s) => rect(x, s.from - 0.5, t + 0.5, s.long + 1)),
        ),
      },
      {
        ...face("front", "Front", x0, y.front, l, h),
        parent: "base",
        hinge: across(x0, y.front, l),
      },
      { ...face("back", "Back", x0, y.back, l, h), parent: "base", hinge: across(x0, y.base, l) },
      { ...face("lid", "Lid", x0, y.lid, l, w, 5), parent: "back", hinge: across(x0, y.back, l) },
      {
        id: "lid-tuck",
        name: "Lid tuck flap",
        use: "flap",
        outline: [
          [x0 + lip2, y.lid],
          [x0 + lip2, y.lid - lip, lip * 0.3],
          [x1 - lip2, y.lid - lip, lip * 0.3],
          [x1 - lip2, y.lid],
        ],
        parent: "lid",
        hinge: across(x0 + lip2, y.lid, l - 2 * lip2),
        angle: INSIDE,
        stage: 6,
      },
    ];
    for (const wall of ["front", "back"] as const) {
      for (const left of [true, false]) {
        const [x, out] = left ? [x0, -1] : [x1, 1];
        const s = Math.min(corner * 0.12, h * 0.15);
        const [a, b] = [y[wall], y[wall] + h];
        panels.push({
          id: `${wall}-${left ? "left" : "right"}`,
          name: `${wall === "front" ? "Front" : "Back"} corner flap ${left ? "left" : "right"}`,
          use: "flap",
          outline: [
            [x, a],
            [x + out * corner, a + s, 2],
            [x + out * corner, b - s, 2],
            [x, b],
          ],
          parent: wall,
          hinge: down(x, a, h),
          angle: INSIDE - 1,
          stage: 1,
        });
      }
    }
    const seams: Seam[] = [
      {
        a: { panel: "lid", edge: across(x0, y.lid, l) },
        b: { panel: "front", edge: across(x0, bottom, l) },
      },
    ];
    for (const left of [true, false]) {
      const [x, out] = left ? [x0, -1] : [x1, 1];
      const side = left ? "left" : "right";
      const label = left ? "Left" : "Right";
      const [wall, edge, end] = [x + out * h, x + out * (h + rim), x + out * (h + rim + inner)];
      const gap = Math.min(t, w / 20);
      const box = (a: number, b: number) => rect(Math.min(a, b), y.base, Math.abs(b - a), w);
      const teeth = tabs.flatMap((s): Corner[] => [
        [end, s.from],
        [end + out * tab, s.from],
        [end + out * tab, s.from + s.long],
        [end, s.from + s.long],
      ]);
      panels.push(
        {
          id: side,
          name: `${label} side`,
          outline: box(x, wall),
          use: "face",
          parent: "base",
          hinge: down(x, y.base, w),
          stage: 2,
        },
        {
          id: `${side}-rim`,
          name: `${label} rim`,
          outline: box(wall, edge),
          use: "flap",
          parent: side,
          hinge: down(wall, y.base, w),
          stage: 3,
        },
        {
          id: `${side}-inner`,
          name: `${label} inner side`,
          use: "flap",
          outline: [
            [edge, y.base + gap],
            [end, y.base + gap],
            ...teeth,
            [end, y.base + w - gap],
            [edge, y.base + w - gap],
          ],
          parent: `${side}-rim`,
          hinge: down(edge, y.base + gap, w - 2 * gap),
          stage: 4,
        },
      );
      seams.push(
        {
          a: { panel: side, edge: across(Math.min(x, wall), y.front, h) },
          b: { panel: "front", edge: down(x, y.front, h) },
        },
        {
          a: { panel: side, edge: across(Math.min(x, wall), y.base, h) },
          b: { panel: "back", edge: down(x, y.back, h) },
        },
        {
          a: { panel: "lid", edge: down(x, y.lid, w) },
          b: { panel: side, edge: down(wall, y.base, w) },
        },
      );
    }
    return { panels, seams };
  },
};

const sleeve: Kind = {
  id: "sleeve",
  label: "Sleeve",
  sizes: [LENGTH(120), WIDTH(30), HEIGHT(180), size("glue", "Glue flap", 15, 5, 60)],
  choices: [MEASURE],
  presets: [
    { label: "Chocolate 80 × 12 × 160", values: { length: 80, width: 12, height: 160 } },
    { label: "Ready meal 180 × 40 × 130", values: { length: 180, width: 40, height: 130 } },
  ],
  build(v) {
    const { t } = v;
    const at = creased(v);
    const [l, w, h] = [at("length"), at("width"), v.size("height")];
    const g = Math.min(v.size("glue"), l - 1);
    const last = Math.max(1, w - t);
    const slope = Math.min(g * 0.25, h / 4);
    const x = [g, g + l, g + l + w, g + 2 * l + w] as const;
    return {
      panels: [
        face("front", "Front", x[0], 0, l, h),
        {
          id: "glue",
          name: "Glue flap",
          use: "glue",
          outline: [
            [0, slope],
            [g, 0],
            [g, h],
            [0, h - slope],
          ],
          parent: "front",
          hinge: down(g, 0, h),
          angle: INSIDE,
          stage: 0,
        },
        { ...face("right", "Right side", x[1], 0, w, h), parent: "front", hinge: down(x[1], 0, h) },
        { ...face("back", "Back", x[2], 0, l, h, 1), parent: "right", hinge: down(x[2], 0, h) },
        {
          ...face("left", "Left side", x[3], 0, last, h, 2),
          parent: "back",
          hinge: down(x[3], 0, h),
        },
      ],
      seams: [
        {
          a: { panel: "left", edge: down(x[3] + last, 0, h) },
          b: { panel: "front", edge: down(x[0], 0, h) },
        },
      ],
    };
  },
};

const tray: Kind = {
  id: "tray",
  label: "Tray",
  sizes: [LENGTH(200), WIDTH(140), HEIGHT(40), size("glue", "Glue flap", 20, 5, 100)],
  choices: [MEASURE],
  presets: [
    {
      label: "Lid of a gift box 150 × 150 × 30",
      values: { length: 150, width: 150, height: 30, board: 1 },
    },
    { label: "Bakery 260 × 180 × 45", values: { length: 260, width: 180, height: 45 } },
  ],
  build(v) {
    const at = creased(v);
    const [l, w, h] = [at("length"), at("width"), at("height")];
    const g = Math.min(v.size("glue"), w / 2 - 1);
    const wall = Math.max(h, g);
    const [x0, x1, y0, y1] = [wall, wall + l, h, h + w];
    const panels: Panel[] = [
      face("base", "Bottom", x0, y0, l, w),
      { ...face("back", "Back", x0, 0, l, h), parent: "base", hinge: across(x0, y0, l) },
      { ...face("front", "Front", x0, y1, l, h), parent: "base", hinge: across(x0, y1, l) },
      { ...face("left", "Left side", x0 - h, y0, h, w, 2), parent: "base", hinge: down(x0, y0, w) },
      { ...face("right", "Right side", x1, y0, h, w, 2), parent: "base", hinge: down(x1, y0, w) },
    ];
    const seams: Seam[] = [];
    for (const back of [true, false]) {
      for (const left of [true, false]) {
        const [x, out] = left ? [x0, -1] : [x1, 1];
        const top = back ? 0 : y1;
        const s = Math.min(g * 0.25, h * 0.2);
        const on = back ? "back" : "front";
        const side = left ? "left" : "right";
        panels.push({
          id: `${on}-${side}`,
          name: `${back ? "Back" : "Front"} glue flap ${side}`,
          use: "glue",
          outline: [
            [x, top],
            [x + out * g, top + s],
            [x + out * g, top + h - s],
            [x, top + h],
          ],
          parent: on,
          hinge: down(x, top, h),
          angle: INSIDE,
          stage: 1,
        });
        seams.push({
          a: { panel: side, edge: across(left ? x0 - h : x1, back ? y0 : y1, h) },
          b: { panel: on, edge: down(x, top, h) },
        });
      }
    }
    return { panels, seams };
  },
};

const label: Kind = {
  id: "label",
  label: "Label",
  sizes: [
    size("length", "Width", 90, 5, 1000),
    size("height", "Height", 60, 5, 1000),
    size("radius", "Corners", 3, 0, 500, 0.5),
  ],
  choices: [],
  presets: [
    { label: "Round 70", values: { length: 70, height: 70, radius: 35 } },
    { label: "Address 89 × 36", values: { length: 89, height: 36, radius: 2 } },
    { label: "Bottle front 90 × 120", values: { length: 90, height: 120, radius: 3 } },
  ],
  build({ size }) {
    const outline = rect(0, 0, size("length"), size("height"), size("radius"));
    return { panels: [{ ...face("front", "Front", 0, 0, 1, 1), outline }], seams: [] };
  },
};

const wrap: Kind = {
  id: "wrap",
  label: "Wrap label",
  sizes: [
    size("diameter", "Diameter", 66, 10, 600, 0.5),
    size("height", "Height", 92, 5, 1000),
    size("glue", "Overlap", 8, 0, 60),
  ],
  choices: [],
  presets: [
    { label: "Can 330 ml 66 × 92", values: { diameter: 66, height: 92, glue: 8 } },
    { label: "Wine 75 × 90", values: { diameter: 75, height: 90, glue: 8 } },
    { label: "Jar 70 × 50", values: { diameter: 70, height: 50, glue: 8 } },
  ],
  build({ size, t }) {
    // The paper is measured in the middle of its thickness, just outside the can.
    const around = Math.PI * (size("diameter") + t);
    const [h, g] = [size("height"), size("glue")];
    const panels: Panel[] = [
      { ...face("front", "Front", g, 0, around, h), roll: around / (2 * Math.PI) },
    ];
    if (g > 0) {
      panels.push({
        id: "glue",
        name: "Overlap",
        use: "glue",
        outline: rect(0, 0, g, h),
        parent: "front",
        hinge: down(g, 0, h),
        angle: 0,
        stage: 0,
      });
    }
    return {
      panels,
      seams: [
        {
          a: { panel: "front", edge: down(g, 0, h) },
          b: { panel: "front", edge: down(g + around, 0, h) },
        },
      ],
    };
  },
};

export const KINDS: readonly Kind[] = [tuck, mailer, sleeve, tray, label, wrap];
export const kindOf = (id: string) => KINDS.find((k) => k.id === id);
