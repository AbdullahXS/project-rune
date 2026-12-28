import type { Scene, SceneObject, Vec3 } from "@rune/document";
import { objectMatrix } from "@rune/motion";
import { aimRotation } from "./build.ts";
import { originOf } from "./view.ts";

/** On a side of the scene where no other light stands yet. */
export function freeLight<O extends SceneObject>(scene: Scene, light: O, time: number): O {
  const others = Object.values(scene.objects).flatMap((o) =>
    o.type === "light" ? [originOf(objectMatrix(scene, o, time))] : [],
  );
  const [x, y, z] = light.position.v as Vec3;
  const sides: Vec3[] = [
    [x, y, z],
    [-x, y, z],
    [x, y, -z],
    [-x, y, -z],
    [0, y * 1.6, 0],
  ];
  const near = Math.hypot(x, y, z) * 0.3;
  const at = sides.find((p) =>
    others.every((o) => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) > near),
  );
  if (!at) return light;
  return { ...light, position: { v: at }, rotation: { v: aimRotation(at) } };
}
