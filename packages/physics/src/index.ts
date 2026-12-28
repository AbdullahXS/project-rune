/**
 * Bodies that fall, collide and come to rest. Rapier in its build that gives the same numbers on
 * every computer, in steps of fixed length, bodies in a fixed order: the same scene always falls
 * the same way.
 */
import RAPIER from "@dimforge/rapier3d-deterministic-compat";
import type { Quat, V3 } from "./turn.ts";

export type BodyForm =
  | { kind: "ball"; radius: number }
  /** Outlines without hollows, one per part. Points around the body's own middle. */
  | { kind: "hulls"; parts: Float32Array[] }
  /** The surface itself, hollows and all. Only for what others fall on. */
  | { kind: "surface"; points: Float32Array; index: Uint32Array };

export interface PhysicsBody {
  id: string;
  /** What stands may still follow its keyframes, and pushes what is in the way. */
  moves: boolean;
  form: BodyForm;
  position: V3;
  turn: Quat;
  /** Units, and degrees around each axis, per second. */
  velocity?: V3;
  spin?: V3;
  /** 0 to 1. */
  bounce: number;
  friction: number;
  /** Against a body of the same size. */
  weight: number;
  /** Places of a standing body, seven numbers per frame. */
  path?: Float32Array;
}
export interface PhysicsWorld {
  bodies: PhysicsBody[];
  fps: number;
  /** At most so many; it ends sooner when everything has come to rest. */
  frames: number;
  /** Units per second, per second, downwards. */
  gravity: number;
  /** Height of an endless floor. */
  floor: number | null;
}
export interface PhysicsResult {
  /** Frames after the first. */
  frames: number;
  rested: boolean;
  /** Seven numbers per frame, the first being the start. */
  poses: Map<string, Float32Array>;
}

/** Scenes have units of about a centimetre. */
const METRE = 100;
const STEPS_PER_SECOND = 120;
export const MOST_BODIES = 2000;
const MOST_POINTS = 200;

let ready: Promise<void> | null = null;
/** Must have resolved before `simulate`. */
export const loadPhysics = () => {
  ready ??= RAPIER.init();
  return ready;
};

/** Directions spread evenly over a ball, with the axes and corners first. */
const WAYS: V3[] = (() => {
  const out: V3[] = [];
  for (let x = -1; x <= 1; x++) {
    for (let y = -1; y <= 1; y++) {
      for (let z = -1; z <= 1; z++) if (x || y || z) out.push([x, y, z]);
    }
  }
  const rest = MOST_POINTS - out.length;
  for (let i = 0; i < rest; i++) {
    const y = 1 - (2 * i + 1) / rest;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963229728653;
    out.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  return out;
})();

/** The outermost points: enough for the outline, however fine the surface is. */
export function outermost(points: Float32Array): Float32Array {
  if (points.length <= MOST_POINTS * 3) return points;
  const kept = new Set<number>();
  for (const [x, y, z] of WAYS) {
    let best = 0;
    let most = -Infinity;
    for (let i = 0; i < points.length; i += 3) {
      const d = points[i]! * x + points[i + 1]! * y + points[i + 2]! * z;
      if (d > most) {
        most = d;
        best = i;
      }
    }
    kept.add(best);
  }
  return Float32Array.from(
    [...kept].sort((a, b) => a - b).flatMap((i) => [...points.subarray(i, i + 3)]),
  );
}

/** The box around points, never thinner than a five-hundredth of its length: for sheets. */
function boxAround(points: Float32Array): RAPIER.ColliderDesc | null {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => {
    low[i % 3] = Math.min(low[i % 3]!, v);
    high[i % 3] = Math.max(high[i % 3]!, v);
  });
  const half = low.map((v, k) => (high[k]! - v) / 2);
  const long = Math.max(...half);
  if (!(long > 0)) return null;
  const [x, y, z] = half.map((v) => Math.max(v, long / 500)) as V3;
  const [a, b, c] = low.map((v, k) => (v + high[k]!) / 2) as V3;
  return RAPIER.ColliderDesc.cuboid(x, y, z).setTranslation(a, b, c);
}

const flat = (points: Float32Array) => {
  const size = [0, 1, 2].map((k) => {
    let [low, high] = [Infinity, -Infinity];
    for (let i = k; i < points.length; i += 3) {
      low = Math.min(low, points[i]!);
      high = Math.max(high, points[i]!);
    }
    return high - low;
  });
  return Math.min(...size) < Math.max(...size) / 1000;
};

function colliders(form: BodyForm): RAPIER.ColliderDesc[] {
  if (form.kind === "ball") return [RAPIER.ColliderDesc.ball(form.radius)];
  if (form.kind === "surface") {
    const fix = RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES;
    return [RAPIER.ColliderDesc.trimesh(form.points, form.index, fix)];
  }
  return form.parts.flatMap((points) => {
    const few = outermost(points);
    const made = flat(few) ? null : RAPIER.ColliderDesc.convexHull(few);
    return made ?? boxAround(few) ?? [];
  });
}

