/** Builders for documents with 3D scenes, made with the document package's own. */
import {
  createMaterial,
  createScene,
  createSceneObject,
  type Material,
  type MaterialLook,
  type RuneDocument,
  type Scene,
  type SceneObject,
  type Vec3,
} from "@rune/document";
import { naturalDistance } from "@rune/motion";
import { composition, document, layer, v } from "./scene.ts";

let count = 0;
const ids = (prefix: string) => `${prefix}_${String(++count).padStart(8, "0")}`;

export const material = (look: MaterialLook, set: Partial<Material> = {}) =>
  createMaterial(look, set, ids);

type Shape = "box" | "sphere" | "cylinder" | "torus";

export const solid = (shape: Shape, of: Material, position: Vec3, size: Vec3, extra: object = {}) =>
  createSceneObject(
    "shape",
    {
      shape,
      material: of.id,
      position: v(position),
      size: v(size),
      radius: v(shape === "box" ? 16 : 0),
      ...extra,
    },
    ids,
  );

export const light = (set: object = {}) => createSceneObject("light", set, ids);
export const camera = (position: Vec3, set: object = {}) =>
  createSceneObject("camera", { position: v(position), ...set }, ids);
export const group = (position: Vec3) => createSceneObject("group", { position: v(position) }, ids);
export const plane = (of: Material, position: Vec3, size: [number, number], extra: object = {}) =>
  createSceneObject(
    "plane",
    { material: of.id, position: v(position), size: v(size), ...extra },
    ids,
  );

export const title = (
  text: string,
  of: Material,
  position: Vec3,
  size: number,
  extra: object = {},
) =>
  createSceneObject(
    "text",
    {
      text,
      font: { token: "font.display" },
      weight: 800,
      size: v(size),
      position: v(position),
      materials: { front: of.id },
      ...extra,
    },
    ids,
  );

/** A mark in three colours. */
export const logo = (of: Material, position: Vec3, extra: object = {}) =>
  createSceneObject(
    "vector",
    { assetId: "a_logo0000", position: v(position), materials: { front: of.id }, ...extra },
    ids,
  );

const LOGO = {
  id: "a_logo0000",
  kind: "vector",
  name: "Logo",
  origin: "drawn",
  viewBox: [0, 0, 400, 400],
  rootIds: ["v_disc0000", "v_bar00000", "v_dot00000"],
  nodes: {
    v_disc0000: {
      id: "v_disc0000",
      type: "ellipse",
      cx: 200,
      cy: 200,
      rx: 180,
      ry: 180,
      fill: "#2b50d8",
    },
    v_bar00000: {
      id: "v_bar00000",
      type: "rect",
      x: 80,
      y: 165,
      width: 240,
      height: 70,
      rx: 35,
      fill: "#f4efe4",
    },
    v_dot00000: {
      id: "v_dot00000",
      type: "ellipse",
      cx: 285,
      cy: 200,
      rx: 52,
      ry: 52,
      fill: "#ff6a3d",
    },
  },
};

export interface Stage {
  objects: SceneObject[];
  materials?: Material[];
  set?: Partial<Omit<Scene, "id" | "objects" | "objectOrder" | "materials">>;
  cameraId?: string;
  width?: number;
  height?: number;
}

export function scene(stage: Stage): Scene {
  const made = createScene(stage.set, ids);
  for (const o of stage.objects) {
    made.objects[o.id] = o;
    made.objectOrder.push(o.id);
  }
  for (const m of stage.materials ?? []) made.materials[m.id] = m;
  return made;
}

export const sceneLayer = (
  of: Scene,
  stage: { width: number; height: number; cameraId?: string },
  extra: object = {},
) =>
  layer(
    "scene",
    {
      sceneId: of.id,
      ...(stage.cameraId && { cameraId: stage.cameraId }),
      width: stage.width,
      height: stage.height,
      offset: 0,
      speed: 1,
    },
    { position: [stage.width / 2, stage.height / 2], ...extra },
  );

export function withScenes(doc: RuneDocument, ...scenes: Scene[]): RuneDocument {
  const environment = {
    id: "a_white000",
    kind: "environment",
    name: "White sky",
    origin: "upload",
    storage: { key: "w", mime: "image/vnd.radiance", bytes: 1, sha256: "white" },
  };
  const display = { family: "Geist", source: "google", weights: [800], fallback: "sans-serif" };
  return {
    ...doc,
    dna: { ...doc.dna, font: { ...doc.dna.font, display } },
    assets: { ...doc.assets, a_white000: environment, a_logo0000: LOGO },
    scenes: Object.fromEntries(scenes.map((s) => [s.id, s])),
  } as unknown as RuneDocument;
}

/** One scene filling one composition. */
export function single(stage: Stage, background = "#000000"): RuneDocument {
  const { width = 320, height = 200 } = stage;
  const made = scene(stage);
  const comp = composition(
    [sceneLayer(made, { width, height, ...(stage.cameraId && { cameraId: stage.cameraId }) })],
    { width, height, background },
  );
  return withScenes(document(comp), made);
}

export const white = {
  environment: {
    source: { kind: "asset" as const, assetId: "a_white000" },
    intensity: v(1),
    rotation: v(0),
  },
};
export const studio = (preset: "soft" | "contrast" | "rim" | "daylight", intensity = 1) => ({
  environment: {
    source: { kind: "studio" as const, preset },
    intensity: v(intensity),
    rotation: v(0),
  },
});
export const dark = {
  environment: { source: { kind: "none" as const }, intensity: v(0), rotation: v(0) },
};

/** A tall box on a ground, lit as the Studio lights a new scene: a panel at the left and a sky. */
export function standing(
  { shadow = 0.5, key = true, sky = true }: { shadow?: number; key?: boolean; sky?: boolean } = {},
  width = 640,
  height = 360,
): RuneDocument {
  const of = material("plastic");
  const far = naturalDistance(width);
  const tilt = (4 * Math.PI) / 180;
  const eye = camera([0, Math.sin(tilt) * far, Math.cos(tilt) * far], { rotation: v([-4, 0, 0]) });
  const at: Vec3 = [-width * 0.4, width * 0.45, width * 0.55];
  const [x, y, z] = at.map((n) => -n / Math.hypot(...at)) as Vec3;
  const deg = 180 / Math.PI;
  const panel = light({
    position: v(at),
    rotation: v([Math.asin(y) * deg, Math.atan2(-x, -z) * deg, 0]),
    intensity: v(5),
    size: v([width * 0.35, width * 0.35]),
  });
  return single(
    {
      width,
      height,
      cameraId: eye.id,
      materials: [of],
      objects: [eye, solid("box", of, [0, 0, 0], [60, 200, 60]), ...(key ? [panel] : [])],
      set: {
        ...(sky ? studio("soft") : dark),
        ground: { y: v(-100), shadow: v(shadow), softness: v(0.6), reflection: v(0.1) },
      },
    },
    "#d8d6d0",
  );
}
