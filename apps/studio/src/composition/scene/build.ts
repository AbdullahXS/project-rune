import {
  type Asset,
  type Composition,
  createComposition,
  createId,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  type IdFactory,
  type Layer,
  type LayerOf,
  MATERIAL_LOOKS,
  type Material,
  type MaterialLook,
  type MeshAsset,
  type ModelAsset,
  type Operation,
  objectMaterials,
  type RuneDocument,
  type Scene,
  type SceneObject,
  type SceneObjectOf,
  type Vec3,
  type VectorAsset,
  type VideoAsset,
} from "@rune/document";
import { naturalDistance } from "@rune/motion";
import { carry, sharedGroup } from "./carry.ts";

/** What buttons and menus of a 3D scene do, as lists of operations. Nothing here changes anything. */

export type ShapeKind = SceneObjectOf<"shape">["shape"];
export type LightKind = SceneObjectOf<"light">["light"];
export type CopiesKind = NonNullable<SceneObjectOf<"group">["copies"]>["kind"];
export type FaceSlot = "front" | "side" | "bevel";
type SceneLayer = LayerOf<"scene">;

/** What can be put into a scene. Assets may be new: they are added in the same step. */
export type Content =
  | { type: "text" }
  | { type: "shape"; shape: ShapeKind }
  | { type: "plane" }
  | { type: "logo"; asset: VectorAsset }
  | { type: "model"; asset: ModelAsset }
  | {
      type: "mesh";
      asset: MeshAsset;
      materials: readonly string[];
      size: readonly [number, number, number];
    }
  | { type: "light"; light: LightKind }
  | { type: "camera" }
  | { type: "group" };

export const SHAPE_NAMES: Record<ShapeKind, string> = {
  box: "Box",
  sphere: "Sphere",
  cylinder: "Cylinder",
  cone: "Cone",
  torus: "Torus",
  capsule: "Capsule",
};
export const LIGHT_NAMES: Record<LightKind, string> = {
  area: "Area light",
  spot: "Spot light",
  point: "Point light",
  sun: "Sun",
};
export const SHAPES = Object.keys(SHAPE_NAMES) as ShapeKind[];
export const LIGHTS = Object.keys(LIGHT_NAMES) as LightKind[];

type View = Pick<Composition, "width" | "height">;

/** The width content is sized by: a tall frame counts as narrow. */
const measure = (view: View) => Math.min(view.width, (view.height * 16) / 9);

// Without a sign on zero.
const round = (n: number) => Math.round(n * 1000) / 1000 || 0;
const vec = (x: number, y: number, z: number): Vec3 => [round(x), round(y), round(z)];

/** "Box" → "Box 2", skipping names in use. */
export function freeName(taken: Iterable<string>, name: string): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  const base = name.replace(/ \d+$/, "");
  let n = 2;
  while (used.has(`${base} ${n}`)) n++;
  return `${base} ${n}`.slice(0, 120);
}

/** Rotation that makes something that looks along its own -z, standing at `from`, face `to`. */
export function aimRotation(from: Vec3, to: Vec3 = [0, 0, 0]): Vec3 {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const size = Math.hypot(...d);
  if (size < 1e-6) return [0, 0, 0];
  const [x, y, z] = d.map((v) => v / size) as Vec3;
  const deg = 180 / Math.PI;
  return vec(Math.asin(y) * deg, Math.hypot(x, z) < 1e-9 ? 0 : Math.atan2(-x, -z) * deg, 0);
}

export function newLight(light: LightKind, view: View, ids: IdFactory = createId) {
  const w = measure(view);
  const at = vec(-w * 0.4, w * 0.45, w * 0.55);
  const made = createSceneObject(
    "light",
    {
      name: LIGHT_NAMES[light],
      light,
      position: { v: at },
      rotation: { v: aimRotation(at) },
      intensity: { v: light === "sun" ? 2 : 5 },
      castShadow: true,
    },
    ids,
  );
  delete made.size;
  if (light === "area") made.size = { v: [round(w * 0.35), round(w * 0.35)] };
  if (light === "spot") {
    made.angle = { v: 45 };
    made.softness = { v: 0.5 };
  }
  return made;
}

