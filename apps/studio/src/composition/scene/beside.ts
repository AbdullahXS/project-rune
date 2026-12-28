import type { Scene, SceneObject, Vec3 } from "@rune/document";
import { stageLink } from "../mesh/stage-link.ts";
import type { Session } from "../session.ts";
import { boundsOf } from "./measure.ts";

/** How far to the right copies go: past what they are copied from. */
export function besideStep(
  s: Session,
  layerId: string,
  scene: Scene,
  objects: readonly string[],
): Vec3 {
  const link = stageLink(s);
  const frame = link?.scene(layerId);
  const box = link && frame ? boundsOf(link.renderer, frame, scene, objects) : null;
  return [box ? Math.ceil((box.max[0] - box.min[0]) * 1.1) : 100, 0, 0];
}

/** Moves a new object with all its position keys. */
export function shiftObject(o: SceneObject, by: Vec3) {
  const moved = (v: Vec3) => v.map((n, i) => n + (by[i] as number)) as Vec3;
  o.position = {
    ...o.position,
    v: moved(o.position.v),
    ...(o.position.keys && {
      keys: o.position.keys.map((k) => ({ ...k, v: moved(k.v) })),
    }),
  } as SceneObject["position"];
}
