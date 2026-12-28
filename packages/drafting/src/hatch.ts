/** Lines that fill an area, as families of parallel lines like the patterns of CAD programs. */
import type { DRAFT_HATCHES } from "@rune/document";
import { type P, rad, type Seg, segAt, segEnd, segPart, segStart, turn } from "./geom.ts";
import type { Region } from "./region.ts";

export type HatchPattern = (typeof DRAFT_HATCHES)[number];

/** In units of the hatch's spacing; angles in degrees, added to the hatch's own. */
export interface Family {
  angle: number;
  at: P;
  /** To the next line: along the line and across. */
  step: P;
  /** Drawn and left out in turn; nothing means an unbroken line, 0 a dot. */
  dash?: number[];
}

const H = Math.sin(Math.PI / 3);

export const PATTERNS: Record<HatchPattern, Family[]> = {
  solid: [],
  lines: [{ angle: 45, at: [0, 0], step: [0, 1] }],
  double: [
    { angle: 45, at: [0, 0], step: [0, 2] },
    { angle: 45, at: [0, 0.5], step: [0, 2] },
  ],
  cross: [
    { angle: 45, at: [0, 0], step: [0, 1] },
    { angle: 135, at: [0, 0], step: [0, 1] },
  ],
  brick: [
    { angle: 0, at: [0, 0], step: [0, 1] },
    { angle: 90, at: [0, 0], step: [1, 1.5], dash: [1, -1] },
  ],
  concrete: [
    { angle: 50, at: [0, 0], step: [1.7, 2.3], dash: [0.5, -5.1] },
    { angle: 355, at: [0.9, 0.4], step: [2.6, 2.1], dash: [0.4, -4.3] },
    { angle: 100, at: [0.4, 1.3], step: [1.3, 2.7], dash: [0.45, -4.7] },
    { angle: 0, at: [0.3, 0.7], step: [0.6, 1.1], dash: [0, -1.7] },
  ],
  // Zigzags between level lines, each side two units long.
  insulation: [
    { angle: 60, at: [0, 0], step: [1.5, H], dash: [2, -2] },
    { angle: 120, at: [2, 0], step: [2.5, H], dash: [2, -2] },
    { angle: 0, at: [0, 0], step: [0, 2 * H] },
  ],
  earth: [
    { angle: 0, at: [0, 0], step: [3, 3], dash: [3, -3] },
    { angle: 0, at: [0, 1], step: [3, 3], dash: [3, -3] },
    { angle: 0, at: [0, 2], step: [3, 3], dash: [3, -3] },
    { angle: 90, at: [0.5, 3], step: [3, 3], dash: [3, -3] },
    { angle: 90, at: [1.5, 3], step: [3, 3], dash: [3, -3] },
    { angle: 90, at: [2.5, 3], step: [3, 3], dash: [3, -3] },
  ],
  dots: [{ angle: 0, at: [0, 0], step: [0.5, 1], dash: [0, -1] }],
};

const MOST_LINES = 3000;
const MOST_DASHES = 40_000;

/** A side cut where it turns back, so that each part crosses a level line at most once. */
function climbs(
  s: Seg,
  cos: number,
  sin: number,
  o: P,
): { y0: number; y1: number; x(y: number): number }[] {
  const spin = (p: P): P => [
    (p[0] - o[0]) * cos + (p[1] - o[1]) * sin,
    (p[1] - o[1]) * cos - (p[0] - o[0]) * sin,
  ];
  if (s.k === "l") {
    let [a, b] = [spin(s.a), spin(s.b)];
    if (a[1] > b[1]) [a, b] = [b, a];
    const k = (b[0] - a[0]) / (b[1] - a[1]);
    return a[1] === b[1] ? [] : [{ y0: a[1], y1: b[1], x: (y) => a[0] + (y - a[1]) * k }];
  }
  const c = spin(s.c);
  const tilt = Math.atan2(sin, cos);
  const from = turn(s.a0 - tilt);
  const cuts = [0, 1];
  for (let q = 1; q < 10; q += 2) {
    for (const way of [1, -1]) {
      const t = ((q * Math.PI) / 2) * way - from;
      if (t / s.sweep > 0 && t / s.sweep < 1) cuts.push(t / s.sweep);
    }
  }
  cuts.sort((a, b) => a - b);
  return cuts.slice(1).flatMap((t, i) => {
    const part = segPart(s, cuts[i] as number, t);
    let [a, b] = [spin(segStart(part)), spin(segEnd(part))];
    if (a[1] > b[1]) [a, b] = [b, a];
    if (a[1] === b[1]) return [];
    // Judged by the middle: both ends of a half circle lie right above each other.
    const side = spin(segAt(part, 0.5))[0] >= c[0] ? 1 : -1;
    return [
      {
        y0: a[1],
        y1: b[1],
        x: (y: number) =>
          c[0] + side * Math.sqrt(Math.max(0, (s.r - (y - c[1])) * (s.r + (y - c[1])))),
      },
    ];
  });
}