/** A camera that shows the plane z = 0 at composition size, a little from above. */
export function newCamera(view: View, elevation = 0, ids: IdFactory = createId) {
  const distance = naturalDistance(view.width);
  const a = (elevation * Math.PI) / 180;
  return createSceneObject(
    "camera",
    {
      position: { v: vec(0, Math.sin(a) * distance, Math.cos(a) * distance) },
      rotation: { v: vec(-elevation, 0, 0) },
    },
    ids,
  );
}

export interface Made {
  object: SceneObject;
  materials: Material[];
  asset?: VectorAsset | ModelAsset | MeshAsset;
  /** How far below the middle of the object the floor is. */
  foot: number;
}

/** An object with the materials it needs, sized for the view. `scene` keeps names apart. */
export function makeObject(
  scene: Scene | null,
  content: Content,
  view: View,
  ids: IdFactory = createId,
): Made {
  const w = measure(view);
  const materials: Material[] = [];
  const names = new Set(Object.values(scene?.materials ?? {}).map((m) => m.name));
  const material = (look: MaterialLook, name: string = MATERIAL_LOOKS[look].label) => {
    const made = createMaterial(look, { name: freeName(names, name) }, ids);
    names.add(made.name);
    materials.push(made);
    return made.id;
  };
  const named = (object: SceneObject, name = object.name): SceneObject => ({
    ...object,
    name: freeName(
      Object.values(scene?.objects ?? {}).map((o) => o.name),
      name.slice(0, 120),
    ),
  });
  const done = (object: SceneObject, foot: number, more: Partial<Made> = {}): Made => ({
    object,
    materials,
    foot: round(foot),
    ...more,
  });

  switch (content.type) {
    case "text": {
      const size = Math.max(1, Math.round(w * 0.16));
      const faces = {
        front: material("plastic", "Front"),
        side: material("steel", "Side"),
        bevel: material("chrome", "Bevel"),
      };
      const object = createSceneObject(
        "text",
        {
          size: { v: size },
          depth: { v: round(size * 0.2) },
          bevel: { size: { v: round(size * 0.015) }, profile: "round", segments: 6 },
          materials: faces,
        },
        ids,
      );
      return done(named(object), size * 0.38);
    }
    case "logo": {
      const { asset } = content;
      const [, , vw, vh] = asset.viewBox;
      const unit = Math.max(vw, vh, 1e-3);
      // Depth and bevel are measured in the drawing, and grow with it.
      const fit = Math.min((view.width * 0.5) / unit, (view.height * 0.55) / unit);
      const object = createSceneObject(
        "vector",
        {
          assetId: asset.id,
          depth: { v: round(unit * 0.12) },
          bevel: { size: { v: round(unit * 0.008) }, profile: "round", segments: 4 },
          scale: { v: vec(fit, fit, fit) },
          materials: { front: material("plastic", "Front"), side: material("steel", "Side") },
        },
        ids,
      );
      return done(named(object, asset.name), (vh * fit) / 2, { asset });
    }
    case "shape": {
      const s = Math.round(w * 0.2);
      const size: Record<ShapeKind, Vec3> = {
        box: [s, s, s],
        sphere: [s, s, s],
        cylinder: [s, s, s],
        cone: [s, s, s],
        torus: [round(s * 1.3), round(s * 1.3), round(s * 0.35)],
        capsule: [round(s * 0.55), round(s * 1.2), round(s * 0.55)],
      };
      const object = createSceneObject(
        "shape",
        {
          name: SHAPE_NAMES[content.shape],
          shape: content.shape,
          size: { v: size[content.shape] },
          radius: { v: round(s * 0.04) },
          // Turned a little, so that a box shows that it is one.
          ...(content.shape === "box" && { rotation: { v: [0, 30, 0] as Vec3 } }),
          material: material("paint"),
        },
        ids,
      );
      return done(named(object), size[content.shape][1] / 2);
    }
    case "plane": {
      const width = Math.round(w * 0.42);
      const height = Math.round((width * 9) / 16);
      const object = createSceneObject(
        "plane",
        { size: { v: [width, height] }, material: material("matte"), bothSides: true },
        ids,
      );
      return done(named(object), height / 2);
    }
    case "model": {
      const { asset } = content;
      const fit = Math.round(w * 0.32);
      const [, y] = asset.stats.size;
      const longest = Math.max(...asset.stats.size) || 1;
      const object = createSceneObject("model", { assetId: asset.id, fit }, ids);
      return done(named(object, asset.name), ((y / longest) * fit) / 2, { asset });
    }
    case "mesh": {
      const { asset, size } = content;
      // The file's own units stay; the object is scaled to be seen.
      const longest = Math.max(...size) || 1;
      const fit = Number(((w * 0.32) / longest).toPrecision(3));
      const object = createSceneObject(
        "mesh",
        {
          assetId: asset.id,
          scale: { v: [fit, fit, fit] },
          materials: content.materials.slice(0, 64).map((name) => material("plastic", name)),
        },
        ids,
      );
      return done(named(object, asset.name), (size[1] * fit) / 2, { asset });
    }
    case "light":
      return done(named(newLight(content.light, view, ids)), 0);
    case "camera":
      return done(named(newCamera(view, 0, ids)), 0);
    case "group":
      return done(named(createSceneObject("group", {}, ids)), 0);
  }
}

