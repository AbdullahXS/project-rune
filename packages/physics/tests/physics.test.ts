import { beforeAll, describe, expect, it } from "vitest";
import {
  apart,
  between,
  fromDegrees,
  loadPhysics,
  outermost,
  type PhysicsBody,
  type PhysicsWorld,
  type Quat,
  simulate,
  toDegrees,
  turned,
  type V3,
  wayOf,
} from "../src/index.ts";

beforeAll(loadPhysics);

const box = (w: number, h: number, d: number) =>
  Float32Array.from(
    [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [
      (i & 1 ? w : -w) / 2,
      (i & 2 ? h : -h) / 2,
      (i & 4 ? d : -d) / 2,
    ]),
  );
const body = (id: string, set: Partial<PhysicsBody> = {}): PhysicsBody => ({
  id,
  moves: true,
  form: { kind: "hulls", parts: [box(100, 100, 100)] },
  position: [0, 200, 0],
  turn: [0, 0, 0, 1],
  bounce: 0,
  friction: 0.6,
  weight: 1,
  ...set,
});
const world = (bodies: PhysicsBody[], set: Partial<PhysicsWorld> = {}): PhysicsWorld => ({
  bodies,
  fps: 30,
  frames: 300,
  gravity: 981,
  floor: 0,
  ...set,
});
const at = (poses: Float32Array | undefined, frame: number) =>
  [...(poses ?? []).slice(frame * 7, frame * 7 + 7)] as number[];

describe("falling", () => {
  it("follows the law of gravity until something is in the way", () => {
    const { poses } = simulate(world([body("a", { position: [0, 5000, 0] })], { frames: 30 }));
    // One second: g / 2, within what steps of 1/120 s add.
    expect(5000 - at(poses.get("a"), 30)[1]!).toBeCloseTo(490.5, -1);
  });

  it("comes to rest on the floor, neither sunk in nor hovering", () => {
    const { poses, rested, frames } = simulate(
      world([body("a", { turn: fromDegrees([20, 10, 35]) })]),
    );
    expect(rested).toBe(true);
    expect(frames).toBeLessThan(300);
    expect(at(poses.get("a"), frames)[1]).toBeCloseTo(50, 0);
  });

  it("bounces as much as it is told", () => {
    const top = (bounce: number) => {
      const form = { kind: "ball" as const, radius: 50 };
      const { poses, frames } = simulate(
        world([body("a", { form, bounce, position: [0, 450, 0] })]),
      );
      const heights = Array.from({ length: frames }, (_, f) => at(poses.get("a"), f)[1]!);
      const low = heights.findIndex((h, i) => i > 0 && heights[i + 1]! > h + 1);
      return low < 0 ? 0 : Math.max(...heights.slice(low)) - 50;
    };
    expect(top(0)).toBeLessThan(5);
    // Height goes with the square of the speed that is left.
    expect(top(0.7) / 400).toBeGreaterThan(0.4);
    expect(top(0.7) / 400).toBeLessThan(0.55);
  });

  it("stacks: ten boxes let go in a tower still stand", () => {
    const boxes = Array.from({ length: 10 }, (_, i) =>
      body(`b${i}`, { position: [0, 50.5 + i * 100.5, 0] }),
    );
    const { poses, rested, frames } = simulate(world(boxes));
    expect(rested).toBe(true);
    boxes.forEach((b, i) => {
      const [x, y, z] = at(poses.get(b.id), frames) as V3;
      expect(Math.hypot(x, z)).toBeLessThan(2);
      // Each may sink a quarter of a unit into the one below: 2.3 of 950 for the topmost.
      expect(Math.abs(y - (50 + i * 100))).toBeLessThan(3);
    });
  });

  it("does not pass through a thin sheet, however fast", () => {
    const sheet = Float32Array.from([-500, 0, -500, 500, 0, -500, 500, 0, 500, -500, 0, 500]);
    const surface = {
      kind: "surface" as const,
      points: sheet,
      index: Uint32Array.of(0, 2, 1, 0, 3, 2),
    };
    const fast = body("a", {
      form: { kind: "ball", radius: 5 },
      position: [0, 3000, 0],
      velocity: [0, -30000, 0],
    });
    const still = body("s", { moves: false, form: surface, position: [0, 100, 0] });
    const { poses, frames } = simulate(world([fast, still], { floor: null, frames: 60 }));
    expect(at(poses.get("a"), frames)[1]).toBeGreaterThan(100);
  });

  it("is pushed by what follows keyframes", () => {
    const path = Float32Array.from(
      Array.from({ length: 31 }, (_, f) => [-300 + f * 10, 50, 0, 0, 0, 0, 1]).flat(),
    );
    const pusher = body("p", { moves: false, position: [-300, 50, 0], path });
    const { poses, frames } = simulate(world([body("a", { position: [0, 50, 0] }), pusher]));
    expect(at(poses.get("a"), frames)[0]).toBeGreaterThan(90);
  });

  it("falls the same way every time", () => {
    const pile = Array.from({ length: 40 }, (_, i) =>
      body(`b${i}`, {
        position: [(i % 3) * 30, 100 + i * 110, (i % 5) * 20],
        turn: fromDegrees([i * 37, i * 11, i * 71]),
        bounce: (i % 4) / 5,
      }),
    );
    const [one, two] = [simulate(world(pile)), simulate(world(pile))];
    expect(two.frames).toBe(one.frames);
    for (const [id, poses] of one.poses) expect(two.poses.get(id)).toEqual(poses);
  });

  it("keeps the outline of a fine body with few points", () => {
    const many: number[] = [];
    for (let i = 0; i < 5000; i++) {
      const y = 1 - (2 * i + 1) / 5000;
      const r = Math.sqrt(1 - y * y);
      many.push(Math.cos(i * 2.4) * r * 100, y * 50, Math.sin(i * 2.4) * r * 100);
    }
    many.push(...box(300, 20, 300));
    const few = outermost(Float32Array.from(many));
    expect(few.length / 3).toBeLessThanOrEqual(200);
    expect(Math.max(...few)).toBe(150);
    expect(Math.max(...few.filter((_, i) => i % 3 === 1))).toBeCloseTo(50, 0);
  });
});

