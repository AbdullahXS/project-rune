import type {
  Animated,
  Material,
  Modifier,
  ModifierOf,
  RuneDocument,
  Scene,
  SceneObject,
  SceneObjectOf,
  Vec2,
  Vec3,
} from "@rune/document";
import { colorAt, type Frame, frameAt, resolveColor } from "./evaluate.ts";
import { numberAt, vecAt } from "./expression/values.ts";
import type { Rgba } from "./interpolate.ts";
import { hash } from "./noise.ts";
import { type FrameSelector, selectorAt } from "./selector.ts";
import {
  IDENTITY4,
  invert4,
  lookAt,
  type Matrix4,
  multiply4,
  placeMatrix,
  position3At,
  vec3At,
} from "./space.ts";

/** A 3D scene at one moment, seen by one camera. Plain data: no keys, tokens or DOM. */
export interface SceneFrame {
  sceneId: string;
  /** Size of the view in composition pixels. */
  width: number;
  height: number;
  background: Rgba | null;
  camera: FrameCamera;
  environment: {
    source: Scene["environment"]["source"];
    intensity: number;
    /** Degrees around the upright axis. */
    rotation: number;
  };
  ground?: { y: number; shadow: number; softness: number; reflection: number };
  haze?: {
    color: Rgba;
    /** Share of light lost over 1000 units, 0-1. */
    density: number;
    beams: number;
    forward: number;
    layer?: { y: number; depth: number };
  };
  materials: Record<string, FrameMaterial>;
  solids: FrameSolid[];
  lights: FrameLight[];
}

export interface FrameCamera {
  /** Camera space to scene space; it looks along its own -z. */
  matrix: Matrix4;
  /** Full-frame millimetres. */
  lens: number;
  /** Vertical angle of view in degrees. */
  fov: number;
  blur?: { fStop: number; distance: number };
}

export interface FrameTexture {
  source: { kind: "asset"; assetId: string } | { kind: "comp"; frame: Frame };
  repeat: Vec2;
  offset: Vec2;
  rotation: number;
}
export interface FrameMaterial {
  color: Rgba;
  metalness: number;
  roughness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  transmission: number;
  ior: number;
  thickness: number;
  emissive: Rgba;
  emissiveIntensity: number;
  opacity: number;
  maps: Partial<Record<keyof NonNullable<Material["maps"]>, FrameTexture>>;
}

interface FrameExtrude {
  depth: number;
  bevel?: { size: number; profile: "round" | "chamfer"; segments: number };
  materials: { front: string; side: string; bevel: string };
}
export interface FrameSceneAnimator {
  selector: FrameSelector;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  opacity: number;
}
export type FrameShape3D =
  | ({
      type: "text";
      text: string;
      /** Key in `dna.font`. */
      font: string;
      weight: number;
      italic: boolean;
      size: number;
      tracking: number;
      leading: number;
      align: "left" | "center" | "right";
      animators: FrameSceneAnimator[];
    } & FrameExtrude)
  | ({ type: "vector"; assetId: string; frontColor: "drawing" | "material" } & FrameExtrude)
  | {
      type: "shape";
      shape: SceneObjectOf<"shape">["shape"];
      size: Vec3;
      radius: number;
      material: string;
    }
  | { type: "plane"; size: Vec2; material: string; bothSides: boolean }
  | { type: "model"; assetId: string; fit: number; parts: Record<string, string> }
  | { type: "mesh"; assetId: string; materials: string[]; edgeAngle: number }
  /** Another shape after its modifiers. */
  | { type: "modified"; base: FrameShape3D; steps: FrameModifier[] };

type Settled<K extends "mirror" | "array" | "bevel" | "thickness" | "bend" | "twist"> = {
  [P in keyof Omit<ModifierOf<K>, "id" | "off">]: ModifierOf<K>[P] extends Animated<infer V>
    ? V
    : ModifierOf<K>[P];
};
/** A modifier at one moment. */
export type FrameModifier =
  | Settled<"mirror">
  | Settled<"array">
  | Omit<ModifierOf<"subdivide">, "id" | "off">
  | Settled<"bevel">
  | {
      kind: "boolean";
      how: ModifierOf<"boolean">["how"];
      /** The other body, and where it stands seen from this one. Null when none is chosen. */
      other: { shape: FrameShape3D; matrix: Matrix4 } | null;
    }
  | Settled<"thickness">
  | Omit<ModifierOf<"smooth">, "id" | "off">
  | Settled<"bend">
  | Settled<"twist">;

