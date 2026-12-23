import { applyMatrix, type Matrix, type Point } from "./matrix.ts";

/** Absolute path commands. H/V/S/T and relative forms are normalised into these on parse. */
export type Segment =
  | { type: "M"; x: number; y: number }
  | { type: "L"; x: number; y: number }
  | { type: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: "Q"; x1: number; y1: number; x: number; y: number }
  | {
      type: "A";
      rx: number;
      ry: number;
      rotation: number;
      largeArc: boolean;
      sweep: boolean;
      x: number;
      y: number;
    }
  | { type: "Z" };

export interface Arc {
  rx: number;
  ry: number;
  rotation: number;
  largeArc: boolean;
  sweep: boolean;
}

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const SEPARATORS = /[\s,]*/y;
const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const MAX_COORD = 1e6;
export const MAX_SEGMENTS = 20000;

/**
 * Parse path data. Like browsers, parsing stops at the first error and keeps what came before.
 * Path data that does not start with a move yields no segments.
 */
export function parsePath(d: string): Segment[] {
  const out: Segment[] = [];
  let pos = 0;
  const skip = () => {
    SEPARATORS.lastIndex = pos;
    SEPARATORS.exec(d);
    pos = SEPARATORS.lastIndex;
  };
  const number = (): number | null => {
    skip();
    NUMBER.lastIndex = pos;
    const m = NUMBER.exec(d);
    if (!m) return null;
    const n = Number(m[0]);
    if (!Number.isFinite(n)) return null;
    pos = NUMBER.lastIndex;
    return Math.max(-MAX_COORD, Math.min(MAX_COORD, n));
  };
  const flag = (): number | null => {
    skip();
    const c = d[pos];
    if (c !== "0" && c !== "1") return null;
    pos++;
    return Number(c);
  };

  let cur: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  let lastCubic: Point | null = null;
  let lastQuad: Point | null = null;
  let command = "";

  while (out.length < MAX_SEGMENTS) {
    skip();
    if (pos >= d.length) break;
    const ch = d[pos] as string;
    if (/[a-zA-Z]/.test(ch)) {
      if (!(ch.toUpperCase() in ARGS)) break;
      command = ch;
      pos++;
    } else if (command === "" || command === "Z" || command === "z") break;
    const upper = command.toUpperCase();
    if (out.length === 0 && upper !== "M") break;
    if (upper === "Z") {
      out.push({ type: "Z" });
      cur = start;
      lastCubic = lastQuad = null;
      continue;
    }
    const args: number[] = [];
    for (let i = 0; i < (ARGS[upper] as number); i++) {
      const v = upper === "A" && (i === 3 || i === 4) ? flag() : number();
      if (v === null) return out;
      args.push(v);
    }
    const rel = command !== upper;
    const ox = rel ? cur.x : 0;
    const oy = rel ? cur.y : 0;
    const a = (i: number) => args[i] as number;
    let cubic: Point | null = null;
    let quad: Point | null = null;
    // A segment after Z without an explicit move starts a new subpath at the start point.
    if (upper !== "M" && out.at(-1)?.type === "Z") out.push({ type: "M", x: cur.x, y: cur.y });
    switch (upper) {
      case "M":
        cur = { x: ox + a(0), y: oy + a(1) };
        start = cur;
        out.push({ type: "M", ...cur });
        command = rel ? "l" : "L";
        break;
      case "L":
        cur = { x: ox + a(0), y: oy + a(1) };
        out.push({ type: "L", ...cur });
        break;
      case "H":
        cur = { x: ox + a(0), y: cur.y };
        out.push({ type: "L", ...cur });
        break;
      case "V":
        cur = { x: cur.x, y: oy + a(0) };
        out.push({ type: "L", ...cur });
        break;
      case "C":
      case "S": {
        const first =
          upper === "C"
            ? { x: ox + a(0), y: oy + a(1) }
            : lastCubic
              ? { x: 2 * cur.x - lastCubic.x, y: 2 * cur.y - lastCubic.y }
              : cur;
        const k = upper === "C" ? 2 : 0;
        cubic = { x: ox + a(k), y: oy + a(k + 1) };
        cur = { x: ox + a(k + 2), y: oy + a(k + 3) };
        out.push({ type: "C", x1: first.x, y1: first.y, x2: cubic.x, y2: cubic.y, ...cur });
        break;
      }
      case "Q":
      case "T": {
        quad =
          upper === "Q"
            ? { x: ox + a(0), y: oy + a(1) }
            : lastQuad
              ? { x: 2 * cur.x - lastQuad.x, y: 2 * cur.y - lastQuad.y }
              : cur;
        const k = upper === "Q" ? 2 : 0;
        cur = { x: ox + a(k), y: oy + a(k + 1) };
        out.push({ type: "Q", x1: quad.x, y1: quad.y, ...cur });
        break;
      }
      case "A":
        cur = { x: ox + a(5), y: oy + a(6) };
        out.push({
          type: "A",
          rx: Math.abs(a(0)),
          ry: Math.abs(a(1)),
          rotation: a(2),
          largeArc: a(3) === 1,
          sweep: a(4) === 1,
          ...cur,
        });
        break;
    }
    lastCubic = cubic;
    lastQuad = quad;
  }
  return out;
}

