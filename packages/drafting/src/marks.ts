/**
 * What a drawing looks like, as lines, filled shapes and words: the one description that the screen,
 * the artwork on the page and the DXF file are all made from. Positions are millimetres of the
 * drawing; line widths and letters are millimetres of paper.
 */
import type { DraftAnchor, DraftEntity, Drafting, DraftLayer, DraftSheet } from "@rune/document";
import {
  type ArcSeg,
  add,
  angleOf,
  type Box,
  cross,
  deg,
  dist,
  dot,
  flatten,
  isFull,
  joinBoxes,
  left,
  lerp,
  mul,
  type P,
  polar,
  segBox,
  segLength,
  sub,
  TAU,
  turn,
  unit,
} from "./geom.ts";
import { hatchLines, PATTERNS } from "./hatch.ts";
import { LINE_STEP, letter } from "./letters.ts";
import {
  anchorAt,
  areaOf,
  boxOf,
  type Entities,
  isClosed,
  lengthOf,
  type Of,
  piecesOf,
  sideOf,
} from "./model.ts";
import type { Path } from "./offset.ts";
import { type Region, regionArea, regionOf } from "./region.ts";
import { formatAngle, formatArea, formatLength } from "./units.ts";

export type Mark =
  /** `thin` lines are half as wide, for dimensions and hatches; only plain ones follow the layer's dashes. */
  | { k: "stroke"; paths: Path[]; thin?: true }
  | { k: "fill"; region: Region }
  | {
      k: "text";
      at: P;
      text: string;
      height: number;
      angle: number;
      align: "left" | "centre" | "right";
    };

export interface Picture {
  marks: Mark[];
  /** The measured value of a dimension: millimetres, square millimetres or degrees. */
  value?: number;
  /** What it says. */
  label?: string;
  /** Nothing can be drawn: what it was made for is open or gone. */
  lost?: true;
}
const LOST: Picture = { marks: [], lost: true };

const line = (a: P, b: P): Path => ({ segs: [{ k: "l", a, b }], closed: false });
const poly = (points: P[]): Region => [
  points.map((a, i) => ({ k: "l", a, b: points[(i + 1) % points.length] as P })),
];
/** Turned so that it can be read from below or from the right. */
const readable = (degrees: number): number => {
  const a = ((degrees % 360) + 360) % 360;
  return a > 90 + 1e-6 && a <= 270 + 1e-6 ? a - 180 : a > 270 ? a - 360 : a;
};
const label = (own: string | undefined, value: string): string =>
  own?.trim() ? own.replaceAll("<>", value) : value;

/** The end of a dimension line at `tip`, coming from the direction `d` points away to. */
function endMark(sheet: DraftSheet, tip: P, d: P): Mark {
  const size = sheet.textHeight * sheet.scale;
  if (sheet.ends === "tick") {
    const s = unit(add(d, left(d)));
    return {
      k: "stroke",
      paths: [line(add(tip, mul(s, size * 0.55)), add(tip, mul(s, -size * 0.55)))],
    };
  }
  if (sheet.ends === "dot") {
    return { k: "fill", region: [[{ k: "a", c: tip, r: size * 0.18, a0: 0, sweep: TAU }]] };
  }
  const back = add(tip, mul(d, size));
  const side = mul(left(d), size * 0.16);
  return { k: "fill", region: poly([tip, add(back, side), sub(back, side)]) };
}

/** Words of a dimension on a straight line from `a` to `b`. */
function straight(sheet: DraftSheet, a: P, b: P, text: string, along: number | undefined): Mark[] {
  const h = sheet.textHeight * sheet.scale;
  const width = letter(text).width * h;
  const l = dist(a, b);
  const d = l > 0 ? unit(sub(b, a)) : ([1, 0] as P);
  const arrows = sheet.ends === undefined || sheet.ends === "arrow";
  const roomForEnds = !arrows || l > 2.6 * h;
  const fits = width + (arrows ? 2.4 : 0.8) * h <= l;
  // Outside, beyond the second end, when it does not fit between.
  const t = along ?? (fits ? 0.5 : l > 0 ? 1 + (width / 2 + 1.8 * h) / l : 0.5);
  const angle = readable(deg(angleOf(d)));
  const up = polar(angle + 90);
  const middle = l > 0 ? lerp(a, b, t) : add(a, mul(d, t * h));
  const out: Mark[] = [];
  const past = roomForEnds ? 0 : 1.8 * h;
  const reach = [t * l - width / 2, t * l + width / 2] as const;
  const from = Math.min(-past, t < 0 ? reach[0] : 0);
  const to = Math.max(l + past, t > 1 ? reach[1] : 0);
  out.push({ k: "stroke", thin: true, paths: [line(add(a, mul(d, from)), add(a, mul(d, to)))] });
  out.push(endMark(sheet, a, roomForEnds ? d : mul(d, -1)));
  out.push(endMark(sheet, b, roomForEnds ? mul(d, -1) : d));
  out.push({
    k: "text",
    at: add(middle, mul(up, 0.45 * h)),
    text,
    height: sheet.textHeight,
    angle,
    align: "centre",
  });
  return out;
}