export interface FrameSolid {
  id: string;
  /** One matrix per copy, object space to scene space. */
  matrices: Matrix4[];
  castShadow: boolean;
  receiveShadow: boolean;
  shape: FrameShape3D;
}

export interface FrameLight {
  id: string;
  light: SceneObjectOf<"light">["light"];
  /** The light shines along its own -z. */
  matrix: Matrix4;
  color: Rgba;
  intensity: number;
  size: Vec2;
  /** Full angle of a spot in degrees. */
  angle: number;
  softness: number;
  castShadow: boolean;
}

/** Width of the film the lens numbers refer to, in millimetres. */
export const SENSOR_WIDTH = 36;
const DEFAULT_LENS = 50;

/** How far a camera stands back so that the plane z = 0 has composition size. */
export const naturalDistance = (width: number, lens = DEFAULT_LENS) =>
  (width * lens) / SENSOR_WIDTH;

const fovOf = (width: number, height: number, lens: number) =>
  (2 * Math.atan(((SENSOR_WIDTH / 2) * height) / width / lens) * 180) / Math.PI;

/**
 * Width of the blur spot of a point `depth` in front of the camera, as a fraction of the picture's
 * width. The real lens formula, with one unit as a millimetre.
 */
export function blurSize(camera: Pick<FrameCamera, "lens" | "blur">, depth: number): number {
  if (!camera.blur || depth <= 0) return 0;
  const { fStop, distance } = camera.blur;
  const focus = Math.max(distance, camera.lens * 1.01);
  const spot =
    ((camera.lens * camera.lens) / fStop) *
    (Math.abs(depth - focus) / (depth * (focus - camera.lens)));
  return spot / SENSOR_WIDTH;
}

const local = (o: SceneObject, t: number) =>
  placeMatrix(position3At(o.position, t), vec3At(o.rotation, t), vec3At(o.scale, t));

/** Matrices of an object's copies in its own space. */
function copiesAt(o: SceneObject, t: number): Matrix4[] {
  const c = "copies" in o ? o.copies : undefined;
  if (!c) return [IDENTITY4];
  const one: Vec3 = [1, 1, 1];
  if (c.kind === "grid") {
    const gap = vec3At(c.gap, t);
    const [nx, ny, nz] = c.count;
    const out: Matrix4[] = [];
    for (let z = 0; z < nz; z++) {
      for (let y = 0; y < ny; y++) {
        for (let x = 0; x < nx; x++) {
          const at = [x - (nx - 1) / 2, y - (ny - 1) / 2, z - (nz - 1) / 2];
          out.push(placeMatrix(at.map((v, i) => v * (gap[i] as number)) as Vec3, [0, 0, 0], one));
        }
      }
    }
    return out;
  }
  if (c.kind === "ring") {
    const radius = numberAt(c.radius, t);
    return Array.from({ length: c.count }, (_, i) => {
      const turn = (i / c.count) * 360;
      const a = (turn * Math.PI) / 180;
      const at: Vec3 = [Math.sin(a) * radius, 0, Math.cos(a) * radius];
      return placeMatrix(at, [0, c.face ? turn : 0, 0], one);
    });
  }
  const box = vec3At(c.box, t);
  const [small, large] = c.scale ?? [1, 1];
  return Array.from({ length: c.count }, (_, i) => {
    const random = (k: number) => hash(i, k, c.seed);
    const at = box.map((side, k) => (random(k) - 0.5) * side) as Vec3;
    const turn = [3, 4, 5].map((k) => (random(k) - 0.5) * 2 * (c.turn ?? 0)) as Vec3;
    const size = small + (large - small) * random(6);
    return placeMatrix(at, turn, [size, size, size]);
  });
}

/** Every place an object stands: its groups' and its own copies multiply. */
function placesOf(scene: Scene, object: SceneObject, t: number, withCopies: boolean): Matrix4[] {
  const chain: SceneObject[] = [];
  const seen = new Set<string>();
  for (let o: SceneObject | undefined = object; o && !seen.has(o.id); ) {
    seen.add(o.id);
    chain.unshift(o);
    o = o.parentId ? scene.objects[o.parentId] : undefined;
  }
  let places: Matrix4[] = [IDENTITY4];
  for (const o of chain) {
    const own = local(o, t);
    const steps = withCopies ? copiesAt(o, t).map((c) => multiply4(own, c)) : [own];
    places = places.flatMap((place) => steps.map((step) => multiply4(place, step)));
    // Copies of copies grow fast; past this many nothing more is added.
    if (places.length > MAX_COPIES) places.length = MAX_COPIES;
  }
  return places;
}
export const MAX_COPIES = 50_000;

