import type { FrameCamera, FrameLight, SceneFrame } from "@rune/motion";
import { apply4, blurSize, IDENTITY4, placeMatrix, projectPoint } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { apertureRadius, lensView, mirrorView } from "../src/scene/lens.ts";
import { describeLight, needsCube, shadowSource, shadowViews } from "../src/scene/lights.ts";
import { alike, byMoment, renderCount } from "../src/scene/plan.ts";
import { disk, sample2, sphere } from "../src/scene/sequence.ts";
import { radiance, STUDIO_SETS, shown } from "../src/scene/studio-sets.ts";
import { inverseNeutral, neutral } from "../src/scene/tone.ts";
import { Bounds, placeBall, type V3 } from "../src/scene/volume.ts";

describe("sample points", () => {
  it("are the same every time and differ between uses", () => {
    expect(sample2(7, 2)).toEqual(sample2(7, 2));
    expect(sample2(7, 2)).not.toEqual(sample2(7, 3));
  });

  it("cover the square evenly, one in each cell of a power-of-two grid", () => {
    for (const stream of [1, 2, 105]) {
      const cells = new Set(
        Array.from({ length: 64 }, (_, i) => {
          const [u, v] = sample2(i, stream);
          expect(u).toBeGreaterThanOrEqual(0);
          expect(u).toBeLessThan(1);
          return Math.floor(u * 8) * 8 + Math.floor(v * 8);
        }),
      );
      expect(cells.size).toBe(64);
    }
  });

  it("fill the disk and the sphere without leaning to a side", () => {
    const sum = [0, 0, 0, 0, 0];
    for (let i = 0; i < 256; i++) {
      const [x, y] = disk(sample2(i, 4));
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(1);
      const d = sphere(sample2(i, 5));
      expect(Math.hypot(...d)).toBeCloseTo(1, 6);
      [x, y, ...d].forEach((v, k) => {
        sum[k]! += v / 256;
      });
    }
    for (const mean of sum) expect(Math.abs(mean)).toBeLessThan(0.02);
  });
});

const camera: FrameCamera = {
  matrix: placeMatrix([0, 0, 1000], [0, 0, 0], [1, 1, 1]),
  lens: 50,
  fov: 0,
  blur: { fStop: 2, distance: 1000 },
};
const size = { width: 640, height: 360 };
const range = { near: 10, far: 10_000 };

function onScreen(view: ReturnType<typeof lensView>, p: V3): [number, number] {
  const eye = [view.world[12]!, view.world[13]!, view.world[14]!];
  const local = [0, 1, 2].map((c) =>
    p.reduce((sum, v, i) => sum + (v - eye[i]!) * view.world[c * 4 + i]!, 0),
  ) as V3;
  const P = view.projection;
  const w = -local[2];
  const x = (P[0]! * local[0] + P[8]! * local[2]) / w;
  const y = (P[5]! * local[1] + P[9]! * local[2]) / w;
  return [((x + 1) / 2) * size.width, ((1 - y) / 2) * size.height];
}

