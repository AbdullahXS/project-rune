import {
  commit,
  createLayer,
  createMaterial,
  createScene,
  createSceneObject,
  type IdFactory,
  type LayerOf,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { moveLayers, setOp, splitLayers, trimLayers } from "../edits.ts";
import { curveAt, dimensions } from "../graph-math.ts";
import { layerProps, propAt, shownProps, valueAt } from "../properties.ts";
import { sample } from "../testing.ts";
import { fromSceneTime, sceneOf, toSceneTime, withScenes } from "./bind.ts";
import { scenePath } from "./props.ts";

/** A composition of 4 s that shows a scene from 1 s on, at double speed, begun 0.5 s into it. */
function setup() {
  const made = sample(["Card"]);
  let doc: RuneDocument = made.doc;
  const comp = () => {
    const c = doc.compositions?.[made.compId];
    if (!c) throw new Error("no composition");
    return withScenes(doc, c);
  };
  const run = (ops: Operation[]) => {
    const result = commit(doc, ops, { actor: "user" });
    if (!result.ok) throw new Error(result.error.message);
    doc = result.doc;
  };
  const n = sequentialIds();
  const ids: IdFactory = (p) => `${n(p)}3d`;
  const gold = createMaterial("gold", {}, ids);
  const box = createSceneObject("shape", { name: "Box", material: gold.id }, ids);
  const sun = createSceneObject("light", { name: "Key", light: "spot" }, ids);
  const base = createScene({}, ids);
  const scene = {
    ...base,
    materials: { [gold.id]: gold },
    objects: { [box.id]: box, [sun.id]: sun },
    objectOrder: [box.id, sun.id],
  };
  const layer = createLayer(comp(), "scene", {
    ids,
    start: 1,
    end: 3,
    props: { sceneId: scene.id, offset: 0.5, speed: 2 } as never,
  });
  run([
    { type: "scene.add", params: { scene } },
    { type: "layer.add", params: { compositionId: made.compId, layers: [layer] } },
  ]);
  const get = (id = layer.id) => comp().layers[id] as LayerOf<"scene">;
  return {
    id: layer.id,
    comp,
    run,
    get,
    doc: () => doc,
    scene: () => doc.scenes?.[scene.id],
    position: scenePath("object", box.id, "position"),
    roughness: scenePath("material", gold.id, "roughness"),
    box: box.id,
    sun: sun.id,
  };
}
const moving = {
  v: [0, 0, 0],
  keys: [
    { t: 1, v: [0, 0, 0] },
    { t: 2, v: [100, 50, -40] },
  ],
};

describe("a scene's values as properties of its layer", () => {
  it("turns time both ways", () => {
    const { get } = setup();
    expect([toSceneTime(get(), 1), toSceneTime(get(), 2)]).toEqual([0.5, 2.5]);
    expect(fromSceneTime(get(), toSceneTime(get(), 1.7333))).toBeCloseTo(1.7333, 5);
  });

  it("writes keys in the scene's time and reads them in the composition's", () => {
    const s = setup();
    s.run([setOp(s.comp(), s.id, s.position, moving)]);
    const stored = s.scene()?.objects[s.box]?.position.keys?.map((k) => k.t);
    expect(stored).toEqual([0.5, 2.5]);
    const prop = propAt(s.get(), s.position);
    expect(prop?.anim?.keys?.map((k) => k.t)).toEqual([1, 2]);
    expect(prop && valueAt(s.doc(), prop, 1.5)).toEqual([50, 25, -20]);
    expect(prop && dimensions(prop.kind)).toBe(3);
    expect(prop && curveAt(prop, prop.anim ?? { v: 0 }, 1.5, 2)).toBeCloseTo(-20);
  });

  it("sets materials, the environment and lights", () => {
    const s = setup();
    s.run([
      setOp(s.comp(), s.id, s.roughness, { v: 0.6 }),
      setOp(s.comp(), s.id, scenePath("scene", "-", "environment.intensity"), { v: 0.4 }),
      setOp(s.comp(), s.id, scenePath("object", s.sun, "angle"), { v: 30 }),
    ]);
    expect(Object.values(s.scene()?.materials ?? {})[0]?.roughness.v).toBe(0.6);
    expect(s.scene()?.environment.intensity.v).toBe(0.4);
    expect(s.scene()?.objects[s.sun]).toMatchObject({ angle: { v: 30 } });
  });

  it("moves with the layer without its keys being written", () => {
    const s = setup();
    s.run([setOp(s.comp(), s.id, s.position, moving)]);
    const before = s.scene();
    s.run(moveLayers(s.comp(), [s.id], 0.5));
    expect(s.scene()).toBe(before);
    expect(propAt(s.get(), s.position)?.anim?.keys?.map((k) => k.t)).toEqual([1.5, 2.5]);
  });

  it("keeps showing the same moment when trimmed or split", () => {
    const s = setup();
    const at = toSceneTime(s.get(), 2.5);
    s.run(trimLayers(s.comp(), [s.id], "start", 2));
    expect(toSceneTime(s.get(), 2.5)).toBeCloseTo(at);
    const known = Object.keys(s.comp().layers);
    s.run(splitLayers(s.comp(), [s.id], 2.2).ops);
    const added = Object.keys(s.comp().layers).filter((id) => !known.includes(id));
    expect(added).toHaveLength(1);
    expect(toSceneTime(s.get(added[0]), 2.5)).toBeCloseTo(at);
  });

  it("lists only picked objects and animated values in the timeline", () => {
    const s = setup();
    const paths = (objects: string[]) => shownProps(s.get(), "all", objects).map((p) => p.path);
    expect(paths([]).some((p) => p.includes("/"))).toBe(false);
    expect(paths([s.box])).toContain(s.position);
    expect(paths([s.box])).not.toContain(s.roughness);
    s.run([setOp(s.comp(), s.id, s.position, moving)]);
    expect(paths([])).toContain(s.position);
    expect(layerProps(s.get()).map((p) => p.path)).toContain(s.roughness);
  });

  it("never stores the link to the scene, and keeps rows whose scene did not change", () => {
    const s = setup();
    expect(sceneOf(s.get())).toBe(s.scene());
    expect(s.comp()).toBe(s.comp());
    const before = s.get();
    s.run([
      { type: "composition.update", params: { compositionId: s.comp().id, set: { name: "B" } } },
    ]);
    expect(s.get()).toBe(before);
    s.run([setOp(s.comp(), s.id, s.roughness, { v: 0.2 })]);
    expect(s.get()).not.toBe(before);
    s.run(splitLayers(s.comp(), [s.id], 2).ops);
    for (const l of Object.values(s.doc().compositions?.[s.comp().id]?.layers ?? {})) {
      expect(Object.getOwnPropertySymbols(l)).toEqual([]);
    }
  });
});
