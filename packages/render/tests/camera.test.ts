import { correction } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { CameraTracker, consensus } from "../src/track/motion.ts";
import type { Grey } from "../src/track/track.ts";

/** Footage whose camera movement is known exactly. */

const W = 480;
const H = 270;

function random(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A place with things in it: soft blobs and hard-edged blocks over a large plane. */
const WORLD = 900;
const world = (() => {
  const next = random(7);
  const data = new Float32Array(WORLD * WORLD).fill(0.45);
  for (let i = 0; i < 2600; i++) {
    const [x, y] = [next() * WORLD, next() * WORLD];
    const [w, h, v] = [4 + next() * 22, 4 + next() * 22, next()];
    for (let b = Math.floor(y); b < Math.min(WORLD, y + h); b++) {
      for (let a = Math.floor(x); a < Math.min(WORLD, x + w); a++) {
        data[b * WORLD + a] = 0.3 * (data[b * WORLD + a] as number) + 0.7 * v;
      }
    }
  }
  return data;
})();

interface Pose {
  x: number;
  y: number;
  angle: number;
  size: number;
}

interface Extra {
  noise?: number;
  gain?: number;
  /** A block crossing in front, this many pixels wide. */
  block?: number;
}

/** The frame a camera sees: a world point p lands at size·R·p + (x, y) from the middle. */
function frame(pose: Pose, n: number, { noise = 0.01, gain = 1, block = 0 }: Extra = {}): Grey {
  const next = random(1000 + n);
  const data = new Float32Array(W * H);
  const cos = Math.cos(pose.angle) / pose.size;
  const sin = Math.sin(pose.angle) / pose.size;
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      // Four places in each pixel, as a sensor gathers light.
      let sum = 0;
      for (const [du, dv] of [
        [-0.25, -0.25],
        [0.25, -0.25],
        [-0.25, 0.25],
        [0.25, 0.25],
      ] as const) {
        const [a, b] = [u + du - (W - 1) / 2 - pose.x, v + dv - (H - 1) / 2 - pose.y];
        const px = WORLD / 2 + cos * a + sin * b;
        const py = WORLD / 2 + cos * b - sin * a;
        const [ix, iy] = [Math.floor(px), Math.floor(py)];
        const [fx, fy] = [px - ix, py - iy];
        const at = iy * WORLD + ix;
        sum +=
          ((world[at] as number) * (1 - fx) + (world[at + 1] as number) * fx) * (1 - fy) +
          ((world[at + WORLD] as number) * (1 - fx) + (world[at + WORLD + 1] as number) * fx) * fy;
      }
      data[v * W + u] = (sum / 4) * gain + (next() - 0.5) * noise;
    }
  }
  if (block) {
    const left = 40 + n * 9;
    for (let v = 60; v < 60 + block; v++) {
      for (let u = left; u < Math.min(W, left + block); u++) {
        data[v * W + u] = ((u - left) >> 3) % 2 === ((v - 60) >> 3) % 2 ? 0.9 : 0.1;
      }
    }
  }
  return { data, width: W, height: H };
}

/** A hand-held shot: a slow pan with jitter on top. */
function shot(count: number, shake: number, pan = 1.5): Pose[] {
  const next = random(3);
  const jitter = () => (next() - 0.5) * 2;
  return Array.from({ length: count }, (_, i) => ({
    x: i * pan + jitter() * shake,
    y: jitter() * shake,
    angle: (jitter() * shake * 0.2 * Math.PI) / 180,
    size: 1 + jitter() * shake * 0.002,
  }));
}

/** The movement of the middle from one pose to the next. */
function between(a: Pose, b: Pose) {
  const [angle, size] = [b.angle - a.angle, b.size / a.size];
  const [cos, sin] = [Math.cos(angle) * size, Math.sin(angle) * size];
  return {
    x: b.x - (cos * a.x - sin * a.y),
    y: b.y - (sin * a.x + cos * a.y),
    angle,
    scale: Math.log(size),
  };
}

