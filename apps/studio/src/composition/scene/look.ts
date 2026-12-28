import type { LayerOf, SceneObject, Vec3 } from "@rune/document";
import { objectMatrix, projectPoint } from "@rune/motion";
import { wantsStillness } from "../../ui/appearance.ts";
import { writeValue } from "../edits.ts";
import { stageLink } from "../mesh/stage-link.ts";
import type { Session } from "../session.ts";
import type { SceneOrbit } from "../view-store.ts";
import { activeScene } from "./active.ts";
import { sceneOf, toSceneTime } from "./bind.ts";
import { ballOf, boundsOf, join } from "./measure.ts";
import {
  axesOf,
  betweenOrbits,
  dollyOrbit,
  eyeOf,
  frameOrbit,
  orbitIn,
  rotationOf,
  type Side,
  sideOrbit,
  startOrbit,
} from "./orbit.ts";
import { scenePath } from "./props.ts";
import { add, intoSpace, originOf, parentOf } from "./view.ts";

/** What keys and buttons do with the view of a scene. */

export const sceneAt = (s: Session) => activeScene(s.comp(), s.view.getState());

/** Around these objects, or around all, as they stand now. */
export function sceneBall(s: Session, ids: readonly string[] | null) {
  const layer = sceneAt(s);
  const scene = sceneOf(layer ?? undefined);
  const link = stageLink(s);
  const frame = layer && link?.scene(layer.id);
  if (!layer || !scene || !link || !frame) return null;
  const box = boundsOf(link.renderer, frame, scene, ids);
  if (box) return ballOf(box);
  // Lights, cameras and empty groups have no size.
  const o = scene.objects[ids?.at(-1) ?? ""];
  if (!o) return null;
  const at = objectMatrix(scene, o, toSceneTime(layer, s.view.getState().time));
  return { center: originOf(at), radius: 80 };
}

/** The free view in use, or one that begins where the scene's camera stands. */
export function freeView(s: Session): SceneOrbit | null {
  const view = s.view.getState();
  const comp = s.comp();
  const now = orbitIn(comp, view);
  if (now) return now;
  const layer = activeScene(comp, view);
  if (!layer) return null;
  const focus = sceneBall(s, view.objects.length ? view.objects : null)?.center;
  return startOrbit(comp, s.editor.getState().doc, layer, view.time, focus);
}

let gliding = 0;
/** Goes to another view in a moment, or at once for who wants stillness. */
export function glideTo(s: Session, to: SceneOrbit) {
  cancelAnimationFrame(gliding);
  const from = freeView(s);
  if (!from || wantsStillness()) return s.view.getState().set({ orbit: to });
  const start = performance.now();
  const step = (now: number) => {
    const k = Math.min(1, Math.max(0, now - start) / 180);
    const soft = 1 - (1 - k) ** 3;
    s.view.getState().set({ orbit: k < 1 ? betweenOrbits(from, to, soft) : to });
    if (k < 1) gliding = requestAnimationFrame(step);
  };
  step(start);
}
/** A hand on the view ends a movement still under way. */
export const hold = () => cancelAnimationFrame(gliding);

export function lookFrom(s: Session, side: Side) {
  const now = freeView(s);
  if (now) glideTo(s, sideOrbit(now, side));
}

/** The picked objects, or everything, in the middle and as large as fits. */
export function lookAt(s: Session, all = false): boolean {
  const { objects, stage } = s.view.getState();
  const now = freeView(s);
  const ball = sceneBall(s, objects.length && !all ? objects : null);
  if (!now || !ball) return false;
  glideTo(s, frameOrbit(now, ball, stage, s.comp().width));
  return true;
}

/** Steps back far enough to show everything when something new is not wholly in sight. */
export function showNew(s: Session, ids: readonly string[]) {
  // After the stage has drawn it, because only then its size is known.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const layer = sceneAt(s);
      const scene = sceneOf(layer ?? undefined);
      const link = stageLink(s);
      const frame = layer && link?.scene(layer.id);
      if (!scene || !link || !frame || !orbitIn(s.comp(), s.view.getState())) return;
      const time = toSceneTime(layer, s.view.getState().time);
      // Lights and cameras have no size, only a place.
      const spots = ids.flatMap((id) => {
        const o = scene.objects[id];
        const at = o && originOf(objectMatrix(scene, o, time));
        return at ? [{ min: at, max: at }] : [];
      });
      const box = join([boundsOf(link.renderer, frame, scene, ids) ?? [], spots].flat());
      if (!box) return;
      const { min, max } = box;
      const hidden = [0, 1, 2, 3, 4, 5, 6, 7].some((i) => {
        const corner = [0, 1, 2].map((k) => (i & (1 << k) ? max[k] : min[k])) as Vec3;
        const p = projectPoint(frame, corner);
        return !p || p.x < 0 || p.y < 0 || p.x > frame.width || p.y > frame.height;
      });
      const now = freeView(s);
      const all = join([boundsOf(link.renderer, frame, scene, null) ?? [], box].flat());
      if (!hidden || !now || !all) return;
      glideTo(s, frameOrbit(now, ballOf(all), s.view.getState().stage, s.comp().width));
    }),
  );
}

export function comeNearer(s: Session, factor: number) {
  const now = freeView(s);
  if (now) glideTo(s, dollyOrbit(now, factor));
}

export function toggleFree(s: Session) {
  hold();
  const view = s.view.getState();
  const free = orbitIn(s.comp(), view);
  view.set({ orbit: free ? null : freeView(s) });
}

/** The scene's camera, or one that is given, to where the free view stands. */
export function cameraToView(s: Session, layer: LayerOf<"scene">, camera: SceneObject) {
  const view = s.view.getState();
  const comp = s.comp();
  const orbit = orbitIn(comp, view);
  const scene = sceneOf(layer);
  if (!orbit || !scene) return;
  const parent = parentOf(scene, camera, toSceneTime(layer, view.time));
  const position = intoSpace(parent, add(eyeOf(orbit), originOf(parent), -1));
  if (!position) return;
  const value = (path: string, v: unknown) =>
    writeValue(
      comp,
      { layerId: layer.id, path: scenePath("object", camera.id, path) },
      view.time,
      v,
    );
  const error = s.run(
    [
      ...value("position", position.map((v) => Math.round(v * 100) / 100) as Vec3),
      // A camera that follows an object turns by itself.
      ...(camera.type === "camera" && camera.targetId ? [] : value("rotation", rotationOf(orbit))),
    ],
    "Set camera to view",
  );
  if (!error) view.set({ orbit: null });
}

/** Right and towards the viewer along the floor: what comes nearer is never hidden. */
export function floorWays(o: Pick<SceneOrbit, "yaw" | "pitch">): { right: Vec3; near: Vec3 } {
  const [right] = axesOf(o);
  return { right, near: [Math.sin((o.yaw * Math.PI) / 180), 0, Math.cos((o.yaw * Math.PI) / 180)] };
}
