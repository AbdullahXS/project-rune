import { createScene, createSceneObject, type SceneObjectOf, type Vec3 } from "@rune/document";
import { cameraAt, type FrameLayer, placeMatrix, type SceneFrame } from "@rune/motion";
import { describe, expect, it } from "vitest";
import type { SceneOrbit } from "../view-store.ts";
import { freeLight } from "./light-place.ts";
import { type Box3, freePlace } from "./measure.ts";
import {
  besideTarget,
  dollyOrbit,
  eyeOf,
  flatAxis,
  frameOrbit,
  panOrbit,
  rotationOf,
  sideOrbit,
  turnOrbit,
  unitsOf,
} from "./orbit.ts";
import { add, column, type SceneSight, slideOf, toComp, turnedBy, turnVector } from "./view.ts";

const near = (a: readonly number[], b: readonly number[], digits = 3) =>
  a.forEach((v, i) => {
    expect(v).toBeCloseTo(b[i] as number, digits);
  });

const stage = { width: 900, height: 500, fit: 0.4 };
const WIDTH = 1920;
const orbit: SceneOrbit = {
  layerId: "l",
  target: [20, 40, -10],
  distance: 2000,
  yaw: 35,
  pitch: 20,
  lens: 35,
};
/** What the stage sees from an orbit, one pixel for each of its own. */
function sightFrom(o: SceneOrbit): SceneSight {
  const scene = createScene();
  const camera = createSceneObject("camera", {
    position: { v: eyeOf(o) },
    rotation: { v: rotationOf(o) },
    lens: { v: (o.lens * WIDTH * stage.fit) / stage.width },
  });
  scene.objects[camera.id] = camera;
  const view = { width: stage.width, height: stage.height, cameraId: camera.id };
  const frame = { ...view, camera: cameraAt(scene, 0, view) } as unknown as SceneFrame;
  const matrix = [1, 0, 0, 1, stage.width / 2, stage.height / 2] as FrameLayer["matrix"];
  return { frame, matrix };
}
const shown = (o: SceneOrbit, p: Vec3) => toComp(sightFrom(o), p) as [number, number];

describe("looking around", () => {
  it("keeps what is under the pointer there while coming nearer and going away", () => {
    const p: Vec3 = [300, 120, 90];
    const before = shown(orbit, p);
    near(shown(dollyOrbit(orbit, 0.6, p), p), before, 1);
    near(shown(dollyOrbit(orbit, 1.7, p), p), before, 1);
  });

  it("keeps the selection where it is on screen while turning", () => {
    const p: Vec3 = [300, 120, 90];
    near(shown(turnOrbit(orbit, 70, -25, p), p), shown(orbit, p), 1);
  });

  it("pans what is looked at exactly with the pointer", () => {
    const next = panOrbit(orbit, 60, -35, unitsOf(orbit, stage, WIDTH));
    const [x, y] = shown(next, orbit.target);
    near([x, y], [stage.width / 2 + 60, stage.height / 2 - 35], 1);
  });

  it("finds the point beside the middle that shows under the pointer", () => {
    near(shown(orbit, besideTarget(orbit, [700, 90], stage, WIDTH)), [700, 90], 1);
  });

  it("frames a ball so that it fits", () => {
    const o = frameOrbit(orbit, { center: [500, 0, 0], radius: 300 }, stage, WIDTH);
    near(shown(o, [500, 0, 0]), [450, 250], 1);
    const top = shown(o, [500, 300, 0]);
    expect(top[1]).toBeGreaterThan(0);
    expect(top[1]).toBeLessThan(150);
  });

  it("goes to a side the short way round and knows its axis", () => {
    const right = sideOrbit({ ...orbit, yaw: 400 }, "right");
    expect(right.yaw).toBe(450);
    expect(flatAxis(right)).toBe(0);
    expect(flatAxis(sideOrbit(orbit, "top"))).toBe(1);
    expect(flatAxis(sideOrbit(orbit, "front"))).toBe(2);
    expect(flatAxis(turnOrbit(right, 5, 0))).toBeNull();
  });
});

describe("dragging along an axis", () => {
  it("follows the pointer exactly, near and far", () => {
    const sight = sightFrom(orbit);
    const origin: Vec3 = [10, 20, 30];
    const slide = slideOf(sight, origin, [1, 0, 0]);
    for (const by of [-400, 37, 500]) {
      const p = toComp(sight, add(origin, [1, 0, 0], by)) as [number, number];
      expect(slide?.at(p)).toBeCloseTo(by, 2);
    }
  });

  it("knows an axis that points at the eye", () => {
    const front = { ...orbit, target: [0, 0, 0] as Vec3, yaw: 0, pitch: 0 };
    expect(slideOf(sightFrom(front), [0, 0, 0], [0, 0, 1])?.open ?? 0).toBeLessThan(0.05);
    expect(slideOf(sightFrom(front), [0, 0, 0], [1, 0, 0])?.open).toBeCloseTo(1, 2);
  });
});

describe("turning", () => {
  it("turns around an axis of the scene whatever the rotation was", () => {
    const parent = placeMatrix([0, 0, 0], [10, 50, -20], [1, 1, 1]);
    const before: Vec3 = [40, -70, 110];
    const after = turnedBy(parent, before, [0, 1, 0], 33);
    const world = (rotation: Vec3, i: number) => {
      const v = column(placeMatrix([0, 0, 0], rotation, [1, 1, 1]), i);
      return [0, 1, 2].reduce<Vec3>(
        (sum, k) => add(sum, column(parent, k), v[k] as number),
        [0, 0, 0],
      );
    };
    for (const i of [0, 1, 2]) near(world(after, i), turnVector(world(before, i), [0, 1, 0], 33));
  });

  it("changes one number for an object that was not turned, past a half circle too", () => {
    const none = placeMatrix([0, 0, 0], [0, 0, 0], [1, 1, 1]);
    near(turnedBy(none, [0, 170, 0], [0, 1, 0], 25), [0, 195, 0], 4);
    near(turnedBy(none, [0, 0, 350], [0, 0, 1], 20), [0, 0, 370], 4);
  });
});

describe("where new things go", () => {
  const box = (x: number, z = 0): Box3 => ({
    min: [x - 50, -50, z - 50],
    max: [x + 50, 50, z + 50],
  });
  const ways = { right: [1, 0, 0] as Vec3, near: [0, 0, 1] as Vec3 };

  it("leaves the wished place when it is free", () => {
    expect(freePlace([box(300)], box(0), [0, 0, 0], ways, () => true)).toEqual([0, 0, 0]);
  });

  it("goes beside what stands there, and nearer when the sides are out of sight", () => {
    const beside = freePlace([box(0)], box(0), [0, 0, 0], ways, () => true);
    expect(Math.abs(beside[0])).toBeGreaterThanOrEqual(100);
    expect(beside[2]).toBe(0);
    const row = freePlace([box(0)], box(0), [0, 0, 0], ways, (p) => Math.abs(p[0]) < 60);
    expect(Math.abs(row[0])).toBeLessThan(60);
    expect(row[2]).toBeGreaterThanOrEqual(100);
  });

  it("never puts a light into another", () => {
    const scene = createScene();
    const make = () =>
      createSceneObject("light", { position: { v: [-400, 500, 600] } }) as SceneObjectOf<"light">;
    const spots = [0, 1, 2, 3].map(() => {
      const light = freeLight(scene, make(), 0);
      scene.objects[light.id] = light;
      return light.position.v.join();
    });
    expect(new Set(spots).size).toBe(4);
  });
});
