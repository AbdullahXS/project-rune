import { z } from "zod";
import { compositionIssues, sceneIssues } from "../integrity.ts";
import { objectMaterials } from "../scene.ts";
import {
  type Material,
  MaterialIdSchema,
  MaterialSchema,
  ObjectIdSchema,
  type Scene,
  SceneIdSchema,
  type SceneObject,
  SceneObjectSchema,
  SceneSchema,
  SceneSettingsShape,
} from "../schema/scene.ts";
import { asDoc, type DocDraft, defineOp, formatZodError, OpError, plainCopy } from "./core.ts";
import { PropertyPathSchema, setAtPath } from "./set-path.ts";

const ACTORS = ["user", "system"] as const;
/** As many as the schema of a scene allows. */
const MAX_OBJECTS = 5000;

function getScene(draft: DocDraft, id: string): Scene {
  const scene = draft.scenes && Object.hasOwn(draft.scenes, id) ? draft.scenes[id] : undefined;
  if (!scene) throw new OpError("NOT_FOUND", `Scene ${id} does not exist`);
  return scene as Scene;
}
function getObject(scene: Scene, id: string): SceneObject {
  const object = Object.hasOwn(scene.objects, id) ? scene.objects[id] : undefined;
  if (!object) throw new OpError("NOT_FOUND", `Object ${id} does not exist`);
  return object;
}
function getMaterial(scene: Scene, id: string): Material {
  const material = Object.hasOwn(scene.materials, id) ? scene.materials[id] : undefined;
  if (!material) throw new OpError("NOT_FOUND", `Material ${id} does not exist`);
  return material;
}

/** Compositions that show the scene are checked too: a camera may be gone, a loop may be new. */
function assertSound(draft: DocDraft, scene: Scene) {
  const doc = asDoc(draft);
  const shown = Object.values(doc.compositions ?? {}).filter((c) =>
    Object.values(c.layers).some((l) => l.type === "scene" && l.props.sceneId === scene.id),
  );
  const issue = [
    ...sceneIssues(doc, scene),
    ...shown.flatMap((comp) => compositionIssues(doc, comp)),
  ][0];
  if (issue) throw new OpError("INVALID_RESULT", issue.message, issue.path);
}

const inScene = { sceneId: SceneIdSchema };

export const sceneAdd = defineOp({
  type: "scene.add",
  summary: "Add a 3D scene. Compositions show it through a scene layer.",
  params: z.strictObject({ scene: SceneSchema }),
  actors: ACTORS,
  apply(draft, p) {
    draft.scenes ??= {};
    if (Object.hasOwn(draft.scenes, p.scene.id)) {
      throw new OpError("CONFLICT", `Scene ${p.scene.id} already exists`);
    }
    if (Object.keys(draft.scenes).length >= 500) throw new OpError("LIMIT", "At most 500 scenes");
    draft.scenes[p.scene.id] = structuredClone(p.scene);
    assertSound(draft, getScene(draft, p.scene.id));
  },
});

const sceneRoots = Object.keys(SceneSettingsShape);
export const sceneSet = defineOp({
  type: "scene.set",
  summary:
    'Set one property of a scene by path: "name", "environment.rotation", "background", "ground" or "haze". Without a value, an optional property is cleared.',
  params: z.strictObject({ ...inScene, path: PropertyPathSchema, value: z.json().optional() }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    if (!sceneRoots.includes(p.path.split(".")[0] as string)) {
      throw new OpError("INVALID_TARGET", `A scene has no property "${p.path}" that can be set`);
    }
    const { objects: _o, objectOrder: _n, materials: _m, ...own } = plainCopy(scene);
    setAtPath(own as Record<string, unknown>, p.path, p.value);
    const parsed = SceneSchema.omit({
      objects: true,
      objectOrder: true,
      materials: true,
    }).safeParse(own);
    if (!parsed.success) throw new OpError("INVALID_RESULT", formatZodError(parsed.error));
    if (!parsed.data.ground) delete scene.ground;
    if (!parsed.data.haze) delete scene.haze;
    Object.assign(scene, parsed.data);
    assertSound(draft, scene);
  },
});

