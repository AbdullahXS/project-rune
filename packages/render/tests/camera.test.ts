import {
  cameraPathId,
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type LayerOf,
  packCameraPath,
  type VideoAsset,
} from "@rune/document";
import { apply, correction, frameAt, steadyOf } from "@rune/motion";
import { describe, expect, it, vi } from "vitest";
import { Footage } from "../src/footage/footage.ts";
import { cameraPath, evenSteps } from "../src/track/camera.ts";
import { followPoint } from "../src/track/footage.ts";
import { CameraTracker, consensus } from "../src/track/motion.ts";
import type { Grey } from "../src/track/track.ts";

/** Footage whose camera movement is known exactly. */

/** Stands for a file: when each of its frames begins, and what is on it. */
const file = vi.hoisted(() => ({
  times: [] as number[],
  picture: (_: number): { data: Float32Array; width: number; height: number } => {
    throw new Error("no file");
  },
}));

interface FakeContext {
  shown: number;
  moved: number[];
}

vi.mock("mediabunny", async (original) => {
  const sample = (i: number) => ({
    timestamp: file.times[i] as number,
    displayWidth: W,
    displayHeight: H,
    format: null,
    draw: (context: FakeContext) => {
      context.shown = i;
    },
    close: () => {},
  });
  const showing = (t: number) => file.times.findLastIndex((x) => x <= t);
  return {
    ...(await original<object>()),
    EncodedPacketSink: class {
      getKeyPacket = async () => ({ timestamp: file.times[0] });
    },
    VideoSampleSink: class {
      async *samples(from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY) {
        for (let i = Math.max(0, showing(from)); (file.times[i] ?? to) < to; i++) yield sample(i);
      }
      async *samplesAtTimestamps(times: number[]) {
        for (const t of times) yield showing(t) < 0 ? null : sample(showing(t));
      }
    },
  };
});

vi.mock("../src/media/open.ts", () => ({
  startOf: async () => 0,
  openInput: () => ({
    dispose: () => {},
    getPrimaryVideoTrack: async () => ({
      canDecode: async () => true,
      getDisplayWidth: async () => W,
      getDisplayHeight: async () => H,
      getColorSpace: async () => ({}),
      getTimeResolution: async () => 90000,
      getFirstTimestamp: async () => file.times[0],
      computePacketStats: async (n: number) => {
        const part = file.times.slice(0, n);
        const span = (part.at(-1) as number) - (part[0] as number);
        return { averagePacketRate: (part.length - 1) / span };
      },
    }),
  }),
}));

vi.mock("../src/canvas.ts", () => ({
  createCanvas: (width: number, height: number) => ({ width, height }),
  context2d: (canvas: object) => ({
    canvas,
    shown: -1,
    moved: [1, 0, 0, 1, 0, 0],
    getImageData() {
      const { data } = file.picture(this.shown);
      const rgba = new Float32Array(data.length * 4);
      for (let i = 0; i < data.length; i++) rgba.fill((data[i] as number) * 255, i * 4, i * 4 + 4);
      return { data: rgba };
    },
    transform(...m: number[]) {
      this.moved = m;
    },
    ...Object.fromEntries(
      ["clearRect", "save", "restore", "beginPath", "rect", "clip", "translate", "scale"].map(
        (name) => [name, () => {}],
      ),
    ),
  }),
}));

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
    const settings = { strength: 1, smoothness: 1, zoom: 1.3 };
    const camera = packCameraPath({ from: 0, step: 1 / 25, ...got.sum });
    const { fixes, zoom } = correction(settings, camera, W, H);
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

const drawn = new Map<number, Grey>();

