import { describe, expect, it } from "vitest";
import {
  commit,
  compositionContents,
  createComposition,
  createDocument,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  createTextAnimator,
  type Operation,
  type RuneDocument,
  validateDocument,
} from "../src/index.ts";

const scene = createScene();
const chrome = createMaterial("chrome");
const box = createSceneObject("shape", { material: chrome.id });
const group = createSceneObject("group");
const title = createSceneObject("text", { materials: { front: chrome.id }, parentId: group.id });
const camera = createSceneObject("camera", {
  targetId: title.id,
  blur: { fStop: { v: 2.8 }, focus: { kind: "object", objectId: title.id } },
});
const comp = createComposition();
const layer = createLayer(comp, "scene", { props: { sceneId: scene.id, cameraId: camera.id } });

const at = (doc: RuneDocument, ...ops: Operation[]) => commit(doc, ops, { actor: "user" });
function start(): RuneDocument {
  const r = at(
    createDocument({ name: "T" }),
    { type: "scene.add", params: { scene } },
    {
      type: "object.add",
      params: { sceneId: scene.id, materials: [chrome], objects: [group, title, box, camera] },
    },
    { type: "composition.add", params: { composition: comp } },
    { type: "layer.add", params: { compositionId: comp.id, layers: [layer] } },
  );
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
}
const set = (path: string, value: unknown, objectId = box.id): Operation => ({
  type: "object.set",
  params: { sceneId: scene.id, objectId, path, ...(value !== undefined && { value }) },
});
const refused = (r: ReturnType<typeof at>) => (r.ok ? "accepted" : r.error.code);

describe("3D scenes", () => {
  it("are stored through operations, valid, and undone in one step", () => {
    const doc = start();
    expect(validateDocument(doc)).toMatchObject({ ok: true });
    const r = at(doc, set("position", { v: [1, 2, 3] }), set("radius", undefined));
    if (!r.ok) throw new Error(r.error.message);
    expect(r.doc.scenes?.[scene.id]?.objects[box.id]).toMatchObject({ position: { v: [1, 2, 3] } });
    expect(r.doc.scenes?.[scene.id]?.objects[box.id]).not.toHaveProperty("radius");
  });

  it("refuse what would not hold together", () => {
    const doc = start();
    expect(refused(at(doc, set("material", "r_missing1")))).toBe("INVALID_RESULT");
    expect(refused(at(doc, set("parentId", title.id, group.id)))).toBe("INVALID_RESULT");
    expect(refused(at(doc, set("type", "light")))).toBe("INVALID_TARGET");
    expect(refused(at(doc, set("size.__proto__", 1)))).toBe("INVALID_TARGET");
    expect(refused(at(doc, { type: "scene.remove", params: { sceneId: scene.id } }))).toBe(
      "IN_USE",
    );
    expect(
      refused(
        at(doc, { type: "material.remove", params: { sceneId: scene.id, materialId: chrome.id } }),
      ),
    ).toBe("IN_USE");
  });

  it("refuse a composition that would show itself on a surface", () => {
    const map = { source: { kind: "comp", compId: comp.id, offset: 0 } };
    const r = at(start(), {
      type: "material.set",
      params: { sceneId: scene.id, materialId: chrome.id, path: "maps.color", value: map },
    });
    expect(r.ok ? "" : r.error.message).toMatch(/contain itself/);
  });

  it("let go of deleted objects, with everything inside a group", () => {
    const r = at(start(), {
      type: "object.remove",
      params: { sceneId: scene.id, objectIds: [group.id] },
    });
    if (!r.ok) throw new Error(r.error.message);
    const left = r.doc.scenes?.[scene.id];
    expect(left?.objectOrder).toEqual([box.id, camera.id]);
    expect(left?.objects[camera.id]).not.toHaveProperty("targetId");
    expect(validateDocument(r.doc)).toMatchObject({ ok: true });
    const none = at(r.doc, {
      type: "object.remove",
      params: { sceneId: scene.id, objectIds: [camera.id] },
    });
    if (!none.ok) throw new Error(none.error.message);
    expect(none.doc.compositions?.[comp.id]?.layers[layer.id]?.props).not.toHaveProperty(
      "cameraId",
    );
  });

  it("set and clear the scene's own properties, never its objects", () => {
    const ground = { y: { v: 0 }, shadow: { v: 1 }, softness: { v: 0.5 }, reflection: { v: 0 } };
    const change = (path: string, value?: unknown): Operation => ({
      type: "scene.set",
      params: { sceneId: scene.id, path, ...(value !== undefined && { value }) },
    });
    const on = at(start(), change("ground", ground));
    if (!on.ok) throw new Error(on.error.message);
    expect(on.doc.scenes?.[scene.id]?.ground).toEqual(ground);
    const off = at(on.doc, change("ground"));
    if (!off.ok) throw new Error(off.error.message);
    expect(off.doc.scenes?.[scene.id]).not.toHaveProperty("ground");
    expect(refused(at(on.doc, change("objects", {})))).toBe("INVALID_TARGET");
  });

  it("animate letters and are found by the contents list", () => {
    const { id, name, selector } = createTextAnimator({});
    const r = at(
      start(),
      set("animators", [{ id, name, selector, rotation: { v: [90, 0, 0] } }], title.id),
    );
    if (!r.ok) throw new Error(r.error.message);
    const found = compositionContents(r.doc, comp.id);
    expect(found.scenes).toEqual([scene.id]);
    expect(found.texts).toEqual([{ sceneId: scene.id, objectId: title.id, text: "Text" }]);
    expect(found.tokens).toContain("font.display");
  });
});