export const sceneRemove = defineOp({
  type: "scene.remove",
  summary: "Delete a 3D scene that no composition shows.",
  params: z.strictObject(inScene),
  actors: ACTORS,
  apply(draft, p) {
    getScene(draft, p.sceneId);
    for (const comp of Object.values(draft.compositions ?? {})) {
      for (const l of Object.values(comp.layers)) {
        if (l.type === "scene" && l.props.sceneId === p.sceneId) {
          throw new OpError("IN_USE", `It is used in "${comp.name}"`);
        }
      }
    }
    const all = draft.scenes as Record<string, Scene>;
    delete all[p.sceneId];
    if (Object.keys(all).length === 0) delete draft.scenes;
  },
});

export const objectAdd = defineOp({
  type: "object.add",
  summary: "Add objects to a 3D scene, with new materials they need.",
  params: z.strictObject({
    ...inScene,
    objects: z.array(SceneObjectSchema).min(1).max(1000),
    materials: z.array(MaterialSchema).max(1000).optional(),
    index: z.number().int().min(0).optional(),
  }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    if (scene.objectOrder.length + p.objects.length > MAX_OBJECTS) {
      throw new OpError("LIMIT", `A scene can have ${MAX_OBJECTS} objects`);
    }
    for (const m of p.materials ?? []) {
      if (Object.hasOwn(scene.materials, m.id)) {
        throw new OpError("CONFLICT", `Material ${m.id} already exists`);
      }
      scene.materials[m.id] = structuredClone(m);
    }
    let at = Math.min(p.index ?? scene.objectOrder.length, scene.objectOrder.length);
    for (const o of p.objects) {
      if (Object.hasOwn(scene.objects, o.id)) {
        throw new OpError("CONFLICT", `Object ${o.id} already exists`);
      }
      scene.objects[o.id] = structuredClone(o);
      scene.objectOrder.splice(at++, 0, o.id);
    }
    assertSound(draft, scene);
  },
});

export const objectRemove = defineOp({
  type: "object.remove",
  summary:
    "Delete objects and everything inside them. Cameras that looked at them look straight ahead; layers that used a deleted camera use the standard view.",
  params: z.strictObject({ ...inScene, objectIds: z.array(ObjectIdSchema).min(1).max(5000) }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    for (const id of p.objectIds) getObject(scene, id);
    const gone = new Set(p.objectIds);
    for (let grew = true; grew; ) {
      grew = false;
      for (const o of Object.values(scene.objects)) {
        if (o.parentId && gone.has(o.parentId) && !gone.has(o.id)) {
          gone.add(o.id);
          grew = true;
        }
      }
    }
    for (const id of gone) delete scene.objects[id];
    scene.objectOrder = scene.objectOrder.filter((id) => !gone.has(id));
    for (const o of Object.values(scene.objects)) {
      for (const m of ("modifiers" in o && o.modifiers) || []) {
        if (m.kind === "boolean" && gone.has(m.objectId ?? "")) delete m.objectId;
      }
      if (o.type !== "camera") continue;
      if (o.targetId && gone.has(o.targetId)) delete o.targetId;
      if (o.blur?.focus.kind === "object" && gone.has(o.blur.focus.objectId)) delete o.blur;
    }
    for (const comp of Object.values(draft.compositions ?? {})) {
      for (const l of Object.values(comp.layers)) {
        if (
          l.type === "scene" &&
          l.props.sceneId === scene.id &&
          gone.has(l.props.cameraId ?? "")
        ) {
          delete l.props.cameraId;
        }
      }
    }
  },
});

export const objectMove = defineOp({
  type: "object.move",
  summary: "Move objects in the list of a scene. The index counts without the moved objects.",
  params: z.strictObject({
    ...inScene,
    objectIds: z.array(ObjectIdSchema).min(1).max(5000),
    index: z.number().int().min(0),
  }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    const moving = new Set(p.objectIds);
    for (const id of moving) getObject(scene, id);
    const rest = scene.objectOrder.filter((id) => !moving.has(id));
    const block = scene.objectOrder.filter((id) => moving.has(id));
    rest.splice(Math.min(p.index, rest.length), 0, ...block);
    if (rest.some((id, i) => id !== scene.objectOrder[i])) scene.objectOrder = rest;
  },
});

