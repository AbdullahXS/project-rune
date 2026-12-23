import type { BezierPath, ParticlesProps, Vec2 } from "@rune/document";
import { mixColor, numberAt, pathAt, positionAt, type Rgba, vecAt } from "./interpolate.ts";
import { hash } from "./noise.ts";
import { type Cubic, cubicAtLength, cubicLength, mix } from "./path.ts";
import { streamOf } from "./stream.ts";

/**
 * Particles at one moment, worked out directly from their births (ADR-0020, stage 4). The number a
 * particle has in the stream decides everything random about it, so any frame can come first.
 */
export interface ParticleField {
  layerId: string;
  /** Composition time at which the stream begins: `start - prewarm` of the layer. */
  begin: number;
  time: number;
  props: ParticlesProps;
  /** Stops of `colorOverLife`, tokens looked up. */
  colors: { t: number; v: Rgba }[];
}

/** Points of another layer that give off particles. */
export interface EmitterPoints {
  /** x and y of each point, in pixels of the particle layer. */
  places: Float32Array;
  /** Red, green, blue and opacity of each point, 0-1, not premultiplied. */
  colors: Float32Array;
  /** Ascending, 0-1: how far along the way of the sweep each point lies. */
  along: Float32Array;
}

/** How many numbers a particle takes in `ParticleBatch.data`. */
export const PARTICLE_STRIDE = 12;

/**
 * x, y, size, rotation (radians), red, green, blue, opacity (not premultiplied), streak x, streak y
 * (from its head back to its tail), picture (index in `look.assetIds`), nearness (-1 to 1).
 * In drawing order: far before near, then old before young.
 */
export interface ParticleBatch {
  count: number;
  data: Float32Array;
}

const RAD = Math.PI / 180;
/** What a random number is for. New uses get new numbers, so old projects keep their picture. */
const PICK = {
  life: 1,
  speed: 2,
  angle: 3,
  size: 4,
  rotation: 5,
  spin: 6,
  x: 7,
  y: 8,
  depth: 9,
  picture: 10,
  admit: 11,
  color: 12,
} as const;