/** Object space to scene space, groups included, copies left out. */
export const objectMatrix = (scene: Scene, object: SceneObject, t: number): Matrix4 =>
  placesOf(scene, object, t, false)[0] as Matrix4;

const isHidden = (scene: Scene, object: SceneObject): boolean => {
  const seen = new Set<string>();
  for (let o: SceneObject | undefined = object; o && !seen.has(o.id); ) {
    if (o.hidden) return true;
    seen.add(o.id);
    o = o.parentId ? scene.objects[o.parentId] : undefined;
  }
  return false;
};

const originOf = (m: Matrix4): Vec3 => [m[12] as number, m[13] as number, m[14] as number];

export function cameraAt(
  scene: Scene,
  t: number,
  view: { width: number; height: number; cameraId?: string },
): FrameCamera {
  const found = view.cameraId ? scene.objects[view.cameraId] : undefined;
  if (found?.type !== "camera") {
    return {
      matrix: placeMatrix([0, 0, naturalDistance(view.width)], [0, 0, 0], [1, 1, 1]),
      lens: DEFAULT_LENS,
      fov: fovOf(view.width, view.height, DEFAULT_LENS),
    };
  }
  const lens = numberAt(found.lens, t);
  const world = objectMatrix(scene, found, t);
  const eye = originOf(world);
  const target = found.targetId ? scene.objects[found.targetId] : undefined;
  let matrix: Matrix4;
  if (target) {
    matrix = lookAt(eye, originOf(objectMatrix(scene, target, t)), vec3At(found.rotation, t)[2]);
  } else {
    // A scaled group must not stretch the picture, so only the directions are kept.
    const axis = (i: number) => {
      const v = world.slice(i * 4, i * 4 + 3) as number[];
      const size = Math.hypot(...v) || 1;
      return v.map((n) => n / size);
    };
    matrix = [...axis(0), 0, ...axis(1), 0, ...axis(2), 0, ...eye, 1];
  }
  const focus = found.blur?.focus;
  let distance = 0;
  if (focus?.kind === "distance") distance = numberAt(focus.distance, t);
  else if (focus) {
    const object = scene.objects[focus.objectId];
    // Distance along the view, as focus on a real lens.
    const at = object ? originOf(objectMatrix(scene, object, t)) : eye;
    const back = [matrix[8], matrix[9], matrix[10]] as Vec3;
    distance = -at.reduce((sum, v, i) => sum + (v - (eye[i] as number)) * (back[i] as number), 0);
  }
  return {
    matrix,
    lens,
    fov: fovOf(view.width, view.height, lens),
    ...(found.blur && { blur: { fStop: numberAt(found.blur.fStop, t), distance } }),
  };
}

const optional = (value: Animated<number> | undefined, t: number, fallback: number) =>
  value ? numberAt(value, t) : fallback;

function materialAt(doc: RuneDocument, m: Material, t: number, depth: number): FrameMaterial {
  const maps: FrameMaterial["maps"] = {};
  for (const [key, map] of Object.entries(m.maps ?? {}) as [
    keyof FrameMaterial["maps"],
    NonNullable<NonNullable<Material["maps"]>["color"]> | undefined,
  ][]) {
    if (!map) continue;
    let source: FrameTexture["source"];
    if (map.source.kind === "asset") source = map.source;
    else {
      const comp = doc.compositions?.[map.source.compId];
      const time = t + map.source.offset;
      if (!comp || depth >= 32 || time < 0 || time >= comp.duration) continue;
      source = { kind: "comp", frame: frameAt(doc, comp, time, depth + 1) };
    }
    maps[key] = {
      source,
      repeat: map.repeat ?? [1, 1],
      offset: map.offset ?? [0, 0],
      rotation: map.rotation ?? 0,
    };
  }
  return {
    color: colorAt(doc, m.color, t),
    metalness: numberAt(m.metalness, t),
    roughness: numberAt(m.roughness, t),
    clearcoat: optional(m.clearcoat, t, 0),
    clearcoatRoughness: optional(m.clearcoatRoughness, t, 0),
    transmission: optional(m.transmission, t, 0),
    ior: m.ior ?? 1.5,
    thickness: optional(m.thickness, t, 0),
    emissive: m.emissive ? colorAt(doc, m.emissive.color, t) : [0, 0, 0, 1],
    emissiveIntensity: optional(m.emissive?.intensity, t, 0),
    opacity: optional(m.opacity, t, 1),
    maps,
  };
}

