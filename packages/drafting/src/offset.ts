/**
 * Parallel outlines of lines and arcs, exact: an arc stays an arc. Every side is moved, gaps at
 * outer corners are closed with arcs, the result is cut wherever it crosses itself, and only the
 * parts that really keep the distance stay. This holds where moving corners along their bisector
 * fails (sides that vanish, outlines that fall apart) and, unlike polygon clippers, adds no facets.
 */
import {
  type ArcSeg,
  add,
  angleOf,
  areaUnder,
  boxAt,
  cross,
  crossings,
  dist,
  dot,
  isFull,
  left,
  mul,
  nearest,
  nearFor,
  type P,
  type Seg,
  segAt,
  segBox,
  segEnd,
  segLength,
  segPart,
  segStart,
  segTangent,
  sub,
  turn,
} from "./geom.ts";
import { BoxTree } from "./tree.ts";

export interface Path {
  segs: Seg[];
  closed: boolean;
}

/** One side moved to its left; null when an arc shrinks to nothing. */
function shifted(s: Seg, d: number): Seg | null {
  if (s.k === "l") {
    const n = mul(left(segTangent(s, 0)), d);
    return { k: "l", a: add(s.a, n), b: add(s.b, n) };
  }
  const r = s.sweep > 0 ? s.r - d : s.r + d;
  return r > nearFor(s.c) ? { ...s, r } : null;
}

const arcBetween = (c: P, a: P, b: P, ccw: boolean): ArcSeg => {
  const a0 = angleOf(sub(a, c));
  const swing = turn(angleOf(sub(b, c)) - a0);
  return { k: "a", c, r: dist(a, c), a0, sweep: ccw ? swing : swing - Math.PI * 2 };
};

interface Raw {
  seg: Seg;
  /** The corner of the original that this arc goes round. */
  corner?: P;
}

export function offsetPath(path: Path, by: number, corners: "sharp" | "round" = "sharp"): Path[] {
  const { segs, closed } = path;
  const first = segs[0];
  if (!first || by === 0) return segs.length ? [path] : [];
  const near = Math.max(nearFor(segStart(first)), Math.abs(by) * 1e-9);
  if (segs.length === 1 && (!closed || (first.k === "a" && isFull(first)))) {
    const one = shifted(first, by);
    return one ? [{ segs: [one], closed }] : [];
  }

  const raw: Raw[] = [];
  const count = segs.length;
  const sides = segs.map((s) => {
    const m = shifted(s, by);
    if (m) return m;
    // Stands in for an arc that vanished, so that its neighbours stay connected; it never keeps
    // the distance and is dropped again below.
    const at = (t: number) => add(segAt(s, t), mul(left(segTangent(s, t)), by));
    return { k: "l", a: at(0), b: at(1) } as Seg;
  });
  sides.forEach((seg, i) => {
    raw.push({ seg });
    if (i === count - 1 && !closed) return;
    const next = sides[(i + 1) % count] as Seg;
    const [e, s] = [segEnd(seg), segStart(next)];
    if (dist(e, s) <= near) return;
    const corner = segEnd(segs[i] as Seg);
    raw.push({ seg: arcBetween(corner, e, s, by < 0), corner });
  });

  const tree = new BoxTree(raw.map((r) => segBox(r.seg)));
  const base = new BoxTree(segs.map(segBox));
  // At a corner that is almost smooth, a piece of length g beyond the crossing comes only g²/2d too
  // close; a wider tolerance than this would keep it and leave the outline open.
  const slack = near * 2e-4;
  const keeps = (p: P): boolean => {
    let ok = true;
    base.search(boxAt(p, Math.abs(by)), (i) => {
      ok = nearest(segs[i] as Seg, p).d >= Math.abs(by) - slack;
      return ok;
    });
    return ok;
  };
  const ends: ArcSeg[] = closed
    ? []
    : [segStart(first), segEnd(segs.at(-1) as Seg)].map((c) => ({
        k: "a",
        c,
        r: Math.abs(by),
        a0: 0,
        sweep: Math.PI * 2,
      }));

  interface Slice extends Raw {
    a: P;
    b: P;
    whole: boolean;
  }
  const slices: Slice[] = [];
  raw.forEach((r, i) => {
    const length = segLength(r.seg);
    if (length <= near) return;
    const cuts = [0, 1];
    tree.search(segBox(r.seg), (j) => {
      if (j === i) return;
      for (const h of crossings(r.seg, (raw[j] as Raw).seg)) cuts.push(h.t);
    });
    for (const end of ends) for (const h of crossings(r.seg, end)) cuts.push(h.t);
    cuts.sort((x, y) => x - y);
    let from = 0;
    for (const t of cuts) {
      if ((t - from) * length <= near * 4 || t <= 0) continue;
      const to = (1 - t) * length <= near * 4 ? 1 : t;
      if (keeps(segAt(r.seg, (from + to) / 2)) && keeps(segAt(r.seg, from + (to - from) * 0.1))) {
        const seg = segPart(r.seg, from, to);
        slices.push({
          seg,
          a: segStart(seg),
          b: segEnd(seg),
          whole: from === 0 && to === 1,
          ...(r.corner && { corner: r.corner }),
        });
      }
      from = to;
      if (to === 1) break;
    }
  });

  // Put the parts that are left end to end again.
  const starts = new BoxTree(slices.map((s) => boxAt(s.a, 0)));
  const used = new Uint8Array(slices.length);
  const fits = near * 400;
  const follow = (p: P): number => {
    let best = -1;
    let d = fits;
    starts.search(boxAt(p, fits), (i) => {
      const gap = dist((slices[i] as Slice).a, p);
      if (!used[i] && gap <= d) {
        d = gap;
        best = i;
      }
    });
    return best;
  };
  const arrives = new Set<number>();
  for (const s of slices) {
    const i = follow(s.b);
    if (i >= 0) arrives.add(i);
  }
  const out: Path[] = [];
  const order = [...slices.keys()].sort((x, y) => Number(arrives.has(x)) - Number(arrives.has(y)));
  for (const i of order) {
    if (used[i]) continue;
    const chain: Slice[] = [];
    let at = i;
    while (at >= 0) {
      used[at] = 1;
      chain.push(slices[at] as Slice);
      at = follow((slices[at] as Slice).b);
    }
    const loops = dist((chain.at(-1) as Slice).b, (chain[0] as Slice).a) <= fits;
    if (loops) {
      const o = (chain[0] as Slice).a;
      const area = Math.abs(chain.reduce((sum, s) => sum + areaUnder(s.seg, o), 0));
      const around = chain.reduce((sum, s) => sum + segLength(s.seg), 0);
      // Two sides that meet exactly leave a loop without an inside.
      if (area <= around * near * 100) continue;
    } else if (closed && chain.length < 2) continue;
    out.push({
      segs: joined(corners === "sharp" ? sharpened(chain, loops, by) : chain, loops),
      closed: loops,
    });
  }
  return out;
}

