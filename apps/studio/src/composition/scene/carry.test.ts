import {
  createScene,
  createSceneObject,
  type Scene,
  type SceneObject,
  sequentialIds,
  type Vec3,
} from "@rune/document";
import { objectMatrix } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { carry, sharedGroup } from "./carry.ts";

const ids = sequentialIds("c");
const at = (position: Vec3, rotation: Vec3 = [0, 0, 0], scale: Vec3 = [1, 1, 1]) => ({
  position: { v: position },
  rotation: { v: rotation },
  scale: { v: scale },
});
const group = (name: string, place: object, parentId?: string) =>
  createSceneObject("group", { name, ...place, ...(parentId && { parentId }) } as never, ids);
const box = (place: object, parentId?: string) =>
  createSceneObject(
    "shape",
    {
      name: "Box",
      shape: "box",
      materialId: "r_one",
      ...place,
      ...(parentId && { parentId }),
    } as never,
    ids,
  ) as SceneObject;
const sceneOf = (...objects: SceneObject[]): Scene => ({
  ...createScene({ ids } as never),
  objects: Object.fromEntries(objects.map((o) => [o.id, o])),
  objectOrder: objects.map((o) => o.id),
});

/** The largest difference of where the object is, over a few seconds. */
function moved(scene: Scene, o: SceneObject, into?: string): number {
  const values = carry(scene, o, into);
  if ("problem" in values) throw new Error(values.problem);
  const { parentId: _, ...rest } = o;
  const next = { ...rest, ...values, ...(into && { parentId: into }) } as SceneObject;
  const after = { ...scene, objects: { ...scene.objects, [o.id]: next } };
  let worst = 0;
  for (const t of [0, 0.3, 0.5, 1, 1.7, 2]) {
    const [a, b] = [objectMatrix(scene, o, t), objectMatrix(after, next, t)];
    a.forEach((v, i) => {
      worst = Math.max(worst, Math.abs(v - (b[i] as number)));
    });
  }
  return worst;
}

describe("taking an object out of its groups", () => {
  it("leaves it where it is, turned, grown and mirrored groups included", () => {
    const outer = group("Outer", at([30, -20, 5], [10, 40, -70], [2, 2, 2]));
    const inner = group("Inner", at([-5, 8, 100], [0, 90, 30], [-0.5, -0.5, -0.5]), outer.id);
    const o = box(at([12, 7, -3], [33, -12, 80], [1, 3, 0.2]), inner.id);
    const scene = sceneOf(outer, inner, o);
    expect(moved(scene, o)).toBeLessThan(1e-4);
    expect(moved(scene, o, outer.id)).toBeLessThan(1e-4);
  });

  it("keeps animated places, curves and growth exact at every moment", () => {
    const outer = group("Outer", at([30, -20, 5], [10, 40, -70], [2, 2, 2]));
    const o = box(
      {
        position: {
          v: [0, 0, 0],
          keys: [
            { t: 0, v: [0, 0, 0], pathOut: [50, 0, 20] },
            { t: 2, v: [100, 40, 0], pathIn: [0, -60, 0] },
          ],
        },
        rotation: { v: [10, 20, 30] },
        scale: {
          v: [1, 1, 1],
          keys: [
            { t: 0, v: [1, 1, 1] },
            { t: 2, v: [2, 1, 3] },
          ],
        },
      },
      outer.id,
    );
    expect(moved(sceneOf(outer, o), o)).toBeLessThan(1e-3);
  });

  it("says what keeps it from staying", () => {
    const why = (g: SceneObject, o: SceneObject) => {
      const got = carry(sceneOf(g, o), o, undefined);
      return "problem" in got ? got.problem : null;
    };
    const plain = at([0, 0, 0]);
    const moving = group("Lift", {
      ...plain,
      position: {
        v: [0, 0, 0],
        keys: [
          { t: 0, v: [0, 0, 0] },
          { t: 1, v: [0, 9, 0] },
        ],
      },
    });
    expect(why(moving, box(plain, moving.id))).toMatch(/“Lift” moves by itself/);
    const wide = group("Wide", at([0, 0, 0], [0, 0, 0], [3, 1, 1]));
    expect(why(wide, box(at([0, 0, 0], [0, 0, 30]), wide.id))).toMatch(/stretched/);
    expect(why(wide, box(plain, wide.id))).toBeNull();
    const turned = group("Turned", at([0, 0, 0], [0, 45, 0]));
    const spin = box(
      {
        ...plain,
        rotation: {
          v: [0, 0, 0],
          keys: [
            { t: 0, v: [0, 0, 0] },
            { t: 1, v: [90, 0, 0] },
          ],
        },
      },
      turned.id,
    );
    expect(why(turned, spin)).toMatch(/animated/);
  });

  it("finds the group they share", () => {
    const outer = group("Outer", {});
    const inner = group("Inner", {}, outer.id);
    const [a, b, c] = [box({}, inner.id), box({}, outer.id), box({})] as const;
    const scene = sceneOf(outer, inner, a, b, c);
    expect(sharedGroup(scene, [a, b])).toBe(outer.id);
    expect(sharedGroup(scene, [a])).toBe(inner.id);
    expect(sharedGroup(scene, [a, b, c])).toBeUndefined();
  });
});
