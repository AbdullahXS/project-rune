import {
  commit,
  createComposition,
  createDocument,
  type LayerOf,
  type RuneDocument,
  type SceneObjectOf,
  sequentialIds,
  type Vec3,
} from "@rune/document";
import { sceneAt } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { sceneOf, toSceneTime, withScenes } from "../scene/bind.ts";
import { type Content, newSceneLayer } from "../scene/build.ts";
import { column, originOf } from "../scene/view.ts";
import { applyPreset, fits } from "./apply.ts";
import { SCENE_PRESETS } from "./builtin/index.ts";
import { buildPreview } from "./preview.ts";

const box = { x: 0, y: 0, width: 1920, height: 1080 };

function stage(content: Content = { type: "text" }, layer: Record<string, unknown> = {}) {
  const ids = sequentialIds();
  const base = createDocument({ name: "T", ids });
  const comp = createComposition({ name: "C", duration: 6, fps: 30, ids });
  const doc = { ...base, compositions: { [comp.id]: comp } };
  const made = newSceneLayer(doc, comp, content, { ids });
  const done = commit(doc, made.ops, { actor: "user" });
  if (!done.ok) throw new Error(done.error.message);
  const out = structuredClone(done.doc);
  const l = out.compositions?.[comp.id]?.layers[made.layerId] as LayerOf<"scene">;
  const { props, ...own } = layer;
  Object.assign(l, own);
  Object.assign(l.props, props);
  return { doc: out, compId: comp.id, ids, ...made };
}
type Stage = ReturnType<typeof stage>;

const view = (s: Stage) => {
  const comp = withScenes(s.doc, s.doc.compositions?.[s.compId] as never);
  const layer = comp.layers[s.layerId] as LayerOf<"scene">;
  return { comp, layer, scene: sceneOf(layer) as NonNullable<ReturnType<typeof sceneOf>> };
};

function put(s: Stage, id: string, time = 0, objects: string[] = []) {
  const preset = SCENE_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(id);
  const { comp, layer } = view(s);
  const placed = applyPreset(preset, { doc: s.doc, comp, layer, time, box, ids: s.ids, objects });
  const done = commit(s.doc, placed.ops, { actor: "user" });
  if (!done.ok) throw new Error(`${id}: ${done.error.message}`);
  return { skipped: placed.skipped, next: { ...s, doc: done.doc as RuneDocument } };
}

const frame = (s: Stage, time: number) => {
  const { layer, scene } = view(s);
  const { width, height, cameraId } = layer.props;
  return sceneAt(s.doc, scene, toSceneTime(layer, time), {
    width,
    height,
    ...(cameraId && { cameraId }),
  });
};
const near = (a: readonly number[], b: readonly number[], digits = 1) =>
  a.forEach((v, i) => {
    expect(v).toBeCloseTo(b[i] as number, digits);
  });

