/** An outline bent like something alive. Pure. */
import type { Vec2 } from "@rune/document";
import { type FrameLayer, hash, maxScale, noise } from "@rune/motion";
import { type Cubic, lengthTable, parameterAt, STEPS, type Subpath, slice } from "./geometry.ts";

export interface Wiggle {
  size: number;
  detail: number;
  evolution: number;
  seed: number;
}

/** Pieces between two knots, enough for the bent outline to follow the curve closely. */
const PIECES = 3;

/** One smooth wave of `knots` bends along 0..1: value and slope. Closed outlines join up. */
function wave(
  u: number,
  knots: number,
  closed: boolean,
  value: (k: number) => number,
): [number, number] {
  const x = u * knots;
  const i = Math.min(Math.floor(x), knots - 1);
  const t = x - i;
  const at = (k: number) => value(closed ? ((k % knots) + knots) % knots : k);
  const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
  const p = -a + 3 * b - 3 * c + d;
  const q = 2 * a - 5 * b + 4 * c - d;
  const r = c - a;
  return [0.5 * (((p * t + q) * t + r) * t) + b, 0.5 * ((3 * p * t + 2 * q) * t + r) * knots];
}

export function wiggled(path: Subpath, w: Wiggle): Subpath {
  if (!(w.size > 0) || !path.segments.length) return path;
  const tables = path.segments.map(lengthTable);
  const total = tables.reduce((sum, t) => sum + (t[STEPS] as number), 0);
  if (!(total > 0)) return path;
  const low = Math.max(2, Math.floor(w.detail));
  const high = Math.max(2, Math.ceil(w.detail));
  const mix = high === low ? 0 : w.detail - low;
  /** Displacement along one axis and how fast it changes per pixel of outline. */
  const bend = (s: number, axis: 0 | 1): [number, number] => {
    const seed = w.seed * 2 + axis;
    const value = (k: number) => noise(w.evolution + hash(k, seed, 3) * 16, k, seed);
    const a = wave(s / total, low, path.closed, value);
    const b = mix ? wave(s / total, high, path.closed, value) : a;
    return [(a[0] + (b[0] - a[0]) * mix) * w.size, ((a[1] + (b[1] - a[1]) * mix) * w.size) / total];
  };
  const step = total / (Math.max(high, 4) * PIECES);
  const segments: Cubic[] = [];
  let before = 0;
  path.segments.forEach((segment, i) => {
    const table = tables[i] as number[];
    const length = table[STEPS] as number;
    if (length <= 0) return;
    const count = Math.max(1, Math.ceil(length / step));
    for (let j = 0; j < count; j++) {
      const s0 = (length * j) / count;
      const s1 = (length * (j + 1)) / count;
      const piece = slice(
        segment,
        parameterAt(table, s0),
        j + 1 === count ? 1 : parameterAt(table, s1),
      );
      const third = (s1 - s0) / 3;
      const x0 = bend(before + s0, 0);
      const y0 = bend(before + s0, 1);
      const x1 = bend(before + s1, 0);
      const y1 = bend(before + s1, 1);
      const move = (p: Vec2, dx: number, dy: number): Vec2 => [p[0] + dx, p[1] + dy];
      segments.push([
        move(piece[0], x0[0], y0[0]),
        move(piece[1], x0[0] + x0[1] * third, y0[0] + y0[1] * third),
        move(piece[2], x1[0] - x1[1] * third, y1[0] - y1[1] * third),
        move(piece[3], x1[0], y1[0]),
      ]);
    }
    before += length;
  });
  return { segments, closed: path.closed };
}

/** Pixels an outline may have changed before it is drawn again within one open shutter. */
const VISIBLE = 0.75;

/**
 * The outline of `at`, a moment of an open shutter, moved in steps too small to see. While the
 * shutter is open nearly all movement is the layer's; without this a living outline would be drawn
 * anew for every moment. `scale` is output pixels per composition pixel. The step comes from the
 * middle alone, so that all moments land on the same few outlines.
 */
export function steadyWiggle(middle: FrameLayer | undefined, at: FrameLayer, scale: number) {
  if (at.content.type !== "shape" || middle?.content.type !== "shape") return at;
  const { wiggle } = at.content;
  const from = middle.content.wiggle?.evolution;
  if (!wiggle || from === undefined) return at;
  const { copies = [] } = middle.content;
  const zoom = Math.max(1, ...copies.map((c) => maxScale(c.matrix)));
  const size = middle.content.wiggle?.size ?? 0;
  // The noise changes by up to about twice its size for one step of evolution.
  const step = VISIBLE / Math.max(1e-6, size * maxScale(middle.matrix) * zoom * scale * 2);
  const evolution = from + Math.round((wiggle.evolution - from) / step) * step;
  return { ...at, content: { ...at.content, wiggle: { ...wiggle, evolution } } };
}