/** Nothing to add when the project already has it. */
export const assetOps = (doc: RuneDocument, asset: Asset | undefined): Operation[] =>
  asset && !doc.assets[asset.id] ? [{ type: "asset.add", params: { asset } }] : [];

const ELEVATION: Partial<Record<Content["type"], number>> = {
  text: 6,
  shape: 12,
  model: 12,
  mesh: 12,
};

/** A new scene layer with camera, studio light, key light, floor and the content: one step. */
export function newSceneLayer(
  doc: RuneDocument,
  comp: Composition,
  content: Content,
  options: { ids?: IdFactory; index?: number } = {},
): { ops: Operation[]; layerId: string; sceneId: string; objectId: string } {
  const { ids = createId, index } = options;
  const made = makeObject(null, content, comp, ids);
  const camera = newCamera(comp, ELEVATION[content.type] ?? 4, ids);
  const key = { ...newLight("area", comp, ids), name: "Key light" };
  const floor = !["light", "camera", "group"].includes(content.type);
  const scene: Scene = {
    ...createScene(
      {
        name: made.object.name,
        ...(floor && {
          ground: {
            y: { v: round(-made.foot) },
            shadow: { v: 0.5 },
            softness: { v: 0.6 },
            reflection: { v: 0.1 },
          },
        }),
      },
      ids,
    ),
    objects: { [made.object.id]: made.object, [camera.id]: camera, [key.id]: key },
    objectOrder: [made.object.id, camera.id, key.id],
    materials: Object.fromEntries(made.materials.map((m) => [m.id, m])),
  };
  const side = (n: number) => Math.min(16384, Math.max(16, Math.round(n)));
  const layer = createLayer(comp, "scene", {
    ids,
    name: freeName(
      Object.values(comp.layers).map((l) => l.name),
      made.object.name,
    ),
    props: {
      sceneId: scene.id,
      cameraId: camera.id,
      width: side(comp.width),
      height: side(comp.height),
      offset: 0,
      speed: 1,
    },
  });
  return {
    ops: [
      ...assetOps(doc, made.asset),
      { type: "scene.add", params: { scene } },
      {
        type: "layer.add",
        params: {
          compositionId: comp.id,
          layers: [layer as Layer],
          ...(index !== undefined && { index }),
        },
      },
    ],
    layerId: layer.id,
    sceneId: scene.id,
    objectId: made.object.id,
  };
}

// ── objects ─────────────────────────────────────────────────────────────────

/** Ids that are still in the scene. */
const present = (scene: Scene, ids: readonly string[]) =>
  [...new Set(ids)].filter((id) => Object.hasOwn(scene.objects, id));

