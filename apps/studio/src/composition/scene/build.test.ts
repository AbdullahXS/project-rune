import {
  commit,
  type LayerOf,
  MATERIAL_LOOKS,
  type ModelAsset,
  type Operation,
  type RuneDocument,
  type SceneObject,
  sequentialIds,
} from "@rune/document";
import { naturalDistance, sceneAt } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { sample } from "../testing.ts";
import {
  addObject,
  aimRotation,
  applyLook,
  assignMaterial,
  type Content,
  duplicateMaterial,
  duplicateObjects,
  footageComposition,
  groupObjects,
  makeObject,
  newMaterial,
  newSceneLayer,
  placeObjects,
  removeMaterial,
  removeObjects,
  SHAPES,
} from "./build.ts";

function setup(content: Content = { type: "text" }) {
  const made = sample(["Card"]);
  const ids = sequentialIds("b");
  let doc: RuneDocument = made.doc;
  let steps = 0;
  const comp = () =>
    doc.compositions?.[made.compId] as NonNullable<RuneDocument["compositions"]>[string];
  const run = (ops: Operation[]) => {
    const result = commit(doc, ops, { actor: "user" });
    if (!result.ok) throw new Error(result.error.message);
    doc = result.doc;
    steps++;
  };
  const built = newSceneLayer(doc, comp(), content, { ids });
  run(built.ops);
  const layer = () => comp().layers[built.layerId] as LayerOf<"scene">;
  const scene = () => {
    const s = doc.scenes?.[built.sceneId];
    if (!s) throw new Error("no scene");
    return s;
  };
  const add = (content: Content) => {
    const next = makeObject(scene(), content, comp(), ids);
    run(addObject(layer(), scene(), next.object, next.materials));
    return next.object.id;
  };
  const object = (id: string) => scene().objects[id] as SceneObject;
  return {
    ...built,
    ids,
    doc: () => doc,
    comp,
    layer,
    scene,
    run,
    add,
    object,
    steps: () => steps,
  };
}

const model: ModelAsset = {
  id: "a_model000001",
  name: "Chair",
  kind: "model",
  origin: "upload",
  storage: { key: "local/x", sha256: "a".repeat(64), bytes: 10, mime: "model/gltf-binary" },
  stats: { triangles: 12, parts: ["Seat.wood", "Legs"], size: [1, 2, 1] },
};

describe("a new 3D layer", () => {
  it("has a camera, studio light, a shadow-casting key light, a floor and the content", () => {
    const s = setup();
    const kinds = s.scene().objectOrder.map((id) => s.object(id).type);
    expect(kinds).toEqual(["text", "camera", "light"]);
    expect(s.layer().props.cameraId).toBe(s.scene().objectOrder[1]);
    expect(s.layer().props.width).toBe(s.comp().width);
    expect(s.scene().environment.source).toEqual({ kind: "studio", preset: "soft" });
    expect(s.scene().ground?.y.v).toBeLessThan(0);
    expect(s.object(s.scene().objectOrder[2] as string)).toMatchObject({ castShadow: true });
    expect(Object.values(s.scene().materials)).toHaveLength(3);
    const frame = sceneAt(s.doc(), s.scene(), 0, s.layer().props);
    expect(frame.solids).toHaveLength(1);
    expect(frame.lights).toHaveLength(1);
  });

  it("builds every shape and a model with its file, as one list", () => {
    for (const shape of SHAPES) expect(setup({ type: "shape", shape }).scene()).toBeTruthy();
    const s = setup({ type: "model", asset: model });
    expect(s.ops.map((o) => o.type)).toEqual(["asset.add", "scene.add", "layer.add"]);
    expect(s.doc().assets[model.id]).toBeDefined();
    expect(s.object(s.objectId)).toMatchObject({ type: "model", name: "Chair" });
    expect(s.steps()).toBe(1);
  });

  it("stands the camera where the middle keeps composition size", () => {
    const s = setup({ type: "plane" });
    const camera = s.object(s.layer().props.cameraId as string);
    expect(Math.hypot(...camera.position.v)).toBeCloseTo(naturalDistance(s.comp().width), 0);
  });

  it("aims lights at the middle", () => {
    expect(aimRotation([0, 0, 100])).toEqual([0, 0, 0]);
    expect(aimRotation([0, 100, 0])).toEqual([-90, 0, 0]);
    expect(aimRotation([100, 0, 0])).toEqual([0, 90, 0]);
    expect(aimRotation([0, 0, 0])).toEqual([0, 0, 0]);
  });
});

