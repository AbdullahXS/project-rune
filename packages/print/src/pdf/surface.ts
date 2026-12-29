/**
 * Letters whose strokes overlap, as many fonts have them that come in all weights, made into one
 * surface. Not every reader fills an overlap: Windows, and browsers on it, leave holes there.
 *
 * Outlines are cut where they cross. Of the pieces, those stay that have ink on one side only, and
 * each is made to run with the ink on its left; joined, they are the edge of the letter.
 */
import type { PathOp } from "./scene.ts";

type P = readonly [number, number];
/** A line, or a cubic curve. */
type Edge = readonly P[];

const mix = (a: P, b: P, t: number): P => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const far = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function split(edge: Edge, t: number): [Edge, Edge] {
  const [first, last]: [P[], P[]] = [[], []];
  let row = edge;
  while (row.length) {
    first.push(row[0]!);
    last.unshift(row.at(-1)!);
    row = row.slice(1).map((p, i) => mix(row[i]!, p, t));
  }
  return [first, last];
}
const at = (edge: Edge, t: number): P =>
  edge.length === 2 ? mix(edge[0]!, edge[1]!, t) : split(edge, t)[0].at(-1)!;

/** Some fonts write straight lines as curves. */
function flat([a, b, c, d]: Edge): boolean {
  const [dx, dy] = [d![0] - a![0], d![1] - a![1]];
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return far(a!, b!) < 1e-6 && far(a!, c!) < 1e-6;
  return [b!, c!].every(([x, y]) => {
    const along = ((x - a![0]) * dx + (y - a![1]) * dy) / length;
    const beside = ((y - a![1]) * dx - (x - a![0]) * dy) / length;
    return Math.abs(beside) < 0.02 && along > -0.02 && along < length + 0.02;
  });
}

function rings(path: readonly PathOp[]): Edge[][] {
  const out: Edge[][] = [];
  let ring: Edge[] = [];
  let [start, pen]: [P, P] = [
    [0, 0],
    [0, 0],
  ];
  const close = () => {
    if (far(pen, start) > 1e-6) ring.push([pen, start]);
    if (ring.length) out.push(ring);
    ring = [];
    pen = start;
  };
  for (const op of path) {
    if (op[0] === "Z") close();
    else {
      const to: P = op[0] === "C" ? [op[5], op[6]] : [op[1], op[2]];
      if (op[0] === "M") {
        close();
        start = to;
      } else if (op[0] === "C") {
        const curve: Edge = [pen, [op[1], op[2]], [op[3], op[4]], to];
        if (!flat(curve)) ring.push(curve);
        else if (far(pen, to) > 1e-6) ring.push([pen, to]);
      } else if (far(pen, to) > 1e-6) ring.push([pen, to]);
      pen = to;
    }
  }
  close();
  return out;
}

const STEPS = 12;
interface Bit {
  a: P;
  b: P;
  edge: number;
  from: number;
  to: number;
}
/** Every edge as short straight bits. */
const bitsOf = (edges: readonly Edge[]): Bit[] =>
  edges.flatMap((edge, index) => {
    const steps = edge.length === 2 ? 1 : STEPS;
    return Array.from({ length: steps }, (_, i): Bit => {
      const [from, to] = [i / steps, (i + 1) / steps];
      return { a: at(edge, from), b: at(edge, to), edge: index, from, to };
    });
  });

/** How often outlines run around a point: turns to the left count up, to the right down. */
function turns(bits: readonly Bit[], [x, y]: P): number {
  let n = 0;
  for (const { a, b } of bits) {
    if (a[1] > y === b[1] > y) continue;
    if (x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) n += b[1] > a[1] ? 1 : -1;
  }
  return n;
}

/** Places where edges cross, as shares of their length, for each edge. */
function crossings(edges: readonly Edge[], bits: readonly Bit[]): Set<number>[] {
  const cuts = edges.map(() => new Set<number>());
  for (let i = 0; i < bits.length; i++) {
    const p = bits[i]!;
    const [left, right] = [Math.min(p.a[0], p.b[0]), Math.max(p.a[0], p.b[0])];
    const [low, high] = [Math.min(p.a[1], p.b[1]), Math.max(p.a[1], p.b[1])];
    for (let j = i + 1; j < bits.length; j++) {
      const q = bits[j]!;
      if (Math.max(q.a[0], q.b[0]) < left || Math.min(q.a[0], q.b[0]) > right) continue;
      if (Math.max(q.a[1], q.b[1]) < low || Math.min(q.a[1], q.b[1]) > high) continue;
      if (p.edge === q.edge && Math.abs(j - i) < 2) continue;
      const [ux, uy] = [p.b[0] - p.a[0], p.b[1] - p.a[1]];
      const [vx, vy] = [q.b[0] - q.a[0], q.b[1] - q.a[1]];
      const [wx, wy] = [q.a[0] - p.a[0], q.a[1] - p.a[1]];
      const cross = ux * vy - uy * vx;
      if (Math.abs(cross) < 1e-9) {
        // Side by side: each is cut where the other begins and ends.
        const length = Math.hypot(ux, uy);
        if (Math.abs(ux * wy - uy * wx) / length > 1e-3) continue;
        const share = (bit: Bit, point: P) => {
          const [dx, dy] = [bit.b[0] - bit.a[0], bit.b[1] - bit.a[1]];
          const s = ((point[0] - bit.a[0]) * dx + (point[1] - bit.a[1]) * dy) / (dx * dx + dy * dy);
          if (s > 0 && s < 1) cuts[bit.edge]!.add(bit.from + s * (bit.to - bit.from));
        };
        for (const point of [q.a, q.b]) share(p, point);
        for (const point of [p.a, p.b]) share(q, point);
        continue;
      }
      let s = (wx * vy - wy * vx) / cross;
      let t = (wx * uy - wy * ux) / cross;
      if (s < -1e-9 || s > 1 + 1e-9 || t < -1e-9 || t > 1 + 1e-9) continue;
      s = p.from + s * (p.to - p.from);
      t = q.from + t * (q.to - q.from);
      // The bits are chords; a few steps lead to where the curves themselves meet.
      const [e, f] = [edges[p.edge]!, edges[q.edge]!];
      for (let k = 0; k < 4 && (e.length > 2 || f.length > 2); k++) {
        const [a, b] = [at(e, s), at(f, t)];
        const h = 1e-4;
        const [a2, b2] = [at(e, s + h), at(f, t + h)];
        const [ax, ay] = [(a2[0] - a[0]) / h, (a2[1] - a[1]) / h];
        const [bx, by] = [(b2[0] - b[0]) / h, (b2[1] - b[1]) / h];
        const det = ay * bx - ax * by;
        if (Math.abs(det) < 1e-6) break;
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        s = Math.min(1, Math.max(0, s + (dy * bx - dx * by) / det));
        t = Math.min(1, Math.max(0, t + (dy * ax - dx * ay) / det));
      }
      cuts[p.edge]!.add(s);
      cuts[q.edge]!.add(t);
    }
  }
  return cuts;
}

