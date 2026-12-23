import type { Composition, LayerOf, RuneDocument, SceneObjectOf, Vec3 } from "@rune/document";
import { createSceneObject } from "@rune/document";
import { cameraAt, type FrameCamera, naturalDistance } from "@rune/motion";
import type { SceneOrbit, ViewState } from "../view-store.ts";
import { toSceneTime } from "./bind.ts";
import { add, column, originOf } from "./view.ts";

/** Walking around a scene without touching its camera. Pure. */

const RAD = Math.PI / 180;
const VIEWER = "o_viewer00000";
/** The lens of the viewing camera. */
const LENS = 50;

/** From the point looked at towards the eye. */
const backOf = ({ yaw, pitch }: SceneOrbit): Vec3 => [
  Math.sin(yaw * RAD) * Math.cos(pitch * RAD),
  Math.sin(pitch * RAD),
  Math.cos(yaw * RAD) * Math.cos(pitch * RAD),
];
export const eyeOf = (o: SceneOrbit): Vec3 => add(o.target, backOf(o), o.distance);

/** Rotation values, x then y then z, of a camera that looks the way the orbit does. */
export function rotationOf({ yaw, pitch }: SceneOrbit): Vec3 {
  // Built from the view's own axes: x stays level.
  const [sy, cy, sp, cp] = [
    Math.sin(yaw * RAD),
    Math.cos(yaw * RAD),
    Math.sin(pitch * RAD),
    Math.cos(pitch * RAD),
  ];
  // right = (cy, 0, -sy), up = (-sy sp, cp, -cy sp), back = (sy cp, sp, cy cp)
  const right: Vec3 = [cy, 0, -sy];
  const up: Vec3 = [-sy * sp, cp, -cy * sp];
  const back: Vec3 = [sy * cp, sp, cy * cp];
  const y = Math.asin(Math.max(-1, Math.min(1, -right[2])));
  // Looking straight sideways, x and z turn around the same line; z takes none of it.
  const flat = Math.abs(right[2]) > 0.999999;
  const x = flat ? Math.atan2(-back[1], up[1]) : Math.atan2(up[2], back[2]);
  const z = flat ? 0 : Math.atan2(right[1], right[0]);
  return [x / RAD, y / RAD, z / RAD].map((v) => Math.round(v * 1e4) / 1e4 + 0) as Vec3;
}

export function orbitFrom(camera: FrameCamera, width: number, focus?: Vec3): SceneOrbit {
  const eye = originOf(camera.matrix);
  const back = column(camera.matrix, 2);
  const depth = focus
    ? -add(focus, eye, -1).reduce((sum, v, i) => sum + v * (back[i] as number), 0)
    : 0;
  // The free camera has its own lens; standing closer or farther keeps things the same size.
  const distance = Math.max(10, depth > 10 ? depth : naturalDistance(width, camera.lens));
  const target = add(eye, back, -distance);
  return {
    target,
    distance: (distance * LENS) / camera.lens,
    yaw: Math.atan2(back[0], back[2]) / RAD,
    pitch: Math.max(-89.9, Math.min(89.9, Math.asin(Math.max(-1, Math.min(1, back[1]))) / RAD)),
  };
}

export const startOrbit = (
  comp: Composition,
  doc: RuneDocument,
  layer: LayerOf<"scene">,
  time: number,
  focus?: Vec3,
): SceneOrbit | null => {
  const scene = doc.scenes?.[layer.props.sceneId];
  if (!scene || !comp) return null;
  const { width, height, cameraId } = layer.props;
  const camera = cameraAt(scene, toSceneTime(layer, time), {
    width,
    height,
    ...(cameraId && { cameraId }),
  });
  return orbitFrom(camera, width, focus);
};

/** Turns by a drag in screen pixels: half a degree each, never over the top. */
export const turnOrbit = (o: SceneOrbit, dx: number, dy: number): SceneOrbit => ({
  ...o,
  yaw: o.yaw - dx * 0.4,
  pitch: Math.max(-89.9, Math.min(89.9, o.pitch + dy * 0.4)),
});
/** `units` is how much of the scene one screen pixel covers at the point looked at. */
export function panOrbit(o: SceneOrbit, dx: number, dy: number, units: number): SceneOrbit {
  const [sy, cy, sp, cp] = [
    Math.sin(o.yaw * RAD),
    Math.cos(o.yaw * RAD),
    Math.sin(o.pitch * RAD),
    Math.cos(o.pitch * RAD),
  ];
  const right: Vec3 = [cy, 0, -sy];
  const up: Vec3 = [-sy * sp, cp, -cy * sp];
  return { ...o, target: add(add(o.target, right, -dx * units), up, dy * units) };
}
export const dollyOrbit = (o: SceneOrbit, factor: number): SceneOrbit => ({
  ...o,
  distance: Math.max(1, Math.min(1e6, o.distance * factor)),
});

let last: { doc: RuneDocument; orbit: SceneOrbit; id: string; made: RuneDocument } | null = null;

/** The document as the stage shows it: with the free camera in the picked scene layer. */
export function viewedDoc(
  doc: RuneDocument,
  { orbit, layers, compositionId }: Pick<ViewState, "orbit" | "layers" | "compositionId">,
): RuneDocument {
  const comp = doc.compositions?.[compositionId];
  const layer = comp?.layers[layers.at(-1) ?? ""];
  const scene = layer?.type === "scene" ? doc.scenes?.[layer.props.sceneId] : undefined;
  if (!orbit || !comp || layer?.type !== "scene" || !scene) return doc;
  if (last?.doc === doc && last.orbit === orbit && last.id === layer.id) return last.made;
  const camera: SceneObjectOf<"camera"> = {
    ...createSceneObject("camera", {
      position: { v: eyeOf(orbit) },
      rotation: { v: rotationOf(orbit) },
      lens: { v: LENS },
    }),
    id: VIEWER,
  };
  const shown = { ...layer, props: { ...layer.props, cameraId: VIEWER } };
  const made: RuneDocument = {
    ...doc,
    scenes: {
      ...doc.scenes,
      [scene.id]: { ...scene, objects: { ...scene.objects, [VIEWER]: camera } },
    },
    compositions: {
      ...doc.compositions,
      [comp.id]: { ...comp, layers: { ...comp.layers, [layer.id]: shown } },
    },
  };
  last = { doc, orbit, id: layer.id, made };
  return made;
}