describe("rotations in degrees", () => {
  it("come back as they were, and never jump", () => {
    let before: V3 = [0, 0, 0];
    let last = fromDegrees(before);
    const axis: V3 = [0.36, 0.48, 0.8];
    for (let i = 1; i < 400; i++) {
      const half = (i * 5 * Math.PI) / 360;
      const q: Quat = [...(axis.map((v) => v * Math.sin(half)) as V3), Math.cos(half)];
      const now = toDegrees(q, before);
      expect(apart(fromDegrees(now), q)).toBeLessThan(1e-4);
      for (let k = 0; k < 3; k++) expect(Math.abs(now[k]! - before[k]!)).toBeLessThan(60);
      expect(apart(between(last, q, 0.5), last)).toBeCloseTo(2.5, 4);
      last = q;
      before = now;
    }
    for (const y of [90, -90]) {
      const q = fromDegrees([30, y, 50]);
      expect(apart(fromDegrees(toDegrees(q, [10, 0, 0])), q)).toBeLessThan(1e-3);
    }
    expect(turned(fromDegrees([0, 0, 90]), [1, 0, 0])[1]).toBeCloseTo(1, 9);
  });
});

describe("the way as keyframes", () => {
  it("is far shorter than one key a frame and never off by more than asked", () => {
    const list = [
      body("a", { turn: fromDegrees([20, 10, 35]), position: [0, 700, 0], spin: [90, 200, 40] }),
    ];
    const { poses, frames } = simulate(world(list, { fps: 60, frames: 600 }));
    const all = poses.get("a")!;
    const reach = 87;
    const way = wayOf(all, { start: 2, fps: 60, reach, most: 0.25, turn: [20, 10, 35] });
    expect(way.position.length + way.rotation.length).toBeLessThan(frames);
    expect(way.position[0]!.t).toBe(2);
    const sample = (keys: { t: number; v: V3 }[], t: number) => {
      const i = Math.max(
        1,
        keys.findIndex((k) => k.t >= t - 1e-6),
      );
      const [a, b] = [keys[i - 1]!, keys[i]!];
      const k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
      return a.v.map((v, c) => v + (b.v[c]! - v) * k) as V3;
    };
    for (let f = 0; f <= frames; f++) {
      const p = at(all, f);
      const place = sample(way.position, 2 + f / 60);
      expect(Math.hypot(...place.map((v, k) => v - p[k]!))).toBeLessThan(0.27);
      const turn = fromDegrees(sample(way.rotation, 2 + f / 60));
      expect((apart(turn, p.slice(3) as Quat) * Math.PI * reach) / 180).toBeLessThan(0.3);
    }
  });
});
