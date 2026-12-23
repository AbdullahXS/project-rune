import {
  createComposition,
  createDocument,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  type Scene,
  type SceneObject,
  type Vec3,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  apply4,
  blurSize,
  cameraAt,
  frameAt,
  lookAt,
  placeMatrix,
  position3At,
  projectPoint,
  sceneAt,
} from "../src/index.ts";

const view = { width: 1920, height: 1080 };
const doc = createDocument({ name: "T" });
const material = createMaterial("gold");
function sceneOf(...objects: SceneObject[]): Scene {
  const scene = createScene();
  scene.materials[material.id] = material;
  for (const o of objects) {
    scene.objects[o.id] = o;
    scene.objectOrder.push(o.id);
  }
  return scene;
}
const box = (set: object = {}) => createSceneObject("shape", { material: material.id, ...set });
const close = (a: readonly number[], b: readonly number[]) =>
  a.forEach((v, i) => {
    expect(v).toBeCloseTo(b[i] as number, 6);
  });

describe("space", () => {
  it("scales, then turns around x, y and z, then moves", () => {
    const m = placeMatrix([10, 0, 0], [90, 0, 90], [2, 1, 1]);
    // x → 2x → stays under x-turn → becomes y under z-turn.
    close(apply4(m, [1, 0, 0]), [10, 2, 0]);
    // y → z under x-turn → stays under z-turn.
    close(apply4(m, [0, 1, 0]), [10, 0, 1]);
  });

  it("looks at a target from anywhere, also straight down", () => {
    for (const eye of [
      [0, 0, 500],
      [300, -200, 40],
      [0, 700, 0],
      [0, -700, 0],
    ] as Vec3[]) {
      const m = lookAt(eye, [0, 0, 0]);
      expect(m.every(Number.isFinite)).toBe(true);
      const size = Math.hypot(...eye);
      close(apply4(m, [0, 0, -size]), [0, 0, 0]);
    }
  });

  it("moves along a bent path at even speed and ends exactly on the keys", () => {
    const path = {
      v: [0, 0, 0] as Vec3,
      keys: [
        { t: 0, v: [0, 0, 0] as Vec3, pathOut: [0, 100, 0] as Vec3 },
        { t: 1, v: [100, 0, 100] as Vec3, pathIn: [0, 100, 0] as Vec3 },
      ],
    };
    close(position3At(path, 0), [0, 0, 0]);
    close(position3At(path, 1), [100, 0, 100]);
    expect(position3At(path, 0.5)[1]).toBeGreaterThan(50);
    const steps = Array.from({ length: 21 }, (_, i) => position3At(path, i / 20));
    const lengths = steps
      .slice(1)
      .map((p, i) => Math.hypot(...p.map((v, k) => v - ((steps[i] as Vec3)[k] as number))));
    expect(Math.max(...lengths) / Math.min(...lengths)).toBeLessThan(1.05);
  });
});