/** From the measured point to just past the dimension line, with a small gap at the point. */
function helper(sheet: DraftSheet, p: P, q: P): Path[] {
  const l = dist(p, q);
  const h = sheet.scale;
  if (l < 1e-9 * h) return [];
  const d = unit(sub(q, p));
  return [line(add(p, mul(d, Math.min(l, h))), add(q, mul(d, 2 * h)))];
}

export interface Measured {
  a: P;
  b: P;
  /** The dimension line. */
  p: P;
  q: P;
  value: number;
}
/** Where a linear or aligned dimension stands. */
export function measured(all: Entities, e: Of<"dimension">): Measured | null {
  const [a, b] = [anchorAt(all, e.from), anchorAt(all, e.to)];
  if (!a || !b) return null;
  let d: P;
  if (e.kind === "linear") {
    d = polar(e.angle ?? 0);
    if (dot(sub(b, a), d) < 0) d = mul(d, -1);
  } else d = unit(sub(b, a));
  const n = left(e.kind === "linear" ? polar(e.angle ?? 0) : d);
  const p = add(a, mul(n, e.off));
  const along = dot(sub(b, a), d);
  return { a, b, p, q: add(p, mul(d, along)), value: Math.abs(along) };
}

function arcText(sheet: DraftSheet, c: P, r: number, at: number, text: string): Mark {
  const h = sheet.textHeight * sheet.scale;
  const out = polar(deg(at));
  const angle = readable(deg(at) - 90);
  // Letters stand on the arc above its centre and hang inside below it.
  const lift = dot(polar(angle + 90), out) > 0 ? 0.45 * h : 1.45 * h;
  return {
    k: "text",
    at: add(c, mul(out, r + lift)),
    text,
    height: sheet.textHeight,
    angle,
    align: "centre",
  };
}

/** The filled or lined area of a hatch. */
export const hatchRegion = (all: Entities, e: Of<"hatch">): Region | null =>
  regionOf(all, e.of, e.seed);