function shapeAt(o: SceneObject, t: number): FrameShape3D | null {
  switch (o.type) {
    case "text":
    case "vector": {
      const { front, side = front, bevel = side } = o.materials;
      const solid: FrameExtrude = {
        depth: numberAt(o.depth, t),
        ...(o.bevel && {
          bevel: {
            size: numberAt(o.bevel.size, t),
            profile: o.bevel.profile,
            segments: o.bevel.segments,
          },
        }),
        materials: { front, side, bevel },
      };
      if (o.type === "vector") {
        return { type: "vector", assetId: o.assetId, frontColor: o.frontColor, ...solid };
      }
      return {
        type: "text",
        text: o.text,
        font: o.font.token.slice("font.".length),
        weight: o.weight,
        italic: o.italic ?? false,
        size: numberAt(o.size, t),
        tracking: numberAt(o.tracking, t),
        leading: numberAt(o.leading, t),
        align: o.align,
        animators: (o.animators ?? []).flatMap((a) =>
          a.off
            ? []
            : [
                {
                  selector: selectorAt(a.selector, t),
                  position: a.position ? vec3At(a.position, t) : [0, 0, 0],
                  rotation: a.rotation ? vec3At(a.rotation, t) : [0, 0, 0],
                  scale: a.scale ? vec3At(a.scale, t) : [1, 1, 1],
                  opacity: optional(a.opacity, t, 1),
                } satisfies FrameSceneAnimator,
              ],
        ),
        ...solid,
      };
    }
    case "shape":
      return {
        type: "shape",
        shape: o.shape,
        size: vec3At(o.size, t),
        radius: optional(o.radius, t, 0),
        material: o.material,
      };
    case "plane":
      return {
        type: "plane",
        size: vecAt(o.size, t),
        material: o.material,
        bothSides: o.bothSides ?? false,
      };
    case "model":
      return { type: "model", assetId: o.assetId, fit: o.fit, parts: o.parts ?? {} };
    case "mesh":
      return {
        type: "mesh",
        assetId: o.assetId,
        materials: o.materials,
        edgeAngle: o.edgeAngle ?? 40,
      };
    default:
      return null;
  }
}

/** Bodies one object may need for its booleans, theirs included: a file could ask for billions. */
const MOST_BODIES = 64;

/**
 * The body with its modifiers. `inside` are the bodies already being worked out around it, `left`
 * how many more there may be.
 */
function bodyAt(
  scene: Scene,
  o: SceneObject,
  t: number,
  inside: readonly string[] = [],
  left = { bodies: MOST_BODIES },
): FrameShape3D | null {
  const base = shapeAt(o, t);
  const list = ("modifiers" in o ? (o.modifiers ?? []) : []).filter((m) => !m.off);
  if (!base || !list.length) return base;
  const step = (m: Modifier): FrameModifier => {
    switch (m.kind) {
      case "mirror":
        return { kind: m.kind, axis: m.axis, at: numberAt(m.at, t), cut: m.cut };
      case "array":
        return {
          kind: m.kind,
          count: m.count,
          offset: vec3At(m.offset, t),
          turn: vec3At(m.turn, t),
          join: m.join,
        };
      case "subdivide":
        return { kind: m.kind, levels: m.levels, smooth: m.smooth };
      case "bevel":
        return {
          kind: m.kind,
          width: numberAt(m.width, t),
          segments: m.segments,
          profile: m.profile,
          angle: m.angle,
        };
      case "boolean": {
        const other = m.objectId ? scene.objects[m.objectId] : undefined;
        const loops = !other || other.id === o.id || inside.includes(other.id);
        const shape =
          loops || --left.bodies < 0 ? null : bodyAt(scene, other, t, [...inside, o.id], left);
        const back = shape && invert4(objectMatrix(scene, o, t));
        return {
          kind: m.kind,
          how: m.how,
          other:
            shape && back && other
              ? { shape, matrix: multiply4(back, objectMatrix(scene, other, t)) }
              : null,
        };
      }
      case "thickness":
        return { kind: m.kind, amount: numberAt(m.amount, t), side: m.side };
      case "smooth":
        return { kind: m.kind, strength: m.strength, repeat: m.repeat };
      case "bend":
        return {
          kind: m.kind,
          axis: m.axis,
          angle: numberAt(m.angle, t),
          direction: numberAt(m.direction, t),
          from: numberAt(m.from, t),
          to: numberAt(m.to, t),
        };
      case "twist":
        return {
          kind: m.kind,
          axis: m.axis,
          angle: numberAt(m.angle, t),
          from: numberAt(m.from, t),
          to: numberAt(m.to, t),
        };
    }
  };
  return { type: "modified", base, steps: list.map(step) };
}