describe("cameras", () => {
  it("show the plane z = 0 at composition size without a camera", () => {
    const frame = sceneAt(doc, sceneOf(), 0, view);
    expect(projectPoint(frame, [100, 50, 0])).toMatchObject({ x: 1060, y: 490 });
    expect(projectPoint(frame, [0, 0, 1e5])).toBeNull();
  });

  it("follow their target inside moving groups and keep it in the middle", () => {
    const group = createSceneObject("group", {
      position: {
        v: [0, 0, 0],
        keys: [
          { t: 0, v: [0, 0, 0] },
          { t: 1, v: [900, 300, -50] },
        ],
      },
      scale: { v: [2, 1, 1] },
    });
    const target = box({ parentId: group.id, position: { v: [50, 0, 0] } });
    const camera = createSceneObject("camera", {
      position: { v: [0, 0, 1500] },
      targetId: target.id,
      blur: { fStop: { v: 2 }, focus: { kind: "object", objectId: target.id } },
    });
    const scene = sceneOf(group, target, camera);
    const frame = sceneAt(doc, scene, 1, { ...view, cameraId: camera.id });
    const middle = projectPoint(frame, [1000, 300, -50]);
    expect(middle?.x).toBeCloseTo(960, 6);
    expect(middle?.y).toBeCloseTo(540, 6);
    expect(frame.camera.blur?.distance).toBeCloseTo(middle?.depth as number, 6);
    expect(blurSize(frame.camera, middle?.depth as number)).toBeCloseTo(0, 9);
  });

  it("blur more the wider the lens is open and the further from focus", () => {
    const at = (fStop: number, depth: number) =>
      blurSize({ lens: 50, blur: { fStop, distance: 2000 } }, depth);
    expect(at(2, 4000)).toBeGreaterThan(at(8, 4000));
    expect(at(2, 4000)).toBeGreaterThan(at(2, 2500));
    expect(blurSize({ lens: 50 }, 100)).toBe(0);
    expect(at(2, 0)).toBe(0);
    // 50 mm at f/2, focused at 2 m, point at 4 m: 0.32 mm on the film.
    expect(at(2, 4000) * 36).toBeCloseTo(0.3205, 3);
  });

  it("are not stretched by a scaled group", () => {
    const group = createSceneObject("group", { scale: { v: [3, 1, 0.5] } });
    const camera = createSceneObject("camera", {
      parentId: group.id,
      position: { v: [0, 0, 100] },
    });
    const { matrix } = cameraAt(sceneOf(group, camera), 0, { ...view, cameraId: camera.id });
    close(matrix.slice(0, 12), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
  });
});

describe("objects", () => {
  it("multiply copies of groups and objects around their middle", () => {
    const group = createSceneObject("group", {
      copies: { kind: "ring", count: 4, radius: { v: 100 }, face: true },
    });
    const item = box({
      parentId: group.id,
      copies: { kind: "grid", count: [3, 1, 1], gap: { v: [10, 10, 10] } },
    });
    const [solid] = sceneAt(doc, sceneOf(group, item), 0, view).solids;
    expect(solid?.matrices).toHaveLength(12);
    const sum = [12, 13, 14].map((i) =>
      (solid?.matrices ?? []).reduce((s, m) => s + (m[i] as number), 0),
    );
    close(sum, [0, 0, 0]);
  });

  it("scatter the same way every time, and differently for another seed", () => {
    const places = (seed: number) =>
      sceneAt(
        doc,
        sceneOf(box({ copies: { kind: "scatter", count: 20, box: { v: [100, 50, 10] }, seed } })),
        0,
        view,
      ).solids[0]?.matrices;
    expect(places(1)).toEqual(places(1));
    expect(places(1)).not.toEqual(places(2));
    for (const m of places(1) ?? []) expect(Math.abs(m[13] as number)).toBeLessThanOrEqual(25);
  });

  it("are left out when hidden, alone or through their group", () => {
    const group = createSceneObject("group", { hidden: true });
    const frame = sceneAt(doc, sceneOf(group, box({ parentId: group.id }), box()), 0, view);
    expect(frame.solids).toHaveLength(1);
    expect(Object.keys(frame.materials)).toEqual([material.id]);
  });

  it("run on their layer's time inside a composition", () => {
    const moving = box({
      position: {
        v: [0, 0, 0],
        keys: [
          { t: 0, v: [0, 0, 0] },
          { t: 2, v: [200, 0, 0] },
        ],
      },
    });
    const scene = sceneOf(moving);
    const comp = createComposition();
    const layer = createLayer(comp, "scene", { start: 1, props: { sceneId: scene.id, speed: 2 } });
    comp.layers[layer.id] = layer;
    comp.layerOrder.push(layer.id);
    const { content } =
      frameAt({ ...doc, scenes: { [scene.id]: scene } }, comp, 1.5).layers[0] ?? {};
    expect(content?.type === "scene" && content.scene.solids[0]?.matrices[0]?.[12]).toBe(100);
  });
});