/** `id` itself or one of the groups around it is in `set`. */
function within(scene: Scene, id: string, set: ReadonlySet<string>): boolean {
  const seen = new Set<string>();
  for (let at: string | undefined = id; at && !seen.has(at); at = scene.objects[at]?.parentId) {
    if (set.has(at)) return true;
    seen.add(at);
  }
  return false;
}

/** The chosen objects that are not inside another chosen one, in the order of the list. */
export function selectionRoots(scene: Scene, ids: readonly string[]): SceneObject[] {
  const chosen = new Set(present(scene, ids));
  return scene.objectOrder.flatMap((id) => {
    const o = scene.objects[id];
    if (!o || !chosen.has(id)) return [];
    return o.parentId && within(scene, o.parentId, chosen) ? [] : [o];
  });
}

const objectSet = (
  layer: SceneLayer,
  objectId: string,
  path: string,
  value: unknown,
): Operation => ({
  type: "object.set",
  params: {
    sceneId: layer.props.sceneId,
    objectId,
    path,
    ...(value !== undefined && { value }),
  },
});

export function addObject(
  layer: SceneLayer,
  _scene: Scene,
  object: SceneObject,
  materials: Material[] = [],
): Operation[] {
  if (layer.locked) return [];
  return [
    {
      type: "object.add",
      params: {
        sceneId: layer.props.sceneId,
        objects: [object],
        ...(materials.length && { materials }),
      },
    },
  ];
}

/** Copies with everything inside them. Materials stay shared. */
export function duplicateObjects(
  layer: SceneLayer,
  scene: Scene,
  objectIds: readonly string[],
  ids: IdFactory = createId,
): { ops: Operation[]; ids: string[] } {
  const roots = selectionRoots(scene, objectIds);
  if (layer.locked || !roots.length) return { ops: [], ids: [] };
  const rootIds = new Set(roots.map((o) => o.id));
  const sources = scene.objectOrder.filter((id) => within(scene, id, rootIds));
  const fresh = new Map(sources.map((id) => [id, ids("o")]));
  const names = Object.values(scene.objects).map((o) => o.name);
  const copies = sources.map((id) => {
    const copy = structuredClone(scene.objects[id] as SceneObject);
    copy.id = fresh.get(id) as string;
    if (copy.parentId) copy.parentId = fresh.get(copy.parentId) ?? copy.parentId;
    if (rootIds.has(id)) {
      copy.name = freeName(names, copy.name);
      names.push(copy.name);
    }
    if (copy.type === "text") for (const a of copy.animators ?? []) a.id = ids("x");
    if ("modifiers" in copy) {
      for (const m of copy.modifiers ?? []) {
        m.id = ids("m");
        // What is copied along is used; a cutter that stays behind goes on cutting both.
        if (m.kind === "boolean" && m.objectId) m.objectId = fresh.get(m.objectId) ?? m.objectId;
      }
    }
    if (copy.type === "camera") {
      if (copy.targetId) copy.targetId = fresh.get(copy.targetId) ?? copy.targetId;
      const focus = copy.blur?.focus;
      if (focus?.kind === "object") focus.objectId = fresh.get(focus.objectId) ?? focus.objectId;
    }
    return copy;
  });
  const index = Math.max(...sources.map((id) => scene.objectOrder.indexOf(id))) + 1;
  return {
    ops: [{ type: "object.add", params: { sceneId: layer.props.sceneId, objects: copies, index } }],
    ids: roots.map((o) => fresh.get(o.id) as string),
  };
}

/** A group takes what is inside it along. Locked objects stay, and so do groups around them. */
export function removeObjects(
  layer: SceneLayer,
  scene: Scene,
  objectIds: readonly string[],
): Operation[] {
  if (layer.locked) return [];
  const locked = Object.values(scene.objects).filter((o) => o.locked);
  const gone = selectionRoots(scene, objectIds).filter(
    (o) => !o.locked && !locked.some((l) => within(scene, l.id, new Set([o.id]))),
  );
  if (!gone.length) return [];
  return [
    {
      type: "object.remove",
      params: { sceneId: layer.props.sceneId, objectIds: gone.map((o) => o.id) },
    },
  ];
}