function track(poses: Pose[], extra: Extra = {}) {
  const tracker = new CameraTracker();
  const sum = { x: [0], y: [0], angle: [0], scale: [0] };
  const errors = { place: 0, angle: 0, scale: 0 };
  tracker.next(frame(poses[0] as Pose, 0, extra));
  for (let i = 1; i < poses.length; i++) {
    const got = tracker.next(frame(poses[i] as Pose, i, extra));
    const truth = between(poses[i - 1] as Pose, poses[i] as Pose);
    errors.place += (got.x - truth.x) ** 2 + (got.y - truth.y) ** 2;
    errors.angle += (got.angle - truth.angle) ** 2;
    errors.scale += (got.scale - truth.scale) ** 2;
    for (const k of ["x", "y", "angle", "scale"] as const) {
      sum[k].push((sum[k].at(-1) as number) + got[k]);
    }
  }
  const n = poses.length - 1;
  return {
    sum,
    place: Math.sqrt(errors.place / n),
    angle: (Math.sqrt(errors.angle / n) * 180) / Math.PI,
    scale: Math.sqrt(errors.scale / n),
  };
}

/** How jerky the movement on screen is: the root mean square of its change from step to step. */
function jerk(poses: readonly Pose[]) {
  const steps = poses.slice(1).map((p, i) => between(poses[i] as Pose, p));
  const sum = { place: 0, turn: 0 };
  for (const [i, m] of steps.slice(1).entries()) {
    const before = steps[i] as (typeof steps)[number];
    sum.place += (m.x - before.x) ** 2 + (m.y - before.y) ** 2;
    sum.turn += (((m.angle - before.angle) * 180) / Math.PI) ** 2;
  }
  return {
    place: Math.sqrt(sum.place / (steps.length - 1)),
    turn: Math.sqrt(sum.turn / (steps.length - 1)),
  };
}

describe("the camera's movement", { timeout: 120_000 }, () => {
  it("is found to a fraction of a pixel, and taken out of the picture", () => {
    const poses = shot(40, 6);
    const got = track(poses, { noise: 0.04 });
    console.log("estimate error px/deg/scale", got.place, got.angle, got.scale);
    expect(got.place).toBeLessThan(0.15);
    expect(got.angle).toBeLessThan(0.05);
    expect(got.scale).toBeLessThan(0.001);
    const settings = { strength: 1, smoothness: 1, zoom: 1.3, from: 0, step: 1 / 25 };
    const { fixes, zoom } = correction({ ...settings, ...got.sum }, W, H);
    // What is seen after the correction: the same poses, moved back.
    const still = poses.map((p, i) => {
      const f = fixes[i] as (typeof fixes)[number];
      const [cos, sin] = [Math.cos(f.angle), Math.sin(f.angle)];
      const k = Math.exp(f.scale);
      return {
        x: k * (cos * p.x - sin * p.y) + f.x,
        y: k * (sin * p.x + cos * p.y) + f.y,
        angle: p.angle + f.angle,
        size: p.size * k,
      };
    });
    const [before, after] = [jerk(poses), jerk(still)];
    console.log("jitter before", before, "after", after, "zoom", zoom);
    expect(after.place).toBeLessThan(before.place / 10);
    expect(after.turn).toBeLessThan(before.turn / 10);
    expect(zoom).toBeLessThan(1.15);
  });

  it("is not pulled along by something large passing, nor by the light changing", () => {
    const got = track(shot(24, 4), { block: 130, gain: 0.8 });
    console.log("with a block error", got.place, got.angle);
    expect(got.place).toBeLessThan(0.3);
    expect(got.angle).toBeLessThan(0.1);
  });

  it("follows a jolt further than any window reaches", () => {
    const still = { x: 0, y: 0, angle: 0, size: 1 };
    const got = track([still, still, { x: 70, y: -35, angle: 0.02, size: 1 }]);
    expect(got.place).toBeLessThan(0.3);
  });

  it("says nothing about a plain picture", () => {
    const tracker = new CameraTracker();
    const plain = { data: new Float32Array(W * H).fill(0.5), width: W, height: H };
    tracker.next(plain);
    expect(tracker.next(plain).trust).toBe(0);
    expect(consensus([]).trust).toBe(0);
  });
});
