import { createModifier, createScene, createSceneObject } from "@rune/document";
import { describe, expect, it } from "vitest";
import { type FrameShape3D, sceneAt } from "../src/index.ts";

const view = { width: 100, height: 100 };

describe("booleans between bodies", () => {
  it("end where bodies need each other in a ring", () => {
    const scene = createScene();
    const [a, b] = [0, 1].map(() => createSceneObject("shape", {}));
    if (!a || !b) throw new Error("no bodies");
    a.modifiers = [createModifier("boolean", { objectId: b.id })];
    b.modifiers = [createModifier("boolean", { objectId: a.id })];
    for (const o of [a, b]) {
      scene.objects[o.id] = o;
      scene.objectOrder.push(o.id);
    }
    expect(sceneAt({ dna: {} } as never, scene, 0, view).solids).toHaveLength(2);
  });

  it("stay few, however many a file asks for", () => {
    // Each of twelve bodies cuts the next one eight times: 8 ** 12 bodies when followed blindly.
    const scene = createScene();
    const bodies = Array.from({ length: 12 }, () => createSceneObject("shape", {}));
    bodies.forEach((o, i) => {
      const next = bodies[i + 1];
      if (next) {
        o.modifiers = Array.from({ length: 8 }, () =>
          createModifier("boolean", { objectId: next.id }),
        );
      }
      scene.objects[o.id] = o;
      scene.objectOrder.push(o.id);
    });
    const count = (shape: FrameShape3D): number =>
      shape.type === "modified"
        ? shape.steps.reduce(
            (sum, s) => sum + (s.kind === "boolean" && s.other ? count(s.other.shape) : 0),
            1,
          )
        : 1;
    const frame = sceneAt({ dna: {} } as never, scene, 0, view);
    for (const solid of frame.solids) expect(count(solid.shape)).toBeLessThanOrEqual(65);
  });
});