/** Materials a shape shows, those of bodies cut into it included. */
export function shapeMaterials(shape: FrameShape3D): string[] {
  if (shape.type === "modified") {
    return [
      ...shapeMaterials(shape.base),
      ...shape.steps.flatMap((s) =>
        s.kind === "boolean" && s.other ? shapeMaterials(s.other.shape) : [],
      ),
    ];
  }
  if ("materials" in shape) return Object.values(shape.materials);
  return "material" in shape ? [shape.material] : Object.values(shape.parts);
}

/** The scene at `t` seconds of its own time. */
export function sceneAt(
  doc: RuneDocument,
  scene: Scene,
  t: number,
  view: { width: number; height: number; cameraId?: string },
  depth = 0,
): SceneFrame {
  const solids: FrameSolid[] = [];
  const lights: FrameLight[] = [];
  const used = new Set<string>();
  for (const id of scene.objectOrder) {
    const o = scene.objects[id];
    if (!o || isHidden(scene, o)) continue;
    if (o.type === "light") {
      lights.push({
        id,
        light: o.light,
        matrix: objectMatrix(scene, o, t),
        color: colorAt(doc, o.color, t),
        intensity: numberAt(o.intensity, t),
        size: o.size ? vecAt(o.size, t) : [100, 100],
        angle: optional(o.angle, t, 45),
        softness: optional(o.softness, t, 0.3),
        castShadow: o.castShadow ?? false,
      });
      continue;
    }
    const shape = bodyAt(scene, o, t);
    if (!shape) continue;
    for (const m of shapeMaterials(shape)) used.add(m);
    solids.push({
      id,
      matrices: placesOf(scene, o, t, true),
      castShadow: "castShadow" in o ? (o.castShadow ?? true) : true,
      receiveShadow: "receiveShadow" in o ? (o.receiveShadow ?? true) : true,
      shape,
    });
  }
  const materials: SceneFrame["materials"] = {};
  for (const id of used) {
    const m = scene.materials[id];
    if (m) materials[id] = materialAt(doc, m, t, depth);
  }
  const { ground, environment, haze } = scene;
  return {
    sceneId: scene.id,
    width: view.width,
    height: view.height,
    background: scene.background === null ? null : resolveColor(doc, scene.background),
    camera: cameraAt(scene, t, view),
    environment: {
      source: environment.source,
      intensity: numberAt(environment.intensity, t),
      rotation: numberAt(environment.rotation, t),
    },
    ...(ground && {
      ground: {
        y: numberAt(ground.y, t),
        shadow: numberAt(ground.shadow, t),
        softness: numberAt(ground.softness, t),
        reflection: numberAt(ground.reflection, t),
      },
    }),
    ...(haze && {
      haze: {
        color: colorAt(doc, haze.color, t),
        density: numberAt(haze.density, t),
        beams: numberAt(haze.beams, t),
        forward: haze.forward ?? 0,
        ...(haze.layer && {
          layer: { y: numberAt(haze.layer.y, t), depth: numberAt(haze.layer.depth, t) },
        }),
      },
    }),
    materials,
    solids,
    lights,
  };
}

/** Where a scene point lands in the view: pixels from its top left corner, and its depth. */
export function projectPoint(
  view: Pick<SceneFrame, "camera" | "width" | "height">,
  point: Vec3,
): { x: number; y: number; depth: number } | null {
  const { matrix: m, lens } = view.camera;
  const eye = originOf(m);
  const d = point.map((v, i) => v - (eye[i] as number)) as Vec3;
  // The matrix has no scale, so its inverse turns by the transposed axes.
  const along = (c: number) => d.reduce((sum, v, i) => sum + v * (m[c * 4 + i] as number), 0);
  const depth = -along(2);
  if (depth <= 1e-6) return null;
  const k = (view.width * lens) / SENSOR_WIDTH / depth;
  return { x: view.width / 2 + along(0) * k, y: view.height / 2 - along(1) * k, depth };
}
