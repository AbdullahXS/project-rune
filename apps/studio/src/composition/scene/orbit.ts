import type {
  Composition,
  Layer,
  LayerOf,
  RuneDocument,
  SceneObjectOf,
  Vec2,
  Vec3,
} from "@rune/document";
import { createSceneObject } from "@rune/document";
import { cameraAt, type FrameCamera, naturalDistance, SENSOR_WIDTH } from "@rune/motion";
import type { SceneOrbit, ViewState } from "../view-store.ts";
import { activeScene } from "./active.ts";
import { toSceneTime } from "./bind.ts";
import { add, anglesOf, column, dot, originOf } from "./view.ts";

/** Walking around a scene without touching its camera. Pure. */

const RAD = Math.PI / 180;
const VIEWER = "o_viewer00000";
/** A view without perspective is one from very far away through a very long lens. */
const FAR = 40;
/** Not quite straight up or down, where there is no level any more. */
const STEEP = 89.9;

/** Right, up and back of the view. */
export function axesOf({ yaw, pitch }: Pick<SceneOrbit, "yaw" | "pitch">): [Vec3, Vec3, Vec3] {
  const [sy, cy, sp, cp] = [
    Math.sin(yaw * RAD),
    Math.cos(yaw * RAD),
    Math.sin(pitch * RAD),
    Math.cos(pitch * RAD),
  ];
  return [
    [cy, 0, -sy],
    [-sy * sp, cp, -cy * sp],
    [sy * cp, sp, cy * cp],
  ];
}
export const eyeOf = (o: SceneOrbit): Vec3 => add(o.target, axesOf(o)[2], o.distance);

/** Rotation values, x then y then z, of a camera that looks the way the orbit does. */
export const rotationOf = (o: Pick<SceneOrbit, "yaw" | "pitch">): Vec3 =>
  anglesOf(...axesOf(o)).map((v) => Math.round(v * 1e4) / 1e4 + 0) as Vec3;