/** A film of 30 pictures a second that shows the file, stabilised by what was read out of it. */
async function stabilised(times: number[], poses: Pose[], count: number) {
  file.times = times;
  file.picture = (i) => {
    const picture = drawn.get(i) ?? frame(poses[i] as Pose, i);
    drawn.set(i, picture);
    return picture;
  };
  const length = count / 30;
  const path = await cameraPath({ file: new Blob(), from: 0, to: length });
  const base = createDocument({ name: "T" });
  const sha256 = "0".repeat(64);
  const asset = {
    id: "a_shaky00001",
    kind: "video",
    name: "Shaky.mp4",
    storage: {
      ...{ key: sha256, sha256, mime: "video/mp4", bytes: 1000, width: W, height: H },
      ...{ duration: length, fps: 30, hasAudio: true },
    },
    origin: "upload",
    cameraPaths: { [cameraPathId(path)]: path },
  } as VideoAsset;
  base.assets[asset.id] = asset;
  const composition = createComposition({ name: "Film", duration: length, fps: 30 });
  const clip = createLayer(composition, "video", {
    start: 0,
    end: length,
    props: {
      assetId: asset.id,
      stabilise: { strength: 1, smoothness: 1, zoom: 1.3, path: cameraPathId(path) },
    } as Partial<LayerOf<"video">["props"]>,
  }) as Layer;
  const made = commit(
    base,
    [
      { type: "composition.add", params: { composition } },
      { type: "layer.add", params: { compositionId: composition.id, layers: [clip] } },
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  const { doc } = made;
  const comp = doc.compositions?.[composition.id] as typeof composition;
  const footage = new Footage(
    { media: async () => new Blob() } as unknown as ConstructorParameters<typeof Footage>[0],
    { limits: { maxSize: 4096 }, three: { initTexture() {} } } as unknown as ConstructorParameters<
      typeof Footage
    >[1],
  );
  expect(await footage.prepare(doc, comp.id)).toEqual([]);
  const filmed: Pose[] = [];
  const seen: Pose[] = [];
  for (let n = 0; n < count; n++) {
    const now = frameAt(doc, comp, n / 30);
    const content = now.layers[0]?.content;
    if (content?.type !== "video") throw new Error("no footage");
    await footage.ready(doc, now);
    const [part] = footage.parts(doc, content, { width: W, height: H } as never, [1, 1]);
    if (!part) throw new Error("no picture");
    const decoders = (footage as unknown as { decoders: { picture: { context: FakeContext } }[] })
      .decoders;
    const { shown, moved } = (decoders[0] as (typeof decoders)[number]).picture.context;
    const [a, b, c, d, e, f] = moved as [number, number, number, number, number, number];
    const p = poses[shown] as Pose;
    filmed.push(p);
    seen.push({
      x: a * p.x + c * p.y + e,
      y: b * p.x + d * p.y + f,
      angle: p.angle + Math.atan2(b, a),
      size: p.size * Math.hypot(a, b),
    });
  }
  return { before: jerk(filmed), after: jerk(seen) };
}

it("a point followed on stabilised footage is told where it is seen", async () => {
  const poses = shot(32, 6);
  file.times = poses.slice(0, 8).map((_, i) => 0.01 + i / 30);
  file.picture = (i) => frame(poses[i] as Pose, i);
  const sums = shot(8, 9).map((p) => p.x);
  const still = sums.map(() => 0);
  const steady = steadyOf(
    { strength: 1, smoothness: 1, zoom: 1.3, path: "f_moved00001" },
    packCameraPath({
      ...{ from: 0.01, step: 1 / 30 },
      ...{ x: sums, y: sums, angle: still, scale: still },
    }),
    W,
    H,
  );
  /** Where a place in the file's picture i is seen, and back. */
  const seen = (i: number, { x, y }: { x: number; y: number }) => {
    const m = steady.at(0.01 + i / 30);
    const [u, v] = apply(m, [x + 0.5 - W / 2, y + 0.5 - H / 2]);
    return { x: u + W / 2 - 0.5, y: v + H / 2 - 0.5 };
  };
  const point = { x: 200, y: 140 };
  for (const order of [
    [1, 2, 3, 4, 5, 6],
    [6, 5, 4, 3, 2, 1],
  ]) {
    // A film's moments: the picture that shows then began up to a frame before.
    const times = order.map((i) => (i + 1) / 30);
    const request = { file: new Blob(), times, radius: 14 };
    const plain = await followPoint({ ...request, ...point });
    const told = await followPoint({ ...request, ...seen(order[0] as number, point), steady });
    if ("plain" in plain || "plain" in told) throw new Error("nothing to follow");
    expect(told.tracked).toHaveLength(plain.tracked.length);
    for (const [n, p] of plain.tracked.entries()) {
      const at = seen(order[n] as number, p);
      expect(told.tracked[n]?.x).toBeCloseTo(at.x, 3);
      expect(told.tracked[n]?.y).toBeCloseTo(at.y, 3);
    }
  }
}, 60_000);

describe("the steps of a camera's path", () => {
  const next = random(5);
  /** Every frame has an entry of its own, and there are no more than about as many as frames. */
  const apart = (begins: number[], most: number) => {
    const { from, step, at } = evenSteps(begins);
    expect(new Set(at).size).toBe(begins.length);
    expect(at.at(-1)).toBeLessThan(begins.length * most);
    expect(begins.filter((t, i) => Math.round((t - from) / step) !== at[i])).toEqual([]);
  };

  it("fit files that keep their rate, wander, drift or leave frames out", () => {
    const even = Array.from({ length: 5000 }, (_, i) => 1.25 + i / 30);
    apart(even, 1);
    expect(evenSteps(even).step).toBeCloseTo(1 / 30, 9);
    apart(
      even.map((t) => t + next() * 2e-4),
      1,
    );
    // Twentieths of a tick with a longer one now and then: 29.98 frames a second.
    let t = 0;
    apart(
      even.map((_, i) => (t += (i % 75 ? 20 : 21) / 600)),
      1,
    );
    // A dark scene at 24 between two at 30, and frames that are missing.
    t = 0;
    apart(
      even.map((_, i) => (t += i > 2000 && i < 3000 ? 1 / 24 : 1 / 30)),
      1.1,
    );
    apart(
      even.map((t) => t + next() * 2e-4).filter((_, i) => i % 40),
      1.05,
    );
  });

  it("stay within what a project may hold", () => {
    const { step, at } = evenSteps(Array.from({ length: 50000 }, (_, i) => i / 60));
    expect(step).toBeGreaterThan(1 / 60);
    expect(at.at(-1)).toBeLessThan(40000);
    expect(evenSteps([3]).at).toEqual([0]);
    expect(evenSteps([]).step).toBeGreaterThanOrEqual(0.001);
  });
});

describe("a stabilised clip in a film", { timeout: 120_000 }, () => {
  const next = random(11);
  const even = Array.from({ length: 32 }, (_, i) => i / 30);
  for (const [name, times] of [
    ["at an even rate", even],
    ["whose picture starts after its sound", even.map((t) => t + 0.01)],
    ["whose times wander a little, as a phone writes them", even.map((t) => t + next() * 2e-4)],
    [
      "with frames left out",
      even.map((t) => t + next() * 2e-4).filter((_, i) => i % 11 !== 7 && i !== 17),
    ],
  ] as const) {
    it(`stands still, ${name}`, async () => {
      const { before, after } = await stabilised([...times], shot(32, 6), 30);
      console.log(name, "jitter before", before, "after", after);
      expect(after.place).toBeLessThan(before.place / 5);
      expect(after.turn).toBeLessThan(before.turn / 5);
    });
  }
});
