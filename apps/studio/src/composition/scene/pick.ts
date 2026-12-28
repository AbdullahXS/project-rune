import type { Vec2, Vec3 } from "@rune/document";
import { objectMatrix } from "@rune/motion";
import { sceneOf, toSceneTime } from "./bind.ts";
import { boxOf } from "./measure.ts";
import { locked, type Probe, type SceneStage } from "./moves.ts";
import { originOf, sightOf, toComp } from "./view.ts";

/** The objects a frame drawn on the stage touches, by their boxes as they show. */
export function framedObjects(stage: SceneStage, probe: Probe, a: Vec2, b: Vec2): string[] {
  const scene = sceneOf(stage.layer);
  const sight = sightOf(stage.model.frame(stage.layer.id));
  if (!scene || !sight) return [];
  const [left, right] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [top, bottom] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const time = toSceneTime(stage.layer, stage.model.time);
  return Object.values(scene.objects).flatMap((o) => {
    if (o.hidden || o.type === "group" || o.id === stage.layer.props.cameraId || locked(scene, o))
      return [];
    const box = boxOf(probe, sight.frame, o.id);
    const corners: Vec3[] = box
      ? [0, 1, 2, 3, 4, 5, 6, 7].map(
          (i) => [0, 1, 2].map((k) => (i & (1 << k) ? box.max[k] : box.min[k])) as Vec3,
        )
      : o.type === "light" || o.type === "camera"
        ? [originOf(objectMatrix(scene, o, time))]
        : [];
    const shown = corners.flatMap((c) => {
      const p = toComp(sight, c);
      return p ? [stage.screen(p)] : [];
    });
    if (!shown.length) return [];
    const [xs, ys] = [shown.map((p) => p[0]), shown.map((p) => p[1])];
    const apart =
      Math.max(...xs) < left ||
      Math.min(...xs) > right ||
      Math.max(...ys) < top ||
      Math.min(...ys) > bottom;
    return apart ? [] : [o.id];
  });
}
