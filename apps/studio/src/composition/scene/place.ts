import type { LayerOf, Scene, SceneObject, Vec3 } from "@rune/document";
import { projectPoint } from "@rune/motion";
import { stageLink } from "../mesh/stage-link.ts";
import type { Session } from "../session.ts";
import { toSceneTime } from "./bind.ts";
import type { Made } from "./build.ts";
import { freeLight } from "./light-place.ts";
import { floorWays } from "./look.ts";
import { type Box3, boxOf, freePlace } from "./measure.ts";
import { eyeOf, orbitIn, rotationOf } from "./orbit.ts";

/** Where something new goes: on the floor, in sight, and not inside anything else. */

/** About how large it will be, before it has been drawn. */
function sizeOf(o: SceneObject): Vec3 {
  switch (o.type) {
    case "shape": {
      const [w, h, d] = o.size.v;
      // Turned bodies reach further to the sides.
      return o.rotation.v[1] % 180 ? [Math.hypot(w, d), h, Math.hypot(w, d)] : [w, h, d];
    }
    case "text":
      return [o.size.v * Math.max(1, o.text.length) * 0.6, o.size.v * 0.76, o.depth.v];
    case "plane":
      return [o.size.v[0], o.size.v[1], 1];
    case "model":
      return [o.fit, o.fit, o.fit];
    default:
      return [300, 300, 300];
  }
}

export function placed(s: Session, layer: LayerOf<"scene">, scene: Scene, made: Made): SceneObject {
  const { object, foot } = made;
  const view = s.view.getState();
  const orbit = orbitIn(s.comp(), view);
  if (object.type === "camera") {
    if (!orbit) return object;
    const at = eyeOf(orbit).map((v) => Math.round(v * 100) / 100) as Vec3;
    return { ...object, position: { v: at }, rotation: { v: rotationOf(orbit) } };
  }
  const time = toSceneTime(layer, view.time);
  if (object.type === "light") return freeLight(scene, object, time);

  const link = stageLink(s);
  const frame = link?.scene(layer.id);
  const seen = (p: Vec3) => {
    if (!frame) return true;
    const at = projectPoint(frame, p);
    if (!at) return false;
    const [x, y] = [at.x / frame.width, at.y / frame.height];
    return x > 0.08 && x < 0.92 && y > 0.08 && y < 0.92;
  };
  const taken: Box3[] =
    link && frame ? frame.solids.flatMap((b) => boxOf(link.renderer, frame, b.id) ?? []) : [];
  const [w, h, d] = sizeOf(object);
  const y = scene.ground ? scene.ground.y.v + foot : 0;
  const at: Vec3 = orbit ? [orbit.target[0], y, orbit.target[2]] : [0, y, 0];
  const spot = freePlace(
    taken,
    { min: [-w / 2, -h / 2, -d / 2], max: [w / 2, h / 2, d / 2] },
    at,
    orbit ? floorWays(orbit) : { right: [1, 0, 0], near: [0, 0, 1] },
    seen,
  );
  return { ...object, position: { v: spot.map((v) => Math.round(v) || 0) as Vec3 } };
}