/** Whether the outline looks the same in every way of filling. */
function plain(edges: readonly Edge[], bits: readonly Bit[], cuts: readonly Set<number>[]) {
  if (cuts.some((c) => [...c].some((t) => t > 1e-6 && t < 1 - 1e-6))) return false;
  return edges.every((edge) => sides(edge, bits).every((n) => n === 0 || Math.abs(n) === 1));
}

/** The turns on the left and on the right of the middle of an edge, or of a piece of it. */
function sides(edge: Edge, bits: readonly Bit[], whole = edge): [number, number] {
  const [a, m, b] = [at(edge, 0.49), at(edge, 0.5), at(edge, 0.51)];
  const length = far(a, b) || 1;
  // Far enough from the chords that stand for a curve, near enough to meet nothing else.
  const away = whole.length === 2 ? 0.02 : 0.02 + sag(whole);
  const [x, y] = [(-(b[1] - a[1]) / length) * away, ((b[0] - a[0]) / length) * away];
  return [turns(bits, [m[0] + x, m[1] + y]), turns(bits, [m[0] - x, m[1] - y])];
}

/** How far a curve may lie from the bits that stand for it. */
function sag(edge: Edge): number {
  const [a, b, c, d] = edge as [P, P, P, P];
  const bend = Math.max(
    Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]),
    Math.hypot(b[0] - 2 * c[0] + d[0], b[1] - 2 * c[1] + d[1]),
  );
  return (0.75 * bend) / STEPS ** 2;
}

export function oneSurface(path: readonly PathOp[]): PathOp[] {
  const before = rings(path);
  const edges = before.flat();
  const bits = bitsOf(edges);
  const cuts = crossings(edges, bits);
  if (plain(edges, bits, cuts)) return [...path];

  const pieces: { piece: Edge; whole: Edge }[] = [];
  edges.forEach((edge, i) => {
    const shares = [...cuts[i]!].sort((a, b) => a - b);
    let rest = edge;
    let from = 0;
    for (const share of shares) {
      if (share - from < 1e-6 || share > 1 - 1e-6) continue;
      const [first, last] = split(rest, (share - from) / (1 - from));
      pieces.push({ piece: first, whole: edge });
      rest = last;
      from = share;
    }
    pieces.push({ piece: rest, whole: edge });
  });
  const kept: Edge[] = [];
  const known = new Set<string>();
  for (const { piece, whole } of pieces) {
    if (far(piece[0]!, piece.at(-1)!) < 0.02 && piece.length === 2) continue;
    const [left, right] = sides(piece, bits, whole);
    if ((left !== 0) === (right !== 0)) continue;
    const run = left !== 0 ? piece : [...piece].reverse();
    // Where two edges lie on each other one is enough.
    const name = [run[0]!, at(run, 0.5), run.at(-1)!]
      .flat()
      .map((v) => Math.round(v * 4))
      .join();
    if (!known.has(name)) kept.push(run);
    known.add(name);
  }

  const out: PathOp[] = [];
  const left = new Set(kept);
  for (const first of kept) {
    if (!left.delete(first)) continue;
    const start = first[0]!;
    out.push(["M", ...start]);
    let edge = first;
    for (;;) {
      const end = edge.at(-1)!;
      let next: Edge | null = null;
      let near = far(end, start);
      for (const other of left) {
        const gap = far(end, other[0]!);
        if (gap < near) [next, near] = [other, gap];
      }
      // An edge with a gap would be another letter.
      if (near > 0.75) return [...path];
      const to = next ? next[0]! : start;
      if (edge.length === 2) out.push(["L", ...to]);
      else out.push(["C", ...edge[1]!, ...edge[2]!, ...to]);
      if (!next) break;
      left.delete(next);
      edge = next;
    }
    out.push(["Z"]);
  }
  return out;
}

/** For tests: how often the outline turns around a point. */
export function turnsOf(path: readonly PathOp[]): (x: number, y: number) => number {
  const bits = bitsOf(rings(path).flat());
  return (x, y) => turns(bits, [x, y]);
}