export function orbitFrom(
  camera: FrameCamera,
  width: number,
  focus?: Vec3,
  layerId = "",
): SceneOrbit {
  const eye = originOf(camera.matrix);
  const back = column(camera.matrix, 2);
  const depth = focus ? -dot(add(focus, eye, -1), back) : 0;
  const distance = Math.max(10, depth > 10 ? depth : naturalDistance(width, camera.lens));
  return {
    layerId,
    target: add(eye, back, -distance),
    distance,
    lens: camera.lens,
    yaw: Math.atan2(back[0], back[2]) / RAD,
    pitch: Math.max(-STEEP, Math.min(STEEP, Math.asin(Math.max(-1, Math.min(1, back[1]))) / RAD)),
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
  return orbitFrom(camera, width, focus, layer.id);
};

/**
 * Turns by a drag in screen pixels, never over the top. What is at `pivot` keeps its place on
 * screen; without one that is the point looked at.
 */
export function turnOrbit(o: SceneOrbit, dx: number, dy: number, pivot = o.target): SceneOrbit {
  const { flat: _flat, ...rest } = o;
  const next = {
    ...rest,
    yaw: o.yaw - dx * 0.4,
    pitch: Math.max(-STEEP, Math.min(STEEP, o.pitch + dy * 0.4)),
  };
  const away = add(o.target, pivot, -1);
  const [from, to] = [axesOf(o), axesOf(next)];
  return {
    ...next,
    target: to.reduce((sum, axis, i) => add(sum, axis, dot(away, from[i] as Vec3)), pivot),
  };
}

/** `units` is how much of the scene one screen pixel covers at the point looked at. */
export function panOrbit(o: SceneOrbit, dx: number, dy: number, units: number): SceneOrbit {
  const [right, up] = axesOf(o);
  return { ...o, target: add(add(o.target, right, -dx * units), up, dy * units) };
}

/** Comes nearer (below 1) or goes away, with what is at `towards` staying where it is on screen. */
export function dollyOrbit(o: SceneOrbit, factor: number, towards?: Vec3): SceneOrbit {
  const distance = Math.max(1, Math.min(1e5, o.distance * factor));
  const by = distance / o.distance;
  if (!towards) return { ...o, distance };
  const back = axesOf(o)[2];
  if (o.flat) {
    const off = add(towards, o.target, -1);
    return {
      ...o,
      distance,
      target: add(o.target, add(off, back, -dot(off, back)), 1 - by),
    };
  }
  const eye = eyeOf(o);
  const next = add(eye, add(towards, eye, -1), 1 - by);
  return { ...o, distance, target: add(next, back, -distance) };
}

/** How far around the target the ball `radius` just fills most of the stage. */
export function frameOrbit(
  o: SceneOrbit,
  ball: { center: Vec3; radius: number },
  stage: ViewState["stage"],
  width: number,
): SceneOrbit {
  const focal = focalOf(o, stage, width);
  const room = Math.max(40, Math.min(stage.width, stage.height) * 0.36);
  // Beside a ball its outline stands wider than its middle.
  const distance = Math.hypot((focal * ball.radius) / room, o.flat ? 0 : ball.radius);
  return { ...o, target: ball.center, distance: Math.max(1, distance) };
}

/** Pixels of the stage that one unit covers at a distance of one. */
export const focalOf = (o: Pick<SceneOrbit, "lens">, stage: ViewState["stage"], width: number) =>
  (o.lens * width * stage.fit) / SENSOR_WIDTH;
/** How much of the scene one pixel of the stage covers at the point looked at. */
export const unitsOf = (o: SceneOrbit, stage: ViewState["stage"], width: number) =>
  o.distance / focalOf(o, stage, width);

/** The point of the plane through the target that shows at a point of the stage. */
export function besideTarget(
  o: SceneOrbit,
  [x, y]: Vec2,
  stage: ViewState["stage"],
  width: number,
): Vec3 {
  const units = unitsOf(o, stage, width);
  const [right, up] = axesOf(o);
  return add(
    add(o.target, right, (x - stage.width / 2) * units),
    up,
    (stage.height / 2 - y) * units,
  );
}

export type Side = "front" | "back" | "right" | "left" | "top" | "bottom";
/** Yaw and pitch of the views along the axes. */
export const SIDES: Record<Side, [number, number]> = {
  front: [0, 0],
  back: [180, 0],
  right: [90, 0],
  left: [-90, 0],
  top: [0, STEEP],
  bottom: [0, -STEEP],
};
export const sideOrbit = (o: SceneOrbit, side: Side): SceneOrbit => {
  const [yaw, pitch] = SIDES[side];
  // The short way round.
  return { ...o, yaw: yaw + 360 * Math.round((o.yaw - yaw) / 360), pitch, flat: true };
};
/** The axis a flat view looks along: 0 x, 1 y, 2 z. */
export function flatAxis(o: SceneOrbit): 0 | 1 | 2 | null {
  if (!o.flat) return null;
  if (Math.abs(o.pitch) > 80) return 1;
  return Math.abs(Math.sin(o.yaw * RAD)) > 0.5 ? 0 : 2;
}

/** Between two views, for moving there. */
export function betweenOrbits(a: SceneOrbit, b: SceneOrbit, k: number): SceneOrbit {
  const mix = (x: number, y: number) => x + (y - x) * k;
  const { flat: _flat, ...rest } = b;
  return {
    ...rest,
    target: a.target.map((v, i) => mix(v, b.target[i] as number)) as Vec3,
    distance: Math.exp(mix(Math.log(a.distance), Math.log(b.distance))),
    yaw: mix(a.yaw, b.yaw),
    pitch: mix(a.pitch, b.pitch),
    lens: mix(a.lens, b.lens),
  };
}

type Seen = Pick<ViewState, "orbit" | "layers" | "compositionId" | "stage" | "time">;
/** The free view that is in use: its scene is the one being worked on. */
export function orbitIn(comp: Composition | undefined, view: Seen): SceneOrbit | null {
  const { orbit } = view;
  return orbit && activeScene(comp, view)?.id === orbit.layerId ? orbit : null;
}

let last: { doc: RuneDocument; key: string; orbit: SceneOrbit; made: RuneDocument } | null = null;

/**
 * The document as the stage shows it: in the free view the scene alone fills the whole stage, one
 * composition pixel for each of the screen's, as seen by a camera that is not in the project.
 */
export function viewedDoc(doc: RuneDocument, view: Seen): RuneDocument {
  const comp = doc.compositions?.[view.compositionId];
  const orbit = orbitIn(comp, view);
  const layer = comp?.layers[orbit?.layerId ?? ""];
  const scene = layer?.type === "scene" ? doc.scenes?.[layer.props.sceneId] : undefined;
  if (!orbit || !comp || layer?.type !== "scene" || !scene) return doc;
  const [width, height] = [view.stage.width, view.stage.height].map((n) =>
    Math.min(16384, Math.max(16, Math.round(n))),
  ) as [number, number];
  const key = `${layer.id}:${width}x${height}:${view.stage.fit}`;
  if (last?.doc === doc && last.orbit === orbit && last.key === key) return last.made;
  const far = orbit.flat ? FAR : 1;
  const lens = (orbit.lens * comp.width * view.stage.fit * far) / width;
  const camera: SceneObjectOf<"camera"> = {
    ...createSceneObject("camera", {
      position: { v: eyeOf({ ...orbit, distance: orbit.distance * far }) },
      rotation: { v: rotationOf(orbit) },
      lens: { v: lens },
    }),
    id: VIEWER,
  };
  const { haze, ...clear } = scene;
  const shown = {
    id: layer.id,
    type: "scene",
    name: layer.name,
    start: layer.start,
    end: layer.end,
    ...(layer.hidden && { hidden: true }),
    ...(layer.locked && { locked: true }),
    blend: "normal",
    masks: [],
    effects: [],
    transform: {
      anchor: { v: [0, 0] },
      position: { v: [width / 2, height / 2] },
      scale: { v: [1, 1] },
      rotation: { v: 0 },
      opacity: { v: 1 },
    },
    props: { ...layer.props, width, height, cameraId: VIEWER },
  } as Layer;
  const made: RuneDocument = {
    ...doc,
    scenes: {
      ...doc.scenes,
      [scene.id]: {
        // From so far away haze would hide everything.
        ...(orbit.flat ? clear : scene),
        objects: { ...scene.objects, [VIEWER]: camera },
      } as typeof scene,
    },
    compositions: {
      ...doc.compositions,
      [comp.id]: { ...comp, width, height, layers: { [layer.id]: shown }, layerOrder: [layer.id] },
    },
  };
  last = { doc, orbit, key, made };
  return made;
}