/** Compact number text: at most 4 decimals, never exponent notation. */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const clamped = Math.max(-MAX_COORD, Math.min(MAX_COORD, n));
  const s = String(Math.round(clamped * 1e4) / 1e4);
  return s.includes("e") ? "0" : s === "-0" ? "0" : s;
}

export function serializePath(segments: readonly Segment[]): string {
  const f = formatNumber;
  return segments
    .map((s) => {
      switch (s.type) {
        case "M":
        case "L":
          return `${s.type}${f(s.x)} ${f(s.y)}`;
        case "C":
          return `C${f(s.x1)} ${f(s.y1)} ${f(s.x2)} ${f(s.y2)} ${f(s.x)} ${f(s.y)}`;
        case "Q":
          return `Q${f(s.x1)} ${f(s.y1)} ${f(s.x)} ${f(s.y)}`;
        case "A":
          return `A${f(s.rx)} ${f(s.ry)} ${f(s.rotation)} ${s.largeArc ? 1 : 0} ${s.sweep ? 1 : 0} ${f(s.x)} ${f(s.y)}`;
        case "Z":
          return "Z";
      }
      return "";
    })
    .join("");
}

export interface ArcCenter {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  phi: number;
  start: number;
  delta: number;
}

/** SVG endpoint-to-centre conversion (spec appendix B.2). Null when the arc is a straight line. */
export function arcCenter(from: Point, arc: Arc, to: Point): ArcCenter | null {
  let rx = Math.abs(arc.rx);
  let ry = Math.abs(arc.ry);
  if (rx < 1e-9 || ry < 1e-9 || (from.x === to.x && from.y === to.y)) return null;
  const phi = (arc.rotation * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const px = cos * dx + sin * dy;
  const py = -sin * dx + cos * dy;
  const lambda = (px * px) / (rx * rx) + (py * py) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * py * py - ry * ry * px * px;
  const den = rx * rx * py * py + ry * ry * px * px;
  const coef = (arc.largeArc === arc.sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * py) / ry;
  const cyp = (-coef * ry * px) / rx;
  const start = Math.atan2((py - cyp) / ry, (px - cxp) / rx);
  let delta = Math.atan2((-py - cyp) / ry, (-px - cxp) / rx) - start;
  if (arc.sweep && delta < 0) delta += 2 * Math.PI;
  if (!arc.sweep && delta > 0) delta -= 2 * Math.PI;
  return {
    cx: cos * cxp - sin * cyp + (from.x + to.x) / 2,
    cy: sin * cxp + cos * cyp + (from.y + to.y) / 2,
    rx,
    ry,
    phi,
    start,
    delta,
  };
}

export type Cubic = readonly [Point, Point, Point, Point];

/** An arc as cubic Béziers (at most 90° each). A degenerate arc becomes a straight cubic. */
export function arcToCubics(from: Point, arc: Arc, to: Point): Cubic[] {
  const c = arcCenter(from, arc, to);
  if (!c) return [[from, from, to, to]];
  const count = Math.max(1, Math.ceil(Math.abs(c.delta) / (Math.PI / 2) - 1e-6));
  const step = c.delta / count;
  const k = (4 / 3) * Math.tan(step / 4);
  const cos = Math.cos(c.phi);
  const sin = Math.sin(c.phi);
  const map = (ux: number, uy: number): Point => ({
    x: c.cx + c.rx * ux * cos - c.ry * uy * sin,
    y: c.cy + c.rx * ux * sin + c.ry * uy * cos,
  });
  const out: Cubic[] = [];
  let prev = from;
  for (let i = 0; i < count; i++) {
    const a0 = c.start + i * step;
    const a1 = a0 + step;
    const end = i === count - 1 ? to : map(Math.cos(a1), Math.sin(a1));
    out.push([
      prev,
      map(Math.cos(a0) - k * Math.sin(a0), Math.sin(a0) + k * Math.cos(a0)),
      map(Math.cos(a1) + k * Math.sin(a1), Math.sin(a1) - k * Math.cos(a1)),
      end,
    ]);
    prev = end;
  }
  return out;
}

/** Apply a matrix to path data. Arcs become cubics so that any matrix (skew included) is exact. */
export function transformSegments(segments: readonly Segment[], m: Matrix): Segment[] {
  const out: Segment[] = [];
  let cur: Point = { x: 0, y: 0 };
  let start: Point = cur;
  for (const s of segments) {
    switch (s.type) {
      case "Z":
        out.push(s);
        cur = start;
        continue;
      case "M":
      case "L":
        out.push({ type: s.type, ...applyMatrix(m, s) });
        if (s.type === "M") start = { x: s.x, y: s.y };
        break;
      case "C": {
        const p1 = applyMatrix(m, { x: s.x1, y: s.y1 });
        const p2 = applyMatrix(m, { x: s.x2, y: s.y2 });
        out.push({ type: "C", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, ...applyMatrix(m, s) });
        break;
      }
      case "Q": {
        const p = applyMatrix(m, { x: s.x1, y: s.y1 });
        out.push({ type: "Q", x1: p.x, y1: p.y, ...applyMatrix(m, s) });
        break;
      }
      case "A":
        for (const [, c1, c2, end] of arcToCubics(cur, s, s)) {
          const p1 = applyMatrix(m, c1);
          const p2 = applyMatrix(m, c2);
          out.push({ type: "C", x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, ...applyMatrix(m, end) });
        }
        break;
    }
    cur = { x: s.x, y: s.y };
  }
  return out;
}

/** Every drawn piece of a path as cubic Béziers, grouped by subpath. */
export function toCubicSubpaths(
  segments: readonly Segment[],
): { closed: boolean; curves: Cubic[] }[] {
  const out: { closed: boolean; curves: Cubic[] }[] = [];
  let curves: Cubic[] = [];
  let cur: Point = { x: 0, y: 0 };
  let start = cur;
  const line = (a: Point, b: Point): Cubic => [a, a, b, b];
  const flush = (closed: boolean) => {
    if (curves.length > 0) out.push({ closed, curves });
    curves = [];
  };
  for (const s of segments) {
    if (s.type === "M") {
      flush(false);
      cur = start = { x: s.x, y: s.y };
      continue;
    }
    if (s.type === "Z") {
      if (cur.x !== start.x || cur.y !== start.y) curves.push(line(cur, start));
      flush(true);
      cur = start;
      continue;
    }
    const to = { x: s.x, y: s.y };
    if (s.type === "L") curves.push(line(cur, to));
    else if (s.type === "C") {
      curves.push([cur, { x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, to]);
    } else if (s.type === "Q") {
      const two = (a: Point): Point => ({
        x: a.x + (2 / 3) * (s.x1 - a.x),
        y: a.y + (2 / 3) * (s.y1 - a.y),
      });
      curves.push([cur, two(cur), two(to), to]);
    } else curves.push(...arcToCubics(cur, s, to));
    cur = to;
  }
  flush(false);
  return out;
}