/** A new group around objects, none of which moves, whatever groups they came from. */
export function groupObjects(
  layer: SceneLayer,
  scene: Scene,
  objectIds: readonly string[],
  ids: IdFactory = createId,
): { ops: Operation[]; id: string | null; problem?: string } {
  const roots = selectionRoots(scene, objectIds);
  if (layer.locked || !roots.length || roots.some((o) => o.locked)) return { ops: [], id: null };
  const parentId = sharedGroup(scene, roots);
  const carried: Operation[] = [];
  for (const o of roots) {
    const moved = carry(scene, o, parentId);
    if ("problem" in moved) return { ops: [], id: null, problem: moved.problem };
    for (const [path, value] of Object.entries(moved)) {
      carried.push(objectSet(layer, o.id, path, value));
    }
  }
  const group = createSceneObject(
    "group",
    {
      name: freeName(
        Object.values(scene.objects).map((o) => o.name),
        "Group",
      ),
      ...(parentId && { parentId }),
    },
    ids,
  );
  const { sceneId } = layer.props;
  return {
    ops: [
      {
        type: "object.add",
        params: {
          sceneId,
          objects: [group],
          index: scene.objectOrder.indexOf((roots[0] as SceneObject).id),
        },
      },
      ...roots.map((o) => objectSet(layer, o.id, "parentId", group.id)),
      ...carried,
    ],
    id: group.id,
  };
}

export type Drop = "before" | "after" | "inside";

/** Drag in the list: next to another object, or into a group. `target` null is the end of the top. */
export function placeObjects(
  layer: SceneLayer,
  scene: Scene,
  objectIds: readonly string[],
  target: string | null,
  where: Drop,
): Operation[] {
  if (layer.locked) return [];
  const moving = selectionRoots(scene, objectIds).filter((o) => !o.locked);
  const set = new Set(moving.map((o) => o.id));
  const to = target ? scene.objects[target] : undefined;
  if (!moving.length || (target && !to) || (to && within(scene, to.id, set))) return [];
  // Only groups hold other objects.
  if (where === "inside" && to && to.type !== "group") return [];
  const parentId = where === "inside" ? to?.id : to?.parentId;
  const rest = scene.objectOrder.filter((id) => !set.has(id));
  const index =
    !to || where === "inside" ? rest.length : rest.indexOf(to.id) + (where === "after" ? 1 : 0);
  const ops = moving
    .filter((o) => o.parentId !== parentId)
    .map((o) => objectSet(layer, o.id, "parentId", parentId));
  const next = [...rest.slice(0, index), ...set, ...rest.slice(index)];
  if (next.some((id, i) => id !== scene.objectOrder[i])) {
    ops.push({
      type: "object.move",
      params: { sceneId: layer.props.sceneId, objectIds: [...set], index },
    });
  }
  return ops;
}

// ── materials ───────────────────────────────────────────────────────────────

const LOOK_KEYS = [
  "color",
  "metalness",
  "roughness",
  "clearcoat",
  "clearcoatRoughness",
  "transmission",
  "ior",
  "thickness",
  "emissive",
  "opacity",
] as const;

const materialSet = (
  layer: SceneLayer,
  materialId: string,
  path: string,
  value: unknown,
): Operation => ({
  type: "material.set",
  params: {
    sceneId: layer.props.sceneId,
    materialId,
    path,
    ...(value !== undefined && { value }),
  },
});

/** Every value of the look; what the look does not have goes. Maps stay. */
export function applyLook(layer: SceneLayer, material: Material, look: MaterialLook): Operation[] {
  if (layer.locked) return [];
  const { label, look: values } = MATERIAL_LOOKS[look];
  const next = structuredClone(values) as Partial<Material>;
  const ops = LOOK_KEYS.flatMap((key) =>
    next[key] === undefined && material[key] === undefined
      ? []
      : [materialSet(layer, material.id, key, next[key])],
  );
  // A name that only said the old look follows the new one. "Porcelain" on something that has
  // nothing of it was typed by somebody, and stays.
  const said = material.name.replace(/ \d+$/, "");
  const old = Object.values(MATERIAL_LOOKS).find((l) => l.label === said)?.look;
  const same = (key: "color" | "roughness") =>
    JSON.stringify(old?.[key]) === JSON.stringify(material[key]);
  if (old && (same("color") || same("roughness"))) {
    ops.push(materialSet(layer, material.id, "name", label));
  }
  return ops;
}