describe("the lens", () => {
  it("agrees with projectPoint through its middle", () => {
    const view = lensView(camera, size, range, [0, 0], [0, 0]);
    const point: V3 = [120, -40, 250];
    const want = projectPoint({ camera, ...size }, point)!;
    const [x, y] = onScreen(view, point);
    expect(x).toBeCloseTo(want.x, 6);
    expect(y).toBeCloseTo(want.y, 6);
  });

  it("keeps the plane in focus still and blurs others by blurSize", () => {
    for (const z of [0, -600, 400]) {
      const left = onScreen(lensView(camera, size, range, [-1, 0], [0, 0]), [0, 0, z]);
      const right = onScreen(lensView(camera, size, range, [1, 0], [0, 0]), [0, 0, z]);
      const spread = Math.abs(right[0] - left[0]) / size.width;
      expect(spread).toBeCloseTo(blurSize(camera, 1000 - z), 6);
    }
  });

  it("shifts the picture by whole pixels when asked", () => {
    const still = onScreen(lensView(camera, size, range, [0, 0], [0, 0]), [0, 0, 0]);
    const moved = onScreen(lensView(camera, size, range, [0, 0], [0.5, 0]), [0, 0, 0]);
    expect(moved[0] - still[0]).toBeCloseTo(0.5, 6);
  });

  it("has no aperture without lens blur", () => {
    expect(apertureRadius({ lens: 50 })).toBe(0);
  });

  it("mirrors into a camera that is still right-handed and sees the reflection upside down", () => {
    const view = lensView(
      { ...camera, matrix: placeMatrix([30, 400, 900], [-20, 5, 0], [1, 1, 1]) },
      size,
      range,
      [0, 0],
      [0, 0],
    );
    const floor = -100;
    const mirrored = mirrorView(view, floor);
    const [x, y, z] = [0, 1, 2].map((c) => mirrored.world.slice(c * 4, c * 4 + 3) as V3);
    const cross = [
      x![1] * y![2] - x![2] * y![1],
      x![2] * y![0] - x![0] * y![2],
      x![0] * y![1] - x![1] * y![0],
    ];
    cross.forEach((v, i) => {
      expect(v).toBeCloseTo(z![i]!, 6);
    });
    const point: V3 = [50, 40, -30];
    const seen = onScreen(view, [point[0], 2 * floor - point[1], point[2]]);
    const image = onScreen(mirrored, point);
    expect(image[0]).toBeCloseTo(seen[0], 5);
    expect(size.height - image[1]).toBeCloseTo(seen[1], 5);
  });
});

const light = (kind: FrameLight["light"], at: V3, set: Partial<FrameLight> = {}): FrameLight => ({
  id: "o",
  light: kind,
  matrix: placeMatrix(at, [-90, 0, 0], [1, 1, 1]),
  color: [1, 1, 1, 1],
  intensity: 5,
  size: [200, 100],
  angle: 40,
  softness: 0.5,
  castShadow: true,
  ...set,
});
const reach = {
  seen: { center: [0, 0, 0] as V3, radius: 200 },
  all: { center: [0, 0, 0] as V3, radius: 200 },
};

describe("lights", () => {
  it("need six views only as a point light among the objects", () => {
    expect(needsCube(describeLight(light("point", [0, 50, 0])), reach)).toBe(true);
    expect(needsCube(describeLight(light("point", [0, 900, 0])), reach)).toBe(false);
    expect(needsCube(describeLight(light("spot", [0, 50, 0])), reach)).toBe(false);
  });

  it("aim their shadow maps at what is seen", () => {
    for (const kind of ["sun", "point", "spot", "area"] as const) {
      const made = describeLight(light(kind, [300, 900, 100]));
      const source = shadowSource(made, [0.3, 0.8], [0.2, -0.4]);
      const [view] = shadowViews(made, source, reach, false);
      const m = view!.matrix;
      const w = m[15]!;
      expect(Math.abs(m[12]! / w)).toBeLessThan(0.7);
      expect(Math.abs(m[13]! / w)).toBeLessThan(0.7);
      expect(view!.perspective).toBe(kind !== "sun");
    }
  });

  it("sample an area light inside its rectangle and a hard light at one point", () => {
    const panel = describeLight(light("area", [0, 500, 0]));
    const corner = shadowSource(panel, [1, 1], [0, 0]);
    expect(Math.abs(corner[0])).toBeCloseTo(100, 6);
    expect(corner[1]).toBeCloseTo(500, 6);
    const hard = describeLight(light("point", [0, 500, 0], { softness: 0 }));
    expect(shadowSource(hard, [0.9, 0.1], [0.7, 0.7])).toEqual([0, 500, 0]);
  });

  it("face the floor when turned to it", () => {
    const down = describeLight(light("sun", [0, 0, 0]));
    expect(down.direction[1]).toBeCloseTo(-1, 6);
    expect(shadowSource({ ...down, size: 0 }, [0, 0], [0, 0])[1]).toBeCloseTo(1, 6);
  });
});