const setParams = { ...inScene, path: PropertyPathSchema, value: z.json().optional() };
const notId = (path: string) => {
  if (["id", "type"].includes(path.split(".")[0] as string)) {
    throw new OpError("INVALID_TARGET", `"${path}" cannot be changed`);
  }
};

export const objectSet = defineOp({
  type: "object.set",
  summary:
    'Set one property of a 3D object by path, such as "position" or "bevel.size". Without a value, an optional property is cleared.',
  params: z.strictObject({ ...setParams, objectId: ObjectIdSchema }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    notId(p.path);
    const next = plainCopy(getObject(scene, p.objectId)) as unknown as Record<string, unknown>;
    setAtPath(next, p.path, p.value);
    const parsed = SceneObjectSchema.safeParse(next);
    if (!parsed.success) throw new OpError("INVALID_RESULT", formatZodError(parsed.error));
    scene.objects[p.objectId] = parsed.data;
    assertSound(draft, scene);
  },
});

export const objectReplace = defineOp({
  type: "object.replace",
  summary:
    "Put another object in the place of one, under the same id: a shape that becomes an editable mesh. What points to it still does.",
  params: z.strictObject({
    ...inScene,
    object: SceneObjectSchema,
    materials: z.array(MaterialSchema).max(1000).optional(),
  }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    getObject(scene, p.object.id);
    for (const m of p.materials ?? []) {
      if (Object.hasOwn(scene.materials, m.id)) {
        throw new OpError("CONFLICT", `Material ${m.id} already exists`);
      }
      scene.materials[m.id] = structuredClone(m);
    }
    scene.objects[p.object.id] = structuredClone(p.object);
    assertSound(draft, scene);
  },
});

export const materialAdd = defineOp({
  type: "material.add",
  summary: "Add a material to a 3D scene.",
  params: z.strictObject({ ...inScene, material: MaterialSchema }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    if (Object.hasOwn(scene.materials, p.material.id)) {
      throw new OpError("CONFLICT", `Material ${p.material.id} already exists`);
    }
    if (Object.keys(scene.materials).length >= 1000) {
      throw new OpError("LIMIT", "At most 1000 materials");
    }
    scene.materials[p.material.id] = structuredClone(p.material);
    assertSound(draft, scene);
  },
});

export const materialSet = defineOp({
  type: "material.set",
  summary:
    'Set one property of a material by path, such as "roughness" or "maps.color". Without a value, an optional property is cleared.',
  params: z.strictObject({ ...setParams, materialId: MaterialIdSchema }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    notId(p.path);
    const next = plainCopy(getMaterial(scene, p.materialId)) as unknown as Record<string, unknown>;
    // The first map or the light of a material that has none yet.
    if (p.path.startsWith("maps.") && !next.maps) next.maps = {};
    setAtPath(next, p.path, p.value);
    const parsed = MaterialSchema.safeParse(next);
    if (!parsed.success) throw new OpError("INVALID_RESULT", formatZodError(parsed.error));
    scene.materials[p.materialId] = parsed.data;
    assertSound(draft, scene);
  },
});

export const materialRemove = defineOp({
  type: "material.remove",
  summary: "Delete a material that no object uses.",
  params: z.strictObject({ ...inScene, materialId: MaterialIdSchema }),
  actors: ACTORS,
  apply(draft, p) {
    const scene = getScene(draft, p.sceneId);
    getMaterial(scene, p.materialId);
    const user = Object.values(scene.objects).find((o) =>
      objectMaterials(o).includes(p.materialId),
    );
    if (user) throw new OpError("IN_USE", `It is used by "${user.name}"`);
    delete scene.materials[p.materialId];
  },
});

export const SCENE_OPS = [
  sceneAdd,
  sceneSet,
  sceneRemove,
  objectAdd,
  objectRemove,
  objectMove,
  objectSet,
  objectReplace,
  materialAdd,
  materialSet,
  materialRemove,
] as const;