interface Mover {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** `points` is needed when the particles come from another layer; without it there are none. */
export function particlesAt(field: ParticleField, points?: EmitterPoints): ParticleBatch {
  const { props: p, begin, time } = field;
  const now = time - begin;
  const stream = streamOf(p, begin);
  const oldest = now - p.life[1];
  const place = placer(field, points);
  const flow = p.turbulence && {
    amount: numberAt(p.turbulence.amount, time),
    scale: p.turbulence.scale,
    phase: now * p.turbulence.speed,
  };
  const drag = p.drag ?? 0;
  const [gx, gy] = p.gravity ?? [0, 0];
  const looks = p.look.kind === "asset" ? p.look.assetIds.length : 1;
  const streak = p.look.kind === "streak" ? p.look.length : 0;
  const turn = p.rotation ?? ZERO;
  const spin = p.spin ?? ZERO;
  const rows: number[] = [];

  /** Where a particle is `age` seconds after its birth, and how fast it goes. */
  const travel = (m: Mover, grow: number, age: number): Mover => {
    // Slowed by drag, and pulled by a force: the exact solution, however long the age.
    const fade = Math.exp(-drag * age);
    const reach = drag > 1e-6 ? (1 - fade) / drag : age;
    const fall = drag > 1e-6 ? (age - reach) / drag : (age * age) / 2;
    return {
      x: m.x + (m.vx * reach + gx * fall) * grow,
      y: m.y + (m.vy * reach + gy * fall) * grow,
      vx: (m.vx * fade + gx * reach) * grow,
      vy: (m.vy * fade + gy * reach) * grow,
    };
  };

  const add = (id: number, set: number, birth: number) => {
    // The stream decides who is born; at the very moment of birth the two may differ by a hair.
    const age = Math.max(0, now - birth);
    const random = (use: number) => hash(id, use + set * 32, p.seed);
    const life = mix(p.life[0], p.life[1], random(PICK.life));
    if (age >= life) return;
    const from = place(begin + birth, random);
    if (!from) return;
    const near = p.depth ? (random(PICK.depth) * 2 - 1) * p.depth : 0;
    const grow = 2 ** near;
    const angle =
      numberAt(p.direction, begin + birth) +
      (random(PICK.angle) - 0.5) * numberAt(p.spread, begin + birth);
    const speed = mix(p.speed[0], p.speed[1], random(PICK.speed));
    const start: Mover = {
      x: from.x,
      y: from.y,
      vx: Math.cos(angle * RAD) * speed + from.vx,
      vy: Math.sin(angle * RAD) * speed + from.vy,
    };
    const at = travel(start, grow, age);
    if (flow && flow.amount > 0) {
      const ramp = age < 1 ? age * age * (3 - 2 * age) : 1;
      const reach = flow.amount * ramp * grow;
      const [x, y] = [at.x / flow.scale, at.y / flow.scale];
      at.x += drift(x, y, flow.phase, p.seed) * reach;
      at.y += drift(x, y, flow.phase, p.seed + 1) * reach;
    }
    const part = age / life;
    const color = p.oneColor
      ? (field.colors[Math.floor(random(PICK.color) * field.colors.length)] as { v: Rgba }).v
      : rampAt(field.colors, part, mixColor);
    const opacity = p.opacityOverLife ? rampAt(p.opacityOverLife, part, mix) : 1;
    const tint = from.color ?? WHITE;
    const back = Math.min(age, streak);
    rows.push(
      at.x,
      at.y,
      mix(p.size[0], p.size[1], random(PICK.size)) *
        (p.sizeOverLife ? rampAt(p.sizeOverLife, part, mix) : 1) *
        grow,
      (mix(turn[0], turn[1], random(PICK.rotation)) +
        mix(spin[0], spin[1], random(PICK.spin)) * age) *
        RAD,
      color[0] * tint[0],
      color[1] * tint[1],
      color[2] * tint[2],
      color[3] * tint[3] * opacity,
      -at.vx * back,
      -at.vy * back,
      Math.min(looks - 1, Math.floor(random(PICK.picture) * looks)),
      near,
    );
  };

  for (const [i, burst] of stream.bursts.entries()) {
    if (burst.t > now || burst.t <= oldest) continue;
    for (let n = 0; n < burst.count; n++) add(n, i + 1, burst.t);
  }
  const last = stream.born(now);
  for (let n = stream.born(oldest); n < last; n++) add(n, 0, stream.birth(n));

  return {
    count: rows.length / PARTICLE_STRIDE,
    data: p.depth ? byNearness(rows) : new Float32Array(rows),
  };
}

const WHITE: Rgba = [1, 1, 1, 1];
const ZERO = [0, 0] as const;

function byNearness(rows: readonly number[]): Float32Array {
  const count = rows.length / PARTICLE_STRIDE;
  const near = (i: number) => rows[i * PARTICLE_STRIDE + PARTICLE_STRIDE - 1] as number;
  const order = Array.from({ length: count }, (_, i) => i).sort(
    (a, b) => near(a) - near(b) || a - b,
  );
  const data = new Float32Array(rows.length);
  for (const [to, from] of order.entries()) {
    const at = from * PARTICLE_STRIDE;
    for (let k = 0; k < PARTICLE_STRIDE; k++)
      data[to * PARTICLE_STRIDE + k] = rows[at + k] as number;
  }
  return data;
}

/** Value of a ramp at `x` in 0-1; before the first and after the last stop it stays. */
export function rampAt<T>(
  stops: readonly { t: number; v: T }[],
  x: number,
  between: (a: T, b: T, k: number) => T,
): T {
  let i = 0;
  while (i < stops.length && (stops[i] as { t: number }).t <= x) i++;
  const b = stops[i];
  const a = stops[i - 1];
  if (!a || !b) return ((a ?? b) as { v: T }).v;
  return between(a.v, b.v, (x - a.t) / (b.t - a.t));
}

interface Birthplace extends Mover {
  color?: Rgba;
}
type Placer = (t: number, random: (use: number) => number) => Birthplace | null;

/** Where new particles start at composition time `t`, and the movement they take from the emitter. */
function placer({ props }: ParticleField, points: EmitterPoints | undefined): Placer {
  const { shape, position, inherit = 0 } = props.emitter;
  const moves = inherit !== 0 && (position.keys?.length ?? 0) > 1;
  const from = (t: number, x: number, y: number, color?: Rgba): Birthplace => {
    const at = positionAt(position, t);
    let v: Vec2 = [0, 0];
    if (moves) {
      const h = 1 / 240;
      const [a, b] = [positionAt(position, t - h), positionAt(position, t + h)];
      v = [((b[0] - a[0]) / (2 * h)) * inherit, ((b[1] - a[1]) / (2 * h)) * inherit];
    }
    return { x: at[0] + x, y: at[1] + y, vx: v[0], vy: v[1], ...(color && { color }) };
  };
  switch (shape.kind) {
    case "point":
      return (t) => from(t, 0, 0);
    case "box":
      return (t, random) => {
        const [w, h] = vecAt(shape.size, t);
        return from(t, (random(PICK.x) - 0.5) * w, (random(PICK.y) - 0.5) * h);
      };
    case "ellipse":
      return (t, random) => {
        const [w, h] = vecAt(shape.size, t);
        const turn = random(PICK.x) * Math.PI * 2;
        const out = shape.edge ? 0.5 : Math.sqrt(random(PICK.y)) / 2;
        return from(t, Math.cos(turn) * out * w, Math.sin(turn) * out * h);
      };
    case "path": {
      const still = shape.path.keys ? null : along(shape.path.v);
      const moments = new Map<number, ReturnType<typeof along>>();
      return (t, random) => {
        // A changing path is taken in steps, so many births share one measured outline.
        const step = Math.round(t * 120);
        let line = still ?? moments.get(step);
        if (!line) {
          line = along(pathAt(shape.path, step / 120));
          moments.set(step, line);
        }
        return from(t, ...line(random(PICK.x)));
      };
    }
    case "layer": {
      if (!points || points.along.length === 0) return () => null;
      const { sweep } = shape;
      const crowd = sweep ? densestBand(points.along, sweep.width) : 0;
      return (t, random) => {
        let first = 0;
        let end = points.along.length;
        if (sweep) {
          const line = numberAt(sweep.progress, t) * (1 + sweep.width) - sweep.width / 2;
          first = lowerBound(points.along, line - sweep.width / 2);
          end = lowerBound(points.along, line + sweep.width / 2);
          // Fewer points under the line give off fewer particles, so a gap stays a gap.
          if (random(PICK.admit) * crowd >= end - first) return null;
        }
        const i = Math.min(end - 1, first + Math.floor(random(PICK.x) * (end - first)));
        const c = points.colors.subarray(i * 4, i * 4 + 4);
        return from(
          t,
          points.places[i * 2] as number,
          points.places[i * 2 + 1] as number,
          shape.color
            ? [c[0] as number, c[1] as number, c[2] as number, c[3] as number]
            : undefined,
        );
      };
    }
  }
}

function lowerBound(sorted: Float32Array, value: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const middle = (lo + hi) >> 1;
    if ((sorted[middle] as number) < value) lo = middle + 1;
    else hi = middle;
  }
  return lo;
}