export function newMaterial(
  layer: SceneLayer,
  scene: Scene,
  look: MaterialLook = "plastic",
  ids: IdFactory = createId,
): { ops: Operation[]; id: string } {
  const material = createMaterial(
    look,
    {
      name: freeName(
        Object.values(scene.materials).map((m) => m.name),
        MATERIAL_LOOKS[look].label,
      ),
    },
    ids,
  );
  return {
    ops: layer.locked
      ? []
      : [{ type: "material.add", params: { sceneId: layer.props.sceneId, material } }],
    id: material.id,
  };
}

export function duplicateMaterial(
  layer: SceneLayer,
  scene: Scene,
  materialId: string,
  ids: IdFactory = createId,
): { ops: Operation[]; id: string | null } {
  const source = scene.materials[materialId];
  if (!source || layer.locked) return { ops: [], id: null };
  const material = {
    ...structuredClone(source),
    id: ids("r"),
    name: freeName(
      Object.values(scene.materials).map((m) => m.name),
      source.name,
    ),
  };
  return {
    ops: [{ type: "material.add", params: { sceneId: layer.props.sceneId, material } }],
    id: material.id,
  };
}

export const materialUsers = (scene: Scene, materialId: string) =>
  Object.values(scene.objects).filter((o) => objectMaterials(o).includes(materialId));

export function removeMaterial(layer: SceneLayer, scene: Scene, materialId: string): Operation[] {
  if (layer.locked || !scene.materials[materialId] || materialUsers(scene, materialId).length) {
    return [];
  }
  return [{ type: "material.remove", params: { sceneId: layer.props.sceneId, materialId } }];
}

/**
 * Puts a material on a face (`front`, `side`, `bevel`), a shape or plane (`front`), or a part of a
 * model. Without one, the face falls back to the front and the part to the file's own.
 */
export function assignMaterial(
  layer: SceneLayer,
  object: SceneObject,
  slot: FaceSlot | { part: string },
  materialId: string | undefined,
): Operation[] {
  if (layer.locked || object.locked) return [];
  if (typeof slot === "object") {
    if (object.type !== "model") return [];
    const parts = { ...object.parts };
    if (materialId) parts[slot.part] = materialId;
    else delete parts[slot.part];
    return [objectSet(layer, object.id, "parts", parts)];
  }
  if (object.type === "mesh") {
    return materialId ? [objectSet(layer, object.id, "materials", [materialId])] : [];
  }
  if (object.type === "shape" || object.type === "plane") {
    return materialId ? [objectSet(layer, object.id, "material", materialId)] : [];
  }
  if (object.type !== "text" && object.type !== "vector") return [];
  if (slot === "front" && !materialId) return [];
  return [objectSet(layer, object.id, `materials.${slot}`, materialId)];
}

/** A footage file as the picture of a surface: a composition that plays it, to be shown. */
export function footageComposition(
  asset: VideoAsset,
  taken: Iterable<string>,
  ids: IdFactory = createId,
): { ops: Operation[]; compId: string } {
  const { width, height, fps, duration } = asset.storage;
  const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
  const comp = createComposition({
    ids,
    name: freeName(taken, asset.name),
    width: clamp(width, 16, 16384),
    height: clamp(height, 16, 16384),
    fps: clamp(fps, 1, 240),
    duration: clamp(duration, 0.01, 36000),
  });
  const layer = createLayer(comp, "video", { ids, name: asset.name, props: { assetId: asset.id } });
  return {
    ops: [
      { type: "composition.add", params: { composition: comp } },
      { type: "layer.add", params: { compositionId: comp.id, layers: [layer as Layer] } },
    ],
    compId: comp.id,
  };
}