/** Everything one entity puts on the drawing. */
export function pictureOf(d: Pick<Drafting, "entities"> & DraftSheet, e: DraftEntity): Picture {
  const all = d.entities;
  const h = d.textHeight * d.scale;
  switch (e.type) {
    case "line":
    case "circle":
    case "arc":
    case "polyline":
      return { marks: [{ k: "stroke", paths: [{ segs: [...piecesOf(e)], closed: isClosed(e) }] }] };
    case "text":
      return { marks: [{ ...e, k: "text" }] };
    case "dimension": {
      const m = measured(all, e);
      if (!m) return LOST;
      const text = label(e.text, formatLength(m.value, d));
      const lines = [...helper(d, m.a, m.p), ...helper(d, m.b, m.q)];
      return {
        value: m.value,
        label: text,
        marks: [
          ...(lines.length ? [{ k: "stroke", thin: true, paths: lines } as Mark] : []),
          ...straight(d, m.p, m.q, text, e.along),
        ],
      };
    }
    case "angle": {
      const [c, a, b] = [e.corner, e.from, e.to].map((x) => anchorAt(all, x)) as (P | null)[];
      if (!c || !a || !b) return LOST;
      const from = angleOf(sub(a, c));
      const sweep = turn(angleOf(sub(b, c)) - from) || TAU;
      const text = label(e.text, formatAngle(deg(sweep), Math.min(3, Math.max(0, d.precision))));
      const arc: ArcSeg = { k: "a", c, r: e.off, a0: from, sweep };
      const roomy = sweep * e.off > 2.6 * h;
      const past = roomy ? 0 : (1.8 * h) / (e.off || 1);
      const helpers = [a, b].flatMap((p) => {
        const r = dist(p, c);
        return r >= e.off ? [] : helper(d, p, add(c, mul(unit(sub(p, c)), e.off)));
      });
      const tip = (at: number, way: number): Mark => {
        const out: P = [Math.cos(at), Math.sin(at)];
        // Along the chord, so that the arrow lies on the arc.
        const lean = way * (h / 2 / (e.off || 1));
        const dir = mul(left([Math.cos(at + lean), Math.sin(at + lean)]), way);
        return endMark(d, add(c, mul(out, e.off)), dir);
      };
      return {
        value: deg(sweep),
        label: text,
        marks: [
          {
            k: "stroke",
            thin: true,
            paths: [
              { segs: [{ ...arc, a0: from - past, sweep: sweep + 2 * past }], closed: false },
              ...helpers,
            ],
          },
          tip(from, roomy ? 1 : -1),
          tip(from + sweep, roomy ? -1 : 1),
          arcText(d, c, e.off, from + sweep / 2, text),
        ],
      };
    }
    case "radius": {
      const s = sideOf(all, e.of);
      if (s?.k !== "a") return LOST;
      const value = e.across ? s.r * 2 : s.r;
      const text = label(e.text, `${e.across ? "⌀" : "R"}${formatLength(value, d)}`);
      const out = polar(e.turn);
      const tip = add(s.c, mul(out, s.r));
      const width = letter(text).width * h;
      const inside = e.off < s.r;
      const far = add(s.c, mul(out, inside ? s.r : Math.max(e.off, s.r + 1.5 * h)));
      const marks: Mark[] = [];
      if (inside) {
        const start = e.across ? add(s.c, mul(out, -s.r)) : s.c;
        marks.push({ k: "stroke", thin: true, paths: [line(start, tip)] });
        marks.push(endMark(d, tip, mul(out, -1)));
        if (e.across) marks.push(endMark(d, start, out));
        const angle = readable(e.turn);
        const mid = add(s.c, mul(out, e.off));
        marks.push({
          k: "text",
          at: add(mid, mul(polar(angle + 90), 0.45 * h)),
          text,
          height: d.textHeight,
          angle,
          align: "centre",
        });
      } else {
        // Out of the circle, then level under the words.
        const way = out[0] >= -1e-9 ? 1 : -1;
        const end: P = [far[0] + way * (width + 0.8 * h), far[1]];
        const from = e.across ? add(s.c, mul(out, -s.r)) : tip;
        marks.push({ k: "stroke", thin: true, paths: [line(from, far), line(far, end)] });
        marks.push(endMark(d, tip, out));
        if (e.across) marks.push(endMark(d, from, out));
        marks.push({
          k: "text",
          at: [far[0] + way * 0.4 * h, far[1] + 0.45 * h],
          text,
          height: d.textHeight,
          angle: 0,
          align: way > 0 ? "left" : "right",
        });
      }
      return { value, label: text, marks };
    }
    case "reading": {
      const one = e.of.length === 1 && !e.seed ? all[e.of[0] as string] : undefined;
      const region = one ? null : regionOf(all, e.of, e.seed);
      const around = one ? boxOf(one) : region && joinBoxes(region.flat().map(segBox));
      const value =
        e.kind === "area"
          ? one
            ? areaOf(one)
            : region && regionArea(region)
          : one
            ? lengthOf(one)
            : region?.flat().reduce((sum, s) => sum + segLength(s), 0);
      if (value === null || value === undefined || !around) return LOST;
      const box = around;
      const text = label(
        e.text,
        e.kind === "area" ? formatArea(value, d) : formatLength(value, d, true),
      );
      const mid: P = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
      return {
        value,
        label: text,
        marks: [
          { k: "text", at: add(mid, e.by), text, height: d.textHeight, angle: 0, align: "centre" },
        ],
      };
    }
    case "leader": {
      const tip = anchorAt(all, e.to);
      if (!tip) return LOST;
      const elbow = add(tip, e.by);
      const way = e.by[0] >= 0 ? 1 : -1;
      const { width } = letter(e.text);
      const end: P = [elbow[0] + way * (width + (e.text ? 0.8 : 0)) * h, elbow[1]];
      return {
        label: e.text,
        marks: [
          { k: "stroke", thin: true, paths: [line(tip, elbow), line(elbow, end)] },
          endMark(
            { ...d, ends: d.ends === "dot" ? "dot" : "arrow" },
            tip,
            dist(tip, elbow) > 0 ? unit(e.by) : [1, 0],
          ),
          ...(e.text
            ? [
                {
                  k: "text",
                  // Several lines stand on the line under the last of them.
                  at: [
                    elbow[0] + way * 0.4 * h,
                    elbow[1] + (0.45 + (letter(e.text).lines - 1) * LINE_STEP) * h,
                  ],
                  text: e.text,
                  height: d.textHeight,
                  angle: 0,
                  align: way > 0 ? "left" : "right",
                } as Mark,
              ]
            : []),
        ],
      };
    }
    case "hatch": {
      const region = hatchRegion(all, e);
      if (!region) return LOST;
      const value = regionArea(region);
      if (e.pattern === "solid") return { value, marks: [{ k: "fill", region }] };
      const { lines } = hatchLines(
        region,
        PATTERNS[e.pattern],
        e.spacing * d.scale,
        e.angle,
        d.origin,
      );
      return {
        value,
        marks: [{ k: "stroke", thin: true, paths: lines.map(([a, b]) => line(a, b)) }],
      };
    }
  }
}

