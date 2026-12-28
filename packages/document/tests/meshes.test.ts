import { describe, expect, it } from "vitest";
import {
  assetUses,
  commit,
  createDocument,
  createMaterial,
  createModifier,
  createScene,
  createSceneObject,
  MESH_MIME,
  type MeshAsset,
  type Operation,
  type RuneDocument,
  type SceneObjectOf,
  validateDocument,
} from "../src/index.ts";

const scene = createScene();
const chrome = createMaterial("chrome");
const box = createSceneObject("shape", { name: "Box", material: chrome.id });
const ball = createSceneObject("shape", { name: "Ball", material: chrome.id });
const light = createSceneObject("light");
const asset: MeshAsset = {
  id: "a_mesh000001",
  kind: "mesh",
  name: "Body",
  origin: "drawn",
  storage: { key: "local/x", sha256: "a".repeat(64), bytes: 100, mime: MESH_MIME },
  stats: { points: 8, faces: 6 },
};
const at = (doc: RuneDocument, ...ops: Operation[]) => commit(doc, ops, { actor: "user" });
const done = (r: ReturnType<typeof at>) => {
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};
const start = () =>
  done(
    at(
      createDocument({ name: "T" }),
      { type: "scene.add", params: { scene } },
      {
        type: "object.add",
        params: { sceneId: scene.id, materials: [chrome], objects: [box, ball, light] },
      },
    ),
  );
const set = (path: string, value: unknown, objectId = box.id): Operation => ({
  type: "object.set",
  params: { sceneId: scene.id, objectId, path, ...(value !== undefined && { value }) },
});
const cutBy = (id: string) => createModifier("boolean", { objectId: id });

describe("modifiers", () => {
  it("are stored on any body and refuse what could never be worked out", () => {
    const doc = done(at(start(), set("modifiers", [createModifier("bevel"), cutBy(ball.id)])));
    expect(validateDocument(doc)).toMatchObject({ ok: true });
    const refused = (...ops: Operation[]) => at(doc, ...ops).ok;
    expect(refused(set("modifiers", [cutBy(box.id)]))).toBe(false);
    expect(refused(set("modifiers", [cutBy(light.id)]))).toBe(false);
    expect(refused(set("modifiers", [cutBy("o_missing001")]))).toBe(false);
    // In a circle.
    expect(refused(set("modifiers", [cutBy(box.id)], ball.id))).toBe(false);
    const twice = createModifier("smooth");
    expect(refused(set("modifiers", [twice, twice]))).toBe(false);
    expect(
      refused(
        set(
          "modifiers",
          Array(33)
            .fill(0)
            .map(() => createModifier("smooth")),
        ),
      ),
    ).toBe(false);
  });

  it("stay when the body they are combined with is deleted", () => {
    const doc = done(at(start(), set("modifiers", [cutBy(ball.id)])));
    const next = done(
      at(doc, { type: "object.remove", params: { sceneId: scene.id, objectIds: [ball.id] } }),
    );
    const left = next.scenes?.[scene.id]?.objects[box.id] as SceneObjectOf<"shape">;
    expect(left.modifiers?.[0]).not.toHaveProperty("objectId");
    expect(validateDocument(next)).toMatchObject({ ok: true });
  });
});

describe("meshes", () => {
  const mesh = createSceneObject("mesh", { assetId: asset.id, materials: [chrome.id] });
  const convert: Operation[] = [
    { type: "asset.add", params: { asset } },
    { type: "object.replace", params: { sceneId: scene.id, object: { ...mesh, id: box.id } } },
  ];

  it("take the place of another object without loosening what points at it", () => {
    const doc = done(at(start(), set("modifiers", [cutBy(box.id)], ball.id)));
    const next = done(at(doc, ...convert));
    const now = next.scenes?.[scene.id];
    expect(now?.objects[box.id]?.type).toBe("mesh");
    expect(now?.objectOrder).toEqual(doc.scenes?.[scene.id]?.objectOrder);
    expect(
      (now?.objects[ball.id] as SceneObjectOf<"shape"> | undefined)?.modifiers?.[0],
    ).toMatchObject({
      objectId: box.id,
    });
    expect(assetUses(next, asset.id)).toHaveLength(1);
    expect(validateDocument(next)).toMatchObject({ ok: true });
  });

  it("keep their file while an object shows it", () => {
    const doc = done(at(start(), ...convert));
    expect(at(doc, { type: "asset.remove", params: { assetId: asset.id } }).ok).toBe(false);
    expect(
      at(start(), {
        type: "object.replace",
        params: { sceneId: scene.id, object: { ...mesh, id: box.id } },
      }).ok,
    ).toBe(false);
  });
});
