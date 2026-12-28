/** The outlines of a HATCH: polylines, or edges of four kinds. */
import { arcsAlong, ellipse, spline } from "./fit-arcs.ts";
import { bulgeSeg, dist, type P, rad, type Seg, segEnd, segStart, TAU, turn } from "./geom.ts";

const MOST_EDGES = 20_000;

export function boundaryLoops(codes: readonly number[], values: readonly string[]): Seg[][] {
  let i = codes.indexOf(91);
  if (i < 0) return [];
  const value = (k: number) => {
    const n = Number.parseFloat(values[k] ?? "");
    return Number.isFinite(n) ? n : 0;
  };
  const loopCount = Math.min(MOST_EDGES, value(i));
  i++;
  /** The next value when it has this code. */
  const take = (code: number, other = 0): number => (codes[i] === code ? value(i++) : other);
  const point = (code: number): P => [take(code), take(code + 10)];
  const out: Seg[][] = [];
  let total = 0;
  for (let l = 0; l < loopCount && i < codes.length; l++) {
    while (i < codes.length && codes[i] !== 92) {
      // The pattern follows the last outline.
      if (codes[i] === 75 || codes[i] === 98) return out;
      i++;
    }
    const flags = take(92);
    const loop: Seg[] = [];
    if (flags & 2) {
      const bulges = take(72) === 1;
      const closed = take(73, 1) === 1;
      const n = Math.min(MOST_EDGES, take(93));
      const points: [P, number][] = [];
      for (let k = 0; k < n && codes[i] === 10; k++)
        points.push([point(10), bulges ? take(42) : 0]);
      points.forEach(([p, b], k) => {
        const next = points[(k + 1) % points.length];
        if (next && (closed || k < points.length - 1) && dist(p, next[0]) > 0)
          loop.push(bulgeSeg(p, next[0], b));
      });
    } else {
      const n = Math.min(MOST_EDGES, take(93));
      for (let k = 0; k < n && codes[i] === 72; k++) {
        const kind = take(72);
        if (kind === 1) loop.push({ k: "l", a: point(10), b: point(11) });
        else if (kind === 2 || kind === 3) {
          const c = point(10);
          const major = kind === 3 ? point(11) : ([0, 0] as P);
          const r = take(40);
          const [a, b] = [take(50), take(51)];
          const ccw = take(73, 1) === 1;
          // Clockwise edges have their angles measured the other way round.
          const from = rad(ccw ? a : -a);
          const swing = turn(rad(b - a)) || TAU;
          if (kind === 2) loop.push({ k: "a", c, r, a0: from, sweep: ccw ? swing : -swing });
          else {
            const curve = ellipse(c, major, r);
            const size = Math.hypot(...major);
            const edge = arcsAlong(curve, from, from + swing, Math.max(1e-6, size * 1e-5), 2000);
            const back = (s: Seg): Seg =>
              s.k === "l"
                ? { k: "l", a: s.b, b: s.a }
                : { ...s, a0: s.a0 + s.sweep, sweep: -s.sweep };
            loop.push(
              ...(ccw
                ? edge
                : arcsAlong(curve, from - swing, from, Math.max(1e-6, size * 1e-5), 2000)
                    .reverse()
                    .map(back)),
            );
          }
        } else if (kind === 4) {
          const degree = Math.max(1, Math.min(11, take(94)));
          const rational = take(73);
          take(74);
          const [nk, np] = [Math.min(MOST_EDGES, take(95)), Math.min(MOST_EDGES, take(96))];
          const knots: number[] = [];
          while (knots.length < nk && codes[i] === 40) knots.push(take(40));
          const [points, weights]: [P[], number[]] = [[], []];
          while (points.length < np && codes[i] === 10) {
            points.push(point(10));
            if (codes[i] === 42) weights.push(take(42));
          }
          if (knots.length === points.length + degree + 1 && points.length > degree) {
            const curve = spline(degree, knots, points, rational ? weights : undefined);
            for (let s = degree; s < points.length; s++) {
              const [a, b] = [knots[s] as number, knots[s + 1] as number];
              if (b > a) loop.push(...arcsAlong(curve, a, b - (b - a) * 1e-9, 1e-3, 500));
            }
          }
        } else break;
      }
      // Files leave tiny gaps between edges; a missing last side is drawn straight.
      const [first, last] = [loop[0], loop.at(-1)];
      if (first && last && loop.length > 1) {
        const [a, b] = [segEnd(last), segStart(first)];
        if (dist(a, b) > 1e-6) loop.push({ k: "l", a, b });
      }
    }
    total += loop.length;
    if (loop.length > 0) out.push(loop);
    if (total > MOST_EDGES) break;
  }
  return out;
}