/** One side again where a crossing that did not matter cut it in two; ends that match exactly. */
function joined(chain: readonly { seg: Seg }[], loops: boolean): Seg[] {
  const out: Seg[] = [];
  for (const { seg } of chain) {
    const last = out.at(-1);
    const both = last && merged(last, seg);
    if (both) out[out.length - 1] = both;
    else out.push(last?.k === "l" && seg.k === "l" ? { k: "l", a: last.b, b: seg.b } : { ...seg });
  }
  const [first, last] = [out[0], out.at(-1)];
  const round = loops && out.length > 2 && first && last && merged(last, first);
  if (round) {
    out[0] = round;
    out.pop();
  }
  return out;
}
function merged(s: Seg, o: Seg): Seg | null {
  if (s.k === "l" && o.k === "l") {
    const [u, v] = [segTangent(s, 0), segTangent(o, 0)];
    return Math.abs(cross(u, v)) < 1e-12 && dot(u, v) > 0 ? { k: "l", a: s.a, b: o.b } : null;
  }
  if (s.k !== "a" || o.k !== "a" || s.sweep * o.sweep < 0) return null;
  const same = dist(s.c, o.c) < nearFor(s.c) && Math.abs(s.r - o.r) < nearFor(s.c);
  return same ? { ...s, sweep: s.sweep + o.sweep } : null;
}

/** Corners between straight sides become corners again instead of arcs, as far as is sensible. */
function sharpened(
  chain: { seg: Seg; corner?: P; whole: boolean }[],
  loops: boolean,
  by: number,
): { seg: Seg }[] {
  const n = chain.length;
  const out = chain.map((s) => ({ ...s, seg: { ...s.seg } as Seg }));
  const gone = new Set<number>();
  for (let i = 0; i < n; i++) {
    const arc = chain[i] as (typeof chain)[0];
    if (!arc.corner || !arc.whole || (!loops && (i === 0 || i === n - 1))) continue;
    const [p, q] = [out[(i + n - 1) % n], out[(i + 1) % n]] as [(typeof out)[0], (typeof out)[0]];
    if (p === q || p.seg.k !== "l" || q.seg.k !== "l") continue;
    const hit = crossings(p.seg, q.seg, "both")[0];
    if (!hit || dist(hit.p, arc.corner) > Math.abs(by) * 10) continue;
    p.seg = { ...p.seg, b: hit.p };
    q.seg = { ...q.seg, a: hit.p };
    gone.add(i);
  }
  return out.filter((_, i) => !gone.has(i));
}