export function simulate(world: PhysicsWorld, onProgress?: (done: number) => void): PhysicsResult {
  const { bodies, fps, frames, gravity, floor } = world;
  if (bodies.length > MOST_BODIES) throw new Error("Too many bodies.");
  const sim = new RAPIER.World({ x: 0, y: -gravity, z: 0 });
  try {
    const steps = Math.max(1, Math.ceil(STEPS_PER_SECOND / fps));
    sim.timestep = 1 / (fps * steps);
    sim.lengthUnit = METRE;
    sim.numSolverIterations = 8;
    if (floor !== null) {
      // Thick, so that nothing is pushed through.
      const wide = 1e5;
      const ground = RAPIER.ColliderDesc.cuboid(wide, METRE * 10, wide)
        .setTranslation(0, floor - METRE * 10, 0)
        .setFriction(0.6);
      sim.createCollider(ground);
    }
    const made = bodies.map((body) => {
      const { position, turn, velocity, spin } = body;
      const desc = body.moves
        ? RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true)
        : body.path
          ? RAPIER.RigidBodyDesc.kinematicPositionBased()
          : RAPIER.RigidBodyDesc.fixed();
      desc.setTranslation(...position);
      desc.setRotation({ x: turn[0], y: turn[1], z: turn[2], w: turn[3] });
      if (body.moves && velocity) desc.setLinvel(...velocity);
      if (body.moves && spin) {
        const [x, y, z] = spin.map((d) => (d * Math.PI) / 180) as V3;
        desc.setAngvel({ x, y, z });
      }
      const rigid = sim.createRigidBody(desc);
      for (const shape of colliders(body.form)) {
        shape
          .setRestitution(body.bounce)
          // A ball that bounces does so on any floor.
          .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
          .setFriction(body.friction)
          .setDensity(body.weight);
        sim.createCollider(shape, rigid);
      }
      return { body, rigid };
    });
    const moving = made.filter((m) => m.body.moves);
    const driven = made.filter((m) => !m.body.moves && m.body.path);
    const poses = new Map(moving.map((m) => [m.body.id, new Float32Array((frames + 1) * 7)]));
    const note = (frame: number) => {
      for (const { body, rigid } of moving) {
        const [p, r] = [rigid.translation(), rigid.rotation()];
        poses.get(body.id)!.set([p.x, p.y, p.z, r.x, r.y, r.z, r.w], frame * 7);
      }
    };
    const lastMove = Math.max(0, ...driven.map((d) => lastChange(d.body.path!)));
    note(0);
    let frame = 0;
    let rested = false;
    while (frame < frames && !rested) {
      for (let s = 1; s <= steps; s++) {
        for (const { body, rigid } of driven) follow(rigid, body.path!, frame + s / steps);
        sim.step();
      }
      frame++;
      note(frame);
      rested = frame >= lastMove && moving.every((m) => m.rigid.isSleeping());
      if (frame % 8 === 0) onProgress?.(frame / frames);
    }
    for (const [id, all] of poses) poses.set(id, all.slice(0, (frame + 1) * 7));
    return { frames: frame, rested, poses };
  } finally {
    sim.free();
  }
}

/** The last frame at which a driven body still moves. */
function lastChange(path: Float32Array): number {
  for (let f = path.length / 7 - 1; f > 0; f--) {
    for (let k = 0; k < 7; k++) if (path[f * 7 + k] !== path[f * 7 - 7 + k]) return f;
  }
  return 0;
}

function follow(rigid: RAPIER.RigidBody, path: Float32Array, at: number) {
  const last = path.length / 7 - 1;
  const a = Math.min(last, Math.floor(at));
  const b = Math.min(last, a + 1);
  const k = Math.min(1, at - a);
  const v = (i: number) => path[a * 7 + i]! + (path[b * 7 + i]! - path[a * 7 + i]!) * k;
  // Neighbouring frames lie close together; the shorter way round is the one with the same sign.
  let dot = 0;
  for (let i = 3; i < 7; i++) dot += path[a * 7 + i]! * path[b * 7 + i]!;
  const s = dot < 0 ? -1 : 1;
  const q = [3, 4, 5, 6].map((i) => path[a * 7 + i]! * (1 - k) + path[b * 7 + i]! * s * k);
  const size = Math.hypot(...q) || 1;
  rigid.setNextKinematicTranslation({ x: v(0), y: v(1), z: v(2) });
  rigid.setNextKinematicRotation({
    x: q[0]! / size,
    y: q[1]! / size,
    z: q[2]! / size,
    w: q[3]! / size,
  });
}

export * from "./keys.ts";