const frame = (set: Partial<SceneFrame> = {}) =>
  ({
    camera: { matrix: IDENTITY4, lens: 50, fov: 0 },
    environment: { source: { kind: "none" }, intensity: 0, rotation: 0 },
    lights: [],
    materials: {},
    solids: [{}],
    ...set,
  }) as unknown as SceneFrame;

describe("the number of renders", () => {
  it("is small when there is nothing but edges to sample", () => {
    expect(renderCount(frame(), 256, false)).toBe(8);
    expect(renderCount(frame(), 4, false)).toBe(4);
  });

  it("is what was asked for with motion, lens blur, soft light or contact shading", () => {
    expect(renderCount(frame(), 96, true)).toBe(96);
    const lit = frame({
      lights: [{ castShadow: true, light: "area", softness: 0 } as unknown as FrameLight],
    });
    expect(renderCount(lit, 96, false)).toBe(96);
    const studio = frame({
      environment: { source: { kind: "studio", preset: "soft" }, intensity: 1, rotation: 0 },
    });
    expect(renderCount(studio, 96, false)).toBe(96);
  });

  it("gives every render to one moment", () => {
    const groups = byMoment(96, 7);
    expect(groups.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 96 }, (_, i) => i));
    for (const group of groups) expect(group.length).toBeGreaterThan(8);
  });

  it("tells a moving moment from a still one", () => {
    expect(alike({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(alike({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
    expect(alike({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  });
});

describe("tone", () => {
  it("only removes the shine's share below the shoulder", () => {
    const out = neutral([0.5, 0.3, 0.2]);
    out.forEach((v, i) => {
      expect(v).toBeCloseTo([0.488, 0.288, 0.188][i]!, 6);
    });
  });

  it("can be undone", () => {
    for (const color of [
      [0, 0, 0],
      [0.01, 0.2, 0.7],
      [0.02, 0.03, 0.035],
      [0.9, 0.85, 0.1],
      [0.98, 0.98, 0.98],
    ] as V3[]) {
      neutral(inverseNeutral(color)).forEach((v, i) => {
        expect(v).toBeCloseTo(color[i]!, 5);
      });
    }
  });
});

describe("studio sets", () => {
  it("light the side facing the viewer most in soft and daylight, and little in rim", () => {
    const front = (name: keyof typeof STUDIO_SETS) => {
      const set = STUDIO_SETS[name];
      return set.level / shown(set, [0, 0, 1]);
    };
    for (const name of ["soft", "contrast", "rim", "daylight"] as const) {
      expect(front(name)).toBeGreaterThan(0);
      expect(front(name)).toBeLessThan(20);
    }
  });

  it("have dark gaps and bright panels for polished things to show", () => {
    const set = STUDIO_SETS.contrast;
    const key = radiance(set, [-0.742, 0.438, 0.507]);
    expect(key[0]).toBeGreaterThan(3);
    expect(radiance(set, [0, -1, 0])[0]).toBeLessThan(0.02);
  });
});

describe("bounds", () => {
  it("places and unites spheres", () => {
    const ball = placeBall(
      { center: [1, 0, 0], radius: 2 },
      placeMatrix([10, 0, 0], [0, 0, 90], [3, 3, 3]),
    );
    expect(ball.radius).toBeCloseTo(6, 6);
    expect(ball.center[1]).toBeCloseTo(3, 6);
    const bounds = new Bounds();
    expect(bounds.ball).toBeNull();
    bounds.include(ball);
    bounds.include({ center: [-10, 3, 0], radius: 6 });
    expect(bounds.ball!.center[0]).toBeCloseTo(0, 6);
    expect(apply4(IDENTITY4, [1, 2, 3])).toEqual([1, 2, 3]);
  });
});