/** Lines of the letters of a text mark, in millimetres of the drawing. */
export function textRuns(m: Extract<Mark, { k: "text" }>, scale: number): P[][] {
  const h = m.height * scale;
  const [cos, sin] = polar(m.angle);
  return letter(m.text, m.align).runs.map((run) =>
    run.map(([x, y]): P => [m.at[0] + (x * cos - y * sin) * h, m.at[1] + (x * sin + y * cos) * h]),
  );
}
/** Corners of the words, for picking them. */
export function textCorners(m: Extract<Mark, { k: "text" }>, scale: number): P[] {
  const h = m.height * scale;
  const { width, lines } = letter(m.text);
  const [cos, sin] = polar(m.angle);
  const x0 = m.align === "left" ? 0 : m.align === "right" ? -width : -width / 2;
  const low = -(lines - 1) * LINE_STEP - 0.3;
  return (
    [
      [x0, low],
      [x0 + width, low],
      [x0 + width, 1],
      [x0, 1],
    ] as const
  ).map(([x, y]) => [m.at[0] + (x * cos - y * sin) * h, m.at[1] + (x * sin + y * cos) * h]);
}

/** Room taken by the picture, letters and arrowheads included; lines count half their width. */
export function pictureBox(pic: Picture, scale: number): Box | null {
  return joinBoxes(
    pic.marks.flatMap((m) =>
      m.k === "stroke"
        ? m.paths.flatMap((p) => p.segs.map(segBox))
        : m.k === "fill"
          ? m.region.flatMap((l) => l.map(segBox))
          : [cornersBox(textCorners(m, scale))],
    ),
  );
}
const cornersBox = (points: P[]): Box => ({
  x0: Math.min(...points.map((p) => p[0])),
  y0: Math.min(...points.map((p) => p[1])),
  x1: Math.max(...points.map((p) => p[0])),
  y1: Math.max(...points.map((p) => p[1])),
});

/** Whether `p` is on the words or within `reach` of a line of this picture. */
export function touches(pic: Picture, p: P, reach: number, scale: number): boolean {
  return pic.marks.some((m) => {
    if (m.k === "text") {
      const c = textCorners(m, scale);
      return c.every((a, i) => {
        const b = c[(i + 1) % 4] as P;
        return cross(unit(sub(b, a)), sub(p, a)) >= -reach;
      });
    }
    const segs = m.k === "stroke" ? m.paths.flatMap((x) => x.segs) : m.region.flat();
    return segs.some((s) => nearLine(s, p, reach));
  });
}
function nearLine(s: Path["segs"][number], p: P, reach: number): boolean {
  const b = segBox(s);
  if (p[0] < b.x0 - reach || p[0] > b.x1 + reach || p[1] < b.y0 - reach || p[1] > b.y1 + reach) {
    return false;
  }
  if (s.k === "a" && isFull(s)) return Math.abs(dist(p, s.c) - s.r) <= reach;
  const pts = flatten(s, reach / 4 || 0.01);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [a, b2] = [pts[i] as P, pts[i + 1] as P];
    const v = sub(b2, a);
    const t = Math.max(0, Math.min(1, dot(sub(p, a), v) / (dot(v, v) || 1)));
    if (dist(p, add(a, mul(v, t))) <= reach) return true;
  }
  return false;
}

/** Dash lengths in millimetres on paper, for a line `width` wide (ISO 128: multiples of the width). */
export function dashOf(layer: Pick<DraftLayer, "line" | "width">): number[] | null {
  const w = Math.max(layer.width, 0.18);
  switch (layer.line) {
    case "solid":
      return null;
    case "dashed":
      return [12 * w, 3 * w];
    case "centre":
      return [24 * w, 3 * w, 0.5 * w, 3 * w];
    case "dotted":
      return [0.5 * w, 3 * w];
    case "phantom":
      return [24 * w, 3 * w, 0.5 * w, 3 * w, 0.5 * w, 3 * w];
  }
}
/** Lines of dimensions and hatches: half the layer's, but never too fine to print. */
export const thinOf = (width: number): number => Math.max(0.13, width / 2);

/** A drawing's anchor as `DraftAnchor` for a plain point. */
export const fixed = (p: P): DraftAnchor => ({ p: [p[0], p[1]] });
