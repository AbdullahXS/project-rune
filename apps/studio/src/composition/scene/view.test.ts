import { createScene, createSceneObject, type Vec3 } from "@rune/document";
import {
  cameraAt,
  type FrameLayer,
  objectMatrix,
  placeMatrix,
  type SceneFrame,
} from "@rune/motion";
import { describe, expect, it } from "vitest";
import { eyeOf, orbitFrom, rotationOf, turnOrbit } from "./orbit.ts";
import {
  add,
  alongAxis,
  column,
  dot,
  intoSpace,
  originOf,
  rayAt,
  type SceneSight,
  toComp,
  turnAxes,
  turnBetween,
  unit,
} from "./view.ts";

const near = (a: readonly number[], b: readonly number[], digits = 4) =>
  a.forEach((v, i) => {
    expect(v).toBeCloseTo(b[i] as number, digits);
  });

const camera = (position: Vec3, rotation: Vec3, lens = 35): SceneSight => {
  const scene = createScene();
  const o = createSceneObject("camera", {
    position: { v: position },
    rotation: { v: rotation },
    lens: { v: lens },
  });
  scene.objects[o.id] = o;
  const view = { width: 1280, height: 720, cameraId: o.id };
  const frame = { ...view, camera: cameraAt(scene, 0, view) } as unknown as SceneFrame;
  // A layer that is moved, turned and half the size.
  return { frame, matrix: [0.4, 0.3, -0.3, 0.4, 900, 500] as FrameLayer["matrix"] };
};
const sight = camera([300, 200, 900], [-12, 20, 5]);

describe("between the stage and a scene", () => {
  it("points a ray back through the point it came from", () => {
    const point: Vec3 = [40, -80, 120];
    const ray = rayAt(sight, toComp(sight, point) as [number, number]);
    expect(ray).not.toBeNull();
    if (!ray) return;
    near(ray.direction, unit(add(point, ray.from, -1)), 6);
  });

  it("drags along an axis exactly as far as the pointer went", () => {
    const origin: Vec3 = [10, 20, 30];
    const axis: Vec3 = [0, 2, 0];
    const ray = rayAt(sight, toComp(sight, [10, 20 + 2 * 37, 30]) as [number, number]);
    expect(ray && alongAxis(ray, origin, axis)).toBeCloseTo(37, 4);
    expect(alongAxis({ from: [0, 0, 5], direction: [0, 0, -1] }, origin, [0, 0, 1])).toBeNull();
  });

  it("writes a direction in the axes of a turned and scaled group", () => {
    const m = placeMatrix([5, 6, 7], [20, -40, 60], [2, 0.5, -1]);
    const v = add(add(add([0, 0, 0], column(m, 0), 3), column(m, 1), -4), column(m, 2), 5);
    near(intoSpace(m, v) as Vec3, [3, -4, 5]);
    expect(intoSpace(placeMatrix([0, 0, 0], [0, 0, 0], [1, 0, 1]), v)).toBeNull();
  });

  it("turns one value per ring, whatever the object's rotation", () => {
    const parent = placeMatrix([0, 0, 0], [15, 25, 35], [1, 1, 1]);
    const start: Vec3 = [30, -50, 70];
    const point: Vec3 = [80, 10, -20];
    const axes = turnAxes(parent, start);
    const m0 = placeMatrix([0, 0, 0], start, [1, 1, 1]);
    for (const i of [0, 1, 2]) {
      const m1 = placeMatrix(
        [0, 0, 0],
        start.with(i, (start[i] as number) + 0.01) as Vec3,
        [1, 1, 1],
      );
      const world = (m: readonly number[]) => {
        const p = [0, 1, 2].map((r) =>
          point.reduce((s, v, c) => s + v * (m[c * 4 + r] as number), 0),
        );
        return [0, 1, 2].map((r) =>
          p.reduce((s, v, c) => s + v * (parent[c * 4 + r] as number), 0),
        ) as Vec3;
      };
      // A turn moves points across its axis only.
      const moved = add(world(m1), world(m0), -1);
      expect(Math.abs(dot(unit(moved), axes[i] as Vec3))).toBeLessThan(1e-3);
    }
  });

  it("measures the turn between two rays, across the half circle too", () => {
    const at = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      const p: Vec3 = [Math.cos(a) * 100, Math.sin(a) * 100, 0];
      return { from: [0, 0, 500] as Vec3, direction: unit(add(p, [0, 0, 500], -1)) };
    };
    expect(turnBetween(at(170), at(-160), [0, 0, 0], [0, 0, 1])).toBeCloseTo(30, 4);
    expect(turnBetween(at(10), at(40), [0, 0, 0], [1, 0, 0])).toBeNull();
  });
});

describe("the free view", () => {
  it("starts where the camera stands and looks the same way", () => {
    const start = camera([300, 200, 900], [-12, 20, 0], 50);
    const o = orbitFrom(start.frame.camera, 1280, [0, 0, 0]);
    near(eyeOf(o), [300, 200, 900]);
    const scene = createScene();
    const cam = createSceneObject("camera", {
      position: { v: eyeOf(o) },
      rotation: { v: rotationOf(o) },
    });
    const m = objectMatrix(scene, cam, 0);
    // The free view is level, so only where it looks must agree.
    near(column(m, 2), column(start.frame.camera.matrix, 2), 3);
    near(originOf(m), [300, 200, 900]);
  });

  it("keeps the point looked at in the middle all the way round", () => {
    let o = orbitFrom(sight.frame.camera, 1280, [0, 50, 0]);
    for (let i = 0; i < 24; i++) {
      o = turnOrbit(o, 40, i % 2 ? 30 : -47);
      const cam = createSceneObject("camera", {
        position: { v: eyeOf(o) },
        rotation: { v: rotationOf(o) },
      });
      const back = column(objectMatrix(createScene(), cam, 0), 2);
      near(back, unit(add(eyeOf(o), o.target, -1)), 3);
      expect(column(objectMatrix(createScene(), cam, 0), 1)[1]).toBeGreaterThan(0);
    }
  });
});