/** Most points that can lie under a line of this width. */
function densestBand(sorted: Float32Array, width: number): number {
  let most = 1;
  let first = 0;
  for (let i = 0; i < sorted.length; i++) {
    while ((sorted[first] as number) <= (sorted[i] as number) - width) first++;
    most = Math.max(most, i - first + 1);
  }
  return most;
}

/** Points along an outline by share of its length. */
function along(path: BezierPath): (share: number) => Vec2 {
  const { points, closed } = path;
  const pieces: { curve: Cubic; length: number }[] = [];
  let total = 0;
  for (let i = 0; i < (closed ? points.length : points.length - 1); i++) {
    const a = points[i] as BezierPath["points"][number];
    const b = points[(i + 1) % points.length] as BezierPath["points"][number];
    const [ox, oy] = a.o ?? ZERO;
    const [ix, iy] = b.i ?? ZERO;
    const curve: Cubic = [a.p, [a.p[0] + ox, a.p[1] + oy], [b.p[0] + ix, b.p[1] + iy], b.p];
    const length = cubicLength(curve);
    pieces.push({ curve, length });
    total += length;
  }
  if (total === 0) return () => points[0]?.p ?? [0, 0];
  return (share) => {
    let left = share * total;
    for (const { curve, length } of pieces) {
      if (left <= length && length > 0) return cubicAtLength(curve, left / length);
      left -= length;
    }
    return (pieces.at(-1) as { curve: Cubic }).curve[3];
  };
}

/** Smooth random field between about -1 and 1, with a finer one on top. */
const drift = (x: number, y: number, z: number, seed: number) =>
  (field3(x, y, z, seed) + field3(x * 2.03, y * 2.03, z * 1.7, seed + 77) * 0.5) / 1.5;

function field3(x: number, y: number, z: number, seed: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const soft = (f: number) => f * f * f * (f * (f * 6 - 15) + 10);
  const [u, v, w] = [soft(x - i), soft(y - j), soft(z - k)];
  const row = (b: number, c: number) => {
    const s = Math.imul(c, 0x1f123bb5) + seed;
    return mix(hash(i, b, s), hash(i + 1, b, s), u);
  };
  const plane = (c: number) => mix(row(j, c), row(j + 1, c), v);
  return mix(plane(k), plane(k + 1), w) * 2 - 1;
}