export interface HatchLines {
  lines: [P, P][];
  /** The spacing was widened this many times, because the area would have been solid ink. */
  thinned: number;
}

/**
 * The lines of a pattern inside an area. `size` is the spacing in millimetres of the drawing, `o`
 * the point the pattern is laid out from, so that neighbouring areas match.
 */
export function hatchLines(
  region: Region,
  families: readonly Family[],
  size: number,
  angle: number,
  o: P,
): HatchLines {
  const segs = region.flat();
  const lines: [P, P][] = [];
  let thinned = 1;
  if (segs.length === 0 || !(size > 0)) return { lines, thinned };
  const [hc, hs] = [Math.cos(rad(angle)), Math.sin(rad(angle))];
  for (const f of families) {
    const a = rad(angle + f.angle);
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const base: P = [
      o[0] + (f.at[0] * hc - f.at[1] * hs) * size,
      o[1] + (f.at[0] * hs + f.at[1] * hc) * size,
    ];
    const parts = segs.flatMap((s) => climbs(s, cos, sin, base)).sort((p, q) => p.y0 - q.y0);
    if (parts.length === 0) continue;
    const low = (parts[0] as (typeof parts)[0]).y0;
    const high = parts.reduce((m, p) => Math.max(m, p.y1), -Infinity);
    let step = f.step[1] * size;
    const dense = Math.ceil((high - low) / step / MOST_LINES);
    if (dense > 1) {
      step *= dense;
      thinned = Math.max(thinned, dense);
    }
    const period = (f.dash ?? []).reduce((sum, d) => sum + Math.abs(d), 0) * size;
    let next = 0;
    let open: typeof parts = [];
    for (let n = Math.ceil(low / step); n * step <= high; n++) {
      const y = n * step;
      while (next < parts.length && (parts[next] as (typeof parts)[0]).y0 <= y) {
        open.push(parts[next] as (typeof parts)[0]);
        next++;
      }
      // Lower end in, upper end out: a corner on the line counts once.
      open = open.filter((p) => p.y1 > y);
      const xs = open.map((p) => p.x(y)).sort((p, q) => p - q);
      const out = (x0: number, x1: number) =>
        lines.push([
          [base[0] + x0 * cos - y * sin, base[1] + x0 * sin + y * cos],
          [base[0] + x1 * cos - y * sin, base[1] + x1 * sin + y * cos],
        ]);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const [x0, x1] = [xs[i] as number, xs[i + 1] as number];
        if (x1 - x0 < size * 1e-6) continue;
        if (!f.dash || lines.length > MOST_DASHES) {
          if (!f.dash) out(x0, x1);
          continue;
        }
        const shift = n * f.step[0] * size;
        for (let k = Math.floor((x0 - shift) / period); k * period + shift < x1; k++) {
          let x = k * period + shift;
          for (const d of f.dash) {
            const to = x + Math.abs(d) * size;
            if (d >= 0) {
              const [p, q] = [Math.max(x, x0), Math.min(to, x1)];
              if (q > p || (d === 0 && x >= x0 && x <= x1)) out(p, q);
            }
            x = to;
          }
          if (lines.length > MOST_DASHES) break;
        }
      }
    }
  }
  return { lines, thinned };
}