describe("objects", () => {
  it("adds with materials and names that do not collide", () => {
    const s = setup();
    const a = s.add({ type: "shape", shape: "box" });
    const b = s.add({ type: "shape", shape: "box" });
    expect([s.object(a).name, s.object(b).name]).toEqual(["Box", "Box 2"]);
    const names = Object.values(s.scene().materials).map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("groups, nests by dragging, duplicates with what is inside and removes it", () => {
    const s = setup();
    const a = s.add({ type: "shape", shape: "box" });
    const b = s.add({ type: "shape", shape: "cone" });
    const grouped = groupObjects(s.layer(), s.scene(), [a], s.ids);
    s.run(grouped.ops);
    const group = grouped.id as string;
    expect(s.object(a).parentId).toBe(group);

    s.run(placeObjects(s.layer(), s.scene(), [b], group, "inside"));
    expect(s.object(b).parentId).toBe(group);
    // A group cannot go into what is inside it, and only groups hold things.
    expect(placeObjects(s.layer(), s.scene(), [group], a, "after")).toEqual([]);
    expect(placeObjects(s.layer(), s.scene(), [group], s.objectId, "inside")).toEqual([]);

    s.run(placeObjects(s.layer(), s.scene(), [b], s.objectId, "before"));
    expect(s.object(b).parentId).toBeUndefined();
    expect(s.scene().objectOrder[0]).toBe(b);

    const copy = duplicateObjects(s.layer(), s.scene(), [group, a], s.ids);
    s.run(copy.ops);
    expect(copy.ids).toHaveLength(1);
    const inside = Object.values(s.scene().objects).filter((o) => o.parentId === copy.ids[0]);
    expect(inside).toHaveLength(1);
    expect(inside[0]?.id).not.toBe(a);

    s.run(removeObjects(s.layer(), s.scene(), [group]));
    expect(s.scene().objects[a]).toBeUndefined();
    expect(s.scene().objects[group]).toBeUndefined();
  });

  it("ignores unknown ids and leaves locked things alone", () => {
    const s = setup();
    expect(removeObjects(s.layer(), s.scene(), ["o_gone000000"])).toEqual([]);
    expect(duplicateObjects(s.layer(), s.scene(), ["o_gone000000"]).ops).toEqual([]);
    expect(groupObjects(s.layer(), s.scene(), ["o_gone000000"]).ops).toEqual([]);
    expect(placeObjects(s.layer(), s.scene(), [s.objectId], "o_gone000000", "after")).toEqual([]);
    const box = s.add({ type: "shape", shape: "box" });
    const grouped = groupObjects(s.layer(), s.scene(), [box], s.ids);
    s.run(grouped.ops);
    s.run([
      {
        type: "object.set",
        params: { sceneId: s.sceneId, objectId: box, path: "locked", value: true },
      },
    ]);
    expect(removeObjects(s.layer(), s.scene(), [box])).toEqual([]);
    expect(removeObjects(s.layer(), s.scene(), [grouped.id as string])).toEqual([]);
  });
});

describe("materials", () => {
  const front = (s: ReturnType<typeof setup>) => {
    const o = s.object(s.objectId);
    if (o.type !== "text") throw new Error("not text");
    return o.materials.front;
  };

  it("takes on a look completely, in one list", () => {
    const s = setup();
    const id = front(s);
    const at = () => s.scene().materials[id] as never as Record<string, unknown>;
    s.run(applyLook(s.layer(), s.scene().materials[id] as never, "glass"));
    expect(at()).toMatchObject({ transmission: { v: 1 }, ior: 1.5 });
    expect(at().clearcoat).toBeUndefined();
    s.run(applyLook(s.layer(), s.scene().materials[id] as never, "gold"));
    expect(at().color).toEqual(MATERIAL_LOOKS.gold.look.color);
    expect(at().transmission).toBeUndefined();
    expect(at().ior).toBeUndefined();
    expect(at().name).toBe("Front");
  });

  it("renames what only said the old look, and leaves a name somebody typed", () => {
    const s = setup();
    const made = newMaterial(s.layer(), s.scene(), "porcelain", s.ids);
    s.run(made.ops);
    const at = () => s.scene().materials[made.id]!;
    s.run(applyLook(s.layer(), at(), "ice"));
    expect(at().name).toBe("Ice");
    const typed = { ...at(), name: "Terracotta" };
    expect(JSON.stringify(applyLook(s.layer(), typed, "gold"))).not.toContain('"name"');
  });

  it("offers forty looks with names of their own", () => {
    const looks = Object.values(MATERIAL_LOOKS);
    expect(looks.length).toBeGreaterThanOrEqual(40);
    expect(new Set(looks.map((l) => l.label)).size).toBe(looks.length);
  });

  it("assigns, keeps unused ones, and deletes only those", () => {
    const s = setup();
    const old = front(s);
    const made = newMaterial(s.layer(), s.scene(), "gold", s.ids);
    s.run([...made.ops, ...assignMaterial(s.layer(), s.object(s.objectId), "front", made.id)]);
    expect(front(s)).toBe(made.id);
    expect(s.scene().materials[old]).toBeDefined();
    expect(removeMaterial(s.layer(), s.scene(), made.id)).toEqual([]);
    s.run(removeMaterial(s.layer(), s.scene(), old));
    expect(s.scene().materials[old]).toBeUndefined();
    const copy = duplicateMaterial(s.layer(), s.scene(), made.id, s.ids);
    s.run(copy.ops);
    expect(s.scene().materials[copy.id as string]?.name).toBe("Gold 2");
    s.run(assignMaterial(s.layer(), s.object(s.objectId), "side", undefined));
    expect(s.object(s.objectId)).not.toHaveProperty("materials.side");
  });

  it("covers parts of a model whatever they are called", () => {
    const s = setup({ type: "model", asset: model });
    const made = newMaterial(s.layer(), s.scene(), "matte", s.ids);
    s.run([
      ...made.ops,
      ...assignMaterial(s.layer(), s.object(s.objectId), { part: "Seat.wood" }, made.id),
    ]);
    expect(s.object(s.objectId)).toMatchObject({ parts: { "Seat.wood": made.id } });
    s.run(assignMaterial(s.layer(), s.object(s.objectId), { part: "Seat.wood" }, undefined));
    expect(s.object(s.objectId)).toMatchObject({ parts: {} });
  });

  it("does nothing on a locked layer", () => {
    const s = setup();
    const locked = { ...s.layer(), locked: true };
    const material = s.scene().materials[front(s)] as never;
    expect(applyLook(locked, material, "gold")).toEqual([]);
    expect(addObject(locked, s.scene(), s.object(s.objectId))).toEqual([]);
    expect(removeObjects(locked, s.scene(), [s.objectId])).toEqual([]);
  });

  it("shows footage through a composition that plays it", () => {
    const s = setup({ type: "plane" });
    const asset = {
      id: "a_video000001",
      name: "Clip",
      kind: "video" as const,
      origin: "upload" as const,
      storage: {
        key: "local/v",
        sha256: "b".repeat(64),
        bytes: 10,
        mime: "video/mp4" as const,
        width: 1280,
        height: 720,
        fps: 25,
        duration: 3,
        hasAudio: false,
      },
    };
    s.run([{ type: "asset.add", params: { asset } }]);
    const made = footageComposition(asset, [], s.ids);
    s.run(made.ops);
    expect(s.doc().compositions?.[made.compId]).toMatchObject({ width: 1280, duration: 3 });
  });
});
