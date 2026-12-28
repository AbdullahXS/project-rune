/** The way of a body as few keyframes, straight lines between them. */
export type { BodyForm, PhysicsBody, PhysicsWorld } from "./index.ts";
export * from "./turn.ts";

import { apart, between, fromDegrees, type Quat, toDegrees, type V3 } from "./turn.ts";

export interface Key {
  t: number;
  v: V3;
}
export interface Way {
  position: Key[];
  rotation: Key[];
}

/**
 * Leaves out what a straight line between the rest already shows, starting from both ends and
 * adding the worst place until none is off by more than `most` (Ramer 1972, Douglas 1973, with the
 * error at equal times instead of the distance to a line).
 */
export function fewest(
  count: number,
  off: (i: number, a: number, b: number) => number,
  most: number,
): number[] {
  const keep = new Uint8Array(count);
  keep[0] = keep[count - 1] = 1;
  const work: [number, number][] = [[0, count - 1]];
  while (work.length) {
    const [a, b] = work.pop()!;
    let worst = most;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const e = off(i, a, b);
      if (e > worst) {
        worst = e;
        at = i;
      }
    }
    if (at < 0) continue;
    keep[at] = 1;
    work.push([a, at], [at, b]);
  }
  return Array.from(keep.keys()).filter((i) => keep[i]);
}

const mix = (a: V3, b: V3, k: number) => a.map((v, i) => v + (b[i]! - v) * k) as V3;

/**
 * `poses` has seven numbers per frame, place and rotation. `reach` is how far the body goes from
 * its middle: the same turn moves a large one further. `most` is the largest error, in units.
 */
export function wayOf(
  poses: ArrayLike<number>,
  {
    start,
    fps,
    reach,
    most,
    turn,
  }: { start: number; fps: number; reach: number; most: number; turn: V3 },
): Way {
  const count = Math.floor(poses.length / 7);
  const place = (i: number) => [0, 1, 2].map((k) => poses[i * 7 + k]!) as V3;
  const quat = (i: number) => [3, 4, 5, 6].map((k) => poses[i * 7 + k]!) as Quat;
  const tidy = (v: V3, n: number) => v.map((x) => Math.round(x * n) / n || 0) as V3;
  const time = (i: number) => Math.round((start + i / fps) * 1e6) / 1e6;

  const position = fewest(
    count,
    (i, a, b) => {
      const line = mix(place(a), place(b), (i - a) / (b - a));
      return Math.hypot(...place(i).map((v, k) => v - line[k]!));
    },
    most,
  ).map((i) => ({ t: time(i), v: tidy(place(i), 1e3) }));

  // Degrees around three axes can swing wildly from one frame to the next where the body itself
  // turns evenly; there the frame is divided.
  const degrees = Math.max(0.02, (most / Math.max(reach, 1e-6)) * (180 / Math.PI));
  const list: { at: number; q: Quat; v: V3 }[] = [];
  const add = (at: number, q: Quat) => {
    list.push({ at, q, v: toDegrees(q, list.at(-1)?.v ?? turn) });
  };
  const fill = (a: number, p: Quat, b: number, q: Quat, deep: number) => {
    const from = list.at(-1)!.v;
    const half = between(p, q, 0.5);
    if (
      deep < 5 &&
      apart(fromDegrees(mix(from, toDegrees(q, from), 0.5)), half) > Math.max(1, degrees)
    ) {
      const m = (a + b) / 2;
      fill(a, p, m, half, deep + 1);
      fill(m, half, b, q, deep + 1);
    } else add(b, q);
  };
  if (count) add(0, quat(0));
  for (let i = 1; i < count; i++) fill(i - 1, quat(i - 1), i, quat(i), 0);
  const rotation = fewest(
    list.length,
    (i, a, b) => {
      const [p, q, r] = [list[a]!, list[b]!, list[i]!];
      return apart(fromDegrees(mix(p.v, q.v, (r.at - p.at) / (q.at - p.at))), r.q);
    },
    degrees,
  ).map((i) => ({ t: time(list[i]!.at), v: tidy(list[i]!.v, 1e4) }));
  return { position, rotation };
}