describe("3D presets", () => {
  it("have their own ids and suit 3D layers only", () => {
    expect(new Set(SCENE_PRESETS.map((p) => p.id)).size).toBe(SCENE_PRESETS.length);
    const text = view(stage()).layer;
    const shape = view(stage({ type: "shape", shape: "box" })).layer;
    for (const p of SCENE_PRESETS) {
      expect(fits(p, text)).toBe(true);
      expect(fits(p, shape)).toBe(p.needs !== "text");
      expect(fits(p, { ...text, type: "null" } as never)).toBe(false);
    }
  });

  for (const preset of SCENE_PRESETS) {
    it(`${preset.name}: applies twice, in short and retimed layers, and has a preview`, () => {
      for (const layer of [
        {},
        { start: 1, end: 1 + 1 / 30 },
        { start: 1, end: 5, props: { speed: 2, offset: 0.5 } },
      ]) {
        const s = stage({ type: "text" }, layer);
        const once = put(s, preset.id, 1);
        expect(once.skipped).toEqual([]);
        expect(once.next.doc).not.toEqual(s.doc);
        const twice = put(once.next, preset.id, 1);
        expect(twice.skipped).toEqual([]);
        frame(twice.next, 2);
      }
      const s = stage();
      const { comp, layer } = view(s);
      expect(buildPreview(s.doc, comp, layer, box, preset)).not.toBeNull();
    });
  }

  it("arrivals end exactly where the object stood, and start elsewhere", () => {
    for (const p of SCENE_PRESETS.filter((q) => q.kind === "scene-in" && !q.needs)) {
      const s = stage({ type: "shape", shape: "box" }, { start: 1, end: 5, props: { speed: 2 } });
      const rest = JSON.stringify(frame(s, 4).solids[0]?.matrices[0]);
      const { next } = put(s, p.id, 1);
      const at = (t: number) => JSON.stringify(frame(next, t).solids[0]?.matrices[0]);
      expect(at(1), p.id).not.toBe(rest);
      expect(at(1 + p.duration + 0.05), p.id).toBe(rest);
    }
  });

  it("a second motion is carried by a group and leaves the first one's keys alone", () => {
    const s = stage({ type: "shape", shape: "box" });
    const one = put(s, "3d-in-rise").next;
    const before = view(one).scene.objects[s.objectId];
    const two = put(one, "3d-loop-turntable").next;
    const { scene } = view(two);
    const after = scene.objects[s.objectId];
    expect(after?.rotation).toEqual(before?.rotation);
    expect(after?.position.keys).toHaveLength(before?.position.keys?.length ?? 0);
    expect(scene.objects[after?.parentId ?? ""]?.type).toBe("group");
  });

  it("several objects arrive one after the other, and only the picked ones move", () => {
    const s = stage({ type: "shape", shape: "box" });
    const box2 = structuredClone(view(s).scene.objects[s.objectId]) as SceneObjectOf<"shape">;
    box2.id = "o_second1";
    const done = commit(
      s.doc,
      [{ type: "object.add", params: { sceneId: s.sceneId, objects: [box2] } }],
      { actor: "user" },
    );
    if (!done.ok) throw new Error(done.error.message);
    const t = { ...s, doc: done.doc as RuneDocument };
    const first = (d: Stage, id: string) => view(d).scene.objects[id]?.position.keys?.[0]?.t;
    const all = put(t, "3d-in-rise").next;
    expect(first(all, s.objectId)).toBe(0);
    expect(first(all, box2.id)).toBeCloseTo(4 / 30, 4);
    const picked = put(t, "3d-in-rise", 0, [box2.id]).next;
    expect(first(picked, s.objectId)).toBeUndefined();
    expect(first(picked, box2.id)).toBe(0);
  });

  it("the camera keeps its distance on an arc, looks at the same point, and ends where it was", () => {
    for (const id of ["3d-cam-arc", "3d-cam-crane", "3d-cam-drift"]) {
      const s = stage();
      const home = frame(s, 0).camera.matrix;
      const eye = originOf(home);
      const reach = Math.hypot(...eye);
      const { next } = put(s, id);
      for (let t = 0; t <= 6; t += 0.5) {
        const m = frame(next, t).camera.matrix;
        const at = originOf(m);
        const away = Math.hypot(...at);
        expect(Math.abs(away / reach - 1), `${id} ${t}`).toBeLessThan(0.002);
        // Its back points from the middle to where it stands.
        near(
          column(m, 2) as Vec3,
          at.map((v) => v / away),
          2,
        );
      }
      if (id !== "3d-cam-drift") near(originOf(frame(next, 5.99).camera.matrix), eye);
    }
  });

  it("a dolly zoom keeps the size of what stands in the middle", () => {
    const { next } = put(stage(), "3d-cam-dolly");
    const size = (t: number) => {
      const { matrix, lens } = frame(next, t).camera;
      return lens / Math.hypot(...originOf(matrix));
    };
    const sizes = [0, 1, 2, 3, 4, 5, 6].map(size);
    for (const v of sizes) expect(v / (sizes[0] as number)).toBeCloseTo(1, 3);
    expect(frame(next, 0).camera.lens).toBeGreaterThan(frame(next, 6).camera.lens * 3);
  });

  it("lighting replaces lights except locked ones and keeps the floor where it is", () => {
    const s = stage();
    const { scene } = view(s);
    const key = Object.values(scene.objects).find((o) => o.type === "light");
    const locked = commit(
      s.doc,
      [
        {
          type: "object.set",
          params: { sceneId: s.sceneId, objectId: key?.id ?? "", path: "locked", value: true },
        },
      ],
      { actor: "user" },
    );
    const lights = (d: Stage) =>
      Object.values(view(d).scene.objects).filter((o) => o.type === "light");
    const free = put(s, "3d-set-edge").next;
    expect(lights(free).map((o) => o.name)).not.toContain(key?.name);
    expect(view(free).scene.ground?.y).toEqual(scene.ground?.y);
    if (!locked.ok) throw new Error("not locked");
    const kept = put({ ...s, doc: locked.doc as RuneDocument }, "3d-set-edge").next;
    expect(lights(kept)).toHaveLength(lights(free).length + 1);
  });

  it("a finish leaves no unused materials behind, and none that others need is taken", () => {
    const one = put(stage(), "3d-finish-black-gold").next;
    expect(Object.values(view(one).scene.materials).map((m) => m.name)).toEqual([
      "Black and gold front",
      "Black and gold side",
      "Black and gold edge",
    ]);
    const two = put(put(one, "3d-set-podium").next, "3d-finish-glass", 0, [one.objectId]).next;
    expect(Object.values(view(two).scene.materials).map((m) => m.name)).toEqual([
      "Podium",
      "Clear glass",
    ]);
  });

  it("says why when nothing can be done", () => {
    const s = stage();
    const { scene } = view(s);
    const cams = Object.values(scene.objects).filter((o) => o.type === "camera");
    const { comp, layer } = view(s);
    const preset = SCENE_PRESETS.find((p) => p.id === "3d-cam-arc") as never;
    const bare = {
      ...scene,
      objects: Object.fromEntries(
        Object.entries(scene.objects).filter(([id]) => !cams.some((c) => c.id === id)),
      ),
      objectOrder: scene.objectOrder.filter((id) => !cams.some((c) => c.id === id)),
    };
    const doc = { ...s.doc, scenes: { [scene.id]: bare } };
    const comp2 = withScenes(doc, { ...comp });
    const placed = applyPreset(preset, {
      doc,
      comp: comp2,
      layer: { ...(comp2.layers[layer.id] as LayerOf<"scene">) },
      time: 0,
      box,
    });
    expect(placed).toEqual({ ops: [], skipped: ["Add a camera first"] });
  });
});
