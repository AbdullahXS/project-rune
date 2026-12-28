// @vitest-environment jsdom
import { createSceneObject, isSolid, type Scene } from "@rune/document";
import { type Mesh, shape } from "@rune/mesh";
import { objectMatrix, type sceneAt } from "@rune/motion";
import { loadPhysics, simulate } from "@rune/physics";
import { beforeAll, describe, expect, it } from "vitest";
import { createEditorStore } from "../../../store/editor-store.ts";
import { createSession } from "../../session.ts";
import { sample } from "../../testing.ts";
import { insert3d } from "../SceneInsert.tsx";
import { setUp } from "./bodies.ts";
import { fallOps } from "./run.ts";

beforeAll(loadPhysics);

function open() {
  const made = sample();
  const editor = createEditorStore({ doc: made.doc, save: async () => {}, mode: "advanced" });
  editor.getState().openComposition(made.compId);
  const session = createSession(editor, made.compId);
  insert3d(session, { type: "shape", shape: "box" });
  const layer = () => {
    const l = session.comp().layers[session.view.getState().layers.at(-1) ?? ""];
    if (l?.type !== "scene") throw new Error("no scene");
    return l;
  };
  const scene = () => {
    const s = editor.getState().doc.scenes?.[layer().props.sceneId];
    if (!s) throw new Error("no scene");
    return s as Scene;
  };
  const id = session.view.getState().objects.at(-1) as string;
  const run = (type: string, params: object) => {
    const error = session.run([{ type, params } as never], "Test");
    if (error) throw new Error(error);
  };
  const set = (path: string, value: unknown, objectId = id) =>
    run("object.set", { sceneId: scene().id, objectId, path, value });
  return { editor, session, layer, scene, id, set, run };
}
/** Boxes of the size the object has, as the renderer would give them. */
const renderer = {
  meshOf: (frame: ReturnType<typeof sceneAt>, id: string) => {
    const body = frame.solids.find((s) => s.id === id)?.shape;
    const mesh: Mesh = shape("box", body?.type === "shape" ? body.size : [100, 100, 100]);
    return { mesh, surfaces: [], opacity: 1, edgeAngle: 40 };
  },
};
const time = { start: 0, fps: 30, frames: 240 };

describe("falling bodies", () => {
  it("become keyframes in one step that undo takes back", () => {
    const s = open();
    s.set("size", { v: [100, 100, 100] });
    s.set("radius", undefined);
    s.set("position", { v: [0, 400, 0] });
    s.set("physics", { kind: "falls", bounce: 0 });
    s.run("scene.set", {
      sceneId: s.scene().id,
      path: "ground",
      value: { y: { v: 0 }, shadow: { v: 0.5 }, softness: { v: 0.5 }, reflection: { v: 0 } },
    });
    const scene = s.scene();
    const { doc } = s.editor.getState();
    const { world, falling, notes } = setUp(doc, scene, renderer as never, time);
    expect(notes).toEqual([]);
    expect(world.floor).toBe(0);
    const { poses, rested } = simulate(world);
    expect(rested).toBe(true);
    const ops = fallOps(s.session, s.layer(), scene, falling, poses, time);
    expect(s.session.run(ops, "Simulate")).toBeNull();
    const keys = s.scene().objects[s.id]?.position.keys ?? [];
    expect(keys.length).toBeGreaterThan(3);
    expect(keys.length).toBeLessThan(40);
    expect(keys.at(-1)?.v[1]).toBeCloseTo(50, 0);
    s.editor.getState().undo();
    expect(s.scene()).toEqual(scene);
  });

  it("land in the same place inside a group that is moved, turned and scaled", () => {
    const s = open();
    const group = createSceneObject("group", {
      position: { v: [120, 40, -30] },
      rotation: { v: [10, 40, -25] },
      scale: { v: [2, 2, 2] },
    });
    s.run("object.add", { sceneId: s.scene().id, objects: [group] });
    s.set("parentId", group.id);
    s.set("position", { v: [10, 200, 5] });
    s.set("physics", { kind: "falls" });
    const { doc } = s.editor.getState();
    const { world, falling } = setUp(doc, s.scene(), renderer as never, time);
    const { poses, frames } = simulate({ ...world, floor: 0 });
    s.session.run(fallOps(s.session, s.layer(), s.scene(), falling, poses, time), "Simulate");
    const o = s.scene().objects[s.id];
    if (!o || !isSolid(o)) throw new Error("gone");
    for (const f of [0, 10, 20, frames]) {
      const m = objectMatrix(s.scene(), o, f / 30);
      const p = poses.get(s.id)?.subarray(f * 7, f * 7 + 3) ?? [];
      [...p].forEach((v, i) => {
        // The error allowed to keyframes is in the group's units, twice as large.
        expect(Math.abs((m[12 + i] as number) - v)).toBeLessThan(0.6);
      });
    }
  });

  it("go on from the keyframes that brought them, and keep those", () => {
    const s = open();
    s.set("position", {
      v: [0, 500, 0],
      keys: [
        { t: 0, v: [-300, 500, 0] },
        { t: 1, v: [0, 500, 0] },
        { t: 2, v: [300, 500, 0] },
      ],
    });
    s.set("physics", { kind: "falls" });
    s.run("scene.set", { sceneId: s.scene().id, path: "ground" });
    const at = { start: 1, fps: 30, frames: 60 };
    const { doc } = s.editor.getState();
    const { world, falling, notes } = setUp(doc, s.scene(), renderer as never, at);
    expect(world.bodies[0]?.velocity?.[0]).toBeCloseTo(300, 0);
    // Nothing is under it, which it says.
    expect(notes.join()).toMatch(/Nothing to land on/);
    const { poses } = simulate(world);
    s.session.run(fallOps(s.session, s.layer(), s.scene(), falling, poses, at), "Simulate");
    const keys = s.scene().objects[s.id]?.position.keys ?? [];
    expect(keys[0]).toEqual({ t: 0, v: [-300, 500, 0] });
    expect(keys.filter((k) => k.t < 1)).toHaveLength(1);
    expect(keys.some((k) => k.t === 1)).toBe(true);
    expect(keys.at(-1)?.v[1]).toBeLessThan(0);
  });

  it("are left alone in a stretched group, which is said", () => {
    const s = open();
    const group = createSceneObject("group", { scale: { v: [1, 3, 1] } });
    s.run("object.add", { sceneId: s.scene().id, objects: [group] });
    s.set("parentId", group.id);
    s.set("physics", { kind: "falls" });
    const { falling, notes } = setUp(s.editor.getState().doc, s.scene(), renderer as never, time);
    expect(falling).toEqual([]);
    expect(notes.join()).toMatch(/stretched/);
  });
});
