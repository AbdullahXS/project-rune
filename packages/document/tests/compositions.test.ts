import { describe, expect, it } from "vitest";
import {
  commit,
  compositionContents,
  copyLayers,
  createComposition,
  createDocument,
  createEffect,
  createFluidSource,
  createLayer,
  createTextAnimator,
  EFFECT_TYPES,
  EffectSchema,
  LAYER_TYPES,
  type Layer,
  loadDocument,
  type Operation,
  sequentialIds,
} from "../src/index.ts";
import { fixture, mustCommit, strictCommit } from "./helpers.ts";

const font = (doc: { dna: { font: object } }) => ({
  token: `font.${Object.keys(doc.dna.font)[0]}`,
});

function setup() {
  const { doc, ids } = fixture();
  const comp = createComposition({ ids, name: "Ad", duration: 4 });
  const a = createLayer(comp, "shape", { ids, name: "A" });
  const b = createLayer(comp, "text", { ids, name: "B", props: { font: font(doc) } });
  const next = mustCommit(doc, [
    { type: "composition.add", params: { composition: comp } },
    { type: "layer.add", params: { compositionId: comp.id, layers: [a, b] } },
  ]);
  const set = (layerId: string, path: string, value?: unknown): Operation => ({
    type: "layer.set",
    params: { compositionId: comp.id, layerId, path, ...(value !== undefined && { value }) },
  });
  return { doc: next, ids, id: comp.id, a: a.id, b: b.id, set };
}
type Setup = ReturnType<typeof setup>;
const layer = (s: Setup, doc: Setup["doc"], id: string) => doc.compositions?.[s.id]?.layers[id];
const refused = (s: Setup, ops: Operation[]) => {
  const r = strictCommit(s.doc, ops, "user");
  return r.ok ? null : r.error.code;
};

describe("compositions", () => {
  it("stores animated layers and survives saving and loading", () => {
    const s = setup();
    const position = {
      v: [0, 0],
      keys: [
        { t: 0, v: [0, 0], out: [0.2, 0], pathOut: [100, 0] },
        { t: 1.5, v: [500, 200], in: [0.1, 1.2], pathIn: [0, -80] },
      ],
    };
    const doc = mustCommit(s.doc, [s.set(s.a, "transform.position", position)]);
    expect(layer(s, doc, s.a)?.transform.position).toEqual(position);
    const loaded = loadDocument(JSON.parse(JSON.stringify(doc)));
    expect(loaded.ok && loaded.doc).toEqual(doc);
  });

  it("addresses text animators by id, as it does masks and effects", () => {
    const s = setup();
    const [first, second] = [1, 2].map((n) => createTextAnimator({ name: `A${n}` }, s.ids));
    if (!first || !second) throw new Error("no animators");
    const at = `props.animators.${second.id}`;
    const doc = mustCommit(s.doc, [
      s.set(s.b, "props.animators", [first, second]),
      s.set(s.b, `${at}.selector.offset`, { v: 0.5 }),
      s.set(s.b, `${at}.opacity`, { v: 0 }),
      s.set(s.b, `props.animators.${first.id}`),
    ]);
    const text = layer(s, doc, s.b);
    expect(text?.type === "text" && text.props.animators).toEqual([
      { ...second, opacity: { v: 0 }, selector: { ...second.selector, offset: { v: 0.5 } } },
    ]);
    expect(refused(s, [s.set(s.b, "props.animators.x_missing1.off", true)])).toBe("NOT_FOUND");
  });

  it("undoes through patches like any other change", () => {
    const s = setup();
    const r = commit(s.doc, [s.set(s.a, "blend", "screen")], { actor: "user" });
    expect(r.ok && r.patches.length > 0 && r.inversePatches.length > 0).toBe(true);
  });

  it("refuses keys out of order, two keys at one time, and values outside the range", () => {
    const s = setup();
    const keys = (...t: number[]) => ({ v: 0, keys: t.map((at) => ({ t: at, v: 0 })) });
    expect(refused(s, [s.set(s.a, "transform.rotation", keys(1, 0))])).toBe("INVALID_RESULT");
    expect(refused(s, [s.set(s.a, "transform.rotation", keys(1, 1))])).toBe("INVALID_RESULT");
    expect(refused(s, [s.set(s.a, "transform.opacity", { v: 2 })])).toBe("INVALID_RESULT");
    expect(refused(s, [s.set(s.a, "start", 9)])).toBe("INVALID_RESULT");
  });

  it("cannot change a layer's identity or reach outside it", () => {
    const s = setup();
    for (const path of ["id", "type", "nothing", "constructor.x"]) {
      expect(refused(s, [s.set(s.a, path, "x")])).toBe("INVALID_TARGET");
    }
    expect(refused(s, [s.set(s.a, "effects.e_missing1.off", true)])).toBe("NOT_FOUND");
    expect(refused(s, [s.set(s.a, "props.unknown", 1)])).toBe("INVALID_RESULT");
    expect(refused(s, [s.set(s.a, "transform.__proto__", {})])).toBe("INVALID_TARGET");
  });

  it("addresses effects and masks by id, and clears optional properties", () => {
    const s = setup();
    const glow = createEffect("glow", {}, s.ids);
    let doc = mustCommit(s.doc, [
      s.set(s.a, "effects", [glow]),
      s.set(s.a, `effects.${glow.id}.params.radius`, { v: 80 }),
      s.set(s.a, "motionBlur", true),
    ]);
    expect(layer(s, doc, s.a)?.effects[0]?.params).toMatchObject({ radius: { v: 80 } });
    doc = mustCommit(doc, [s.set(s.a, "motionBlur"), s.set(s.a, `effects.${glow.id}`)]);
    expect(layer(s, doc, s.a)).not.toHaveProperty("motionBlur");
    expect(layer(s, doc, s.a)?.effects).toEqual([]);
  });

  it("builds every effect and layer type valid from its defaults", () => {
    for (const type of EFFECT_TYPES) {
      expect(EffectSchema.safeParse(createEffect(type)).success, type).toBe(true);
    }
    expect(LAYER_TYPES).toHaveLength(12);
  });

  it("refuses parents, mattes and nested compositions that form a circle", () => {
    const s = setup();
    expect(refused(s, [s.set(s.a, "parentId", s.b), s.set(s.b, "parentId", s.a)])).toBe(
      "INVALID_RESULT",
    );
    expect(refused(s, [s.set(s.a, "matte", { layerId: s.a, mode: "alpha" })])).toBe(
      "INVALID_RESULT",
    );
    const self = createLayer({ width: 1, height: 1, duration: 1 }, "comp", {
      ids: s.ids,
      props: { compId: s.id },
    });
    expect(
      refused(s, [{ type: "layer.add", params: { compositionId: s.id, layers: [self] } }]),
    ).toBe("INVALID_RESULT");
  });

  it("releases followers and mattes when their layer is deleted", () => {
    const s = setup();
    const doc = mustCommit(s.doc, [
      s.set(s.a, "parentId", s.b),
      s.set(s.a, "matte", { layerId: s.b, mode: "luma" }),
      { type: "layer.remove", params: { compositionId: s.id, layerIds: [s.b] } },
    ]);
    expect(layer(s, doc, s.a)).not.toHaveProperty("parentId");
    expect(layer(s, doc, s.a)).not.toHaveProperty("matte");
    expect(doc.compositions?.[s.id]?.layerOrder).toEqual([s.a]);
  });

  it("reorders layers and keeps a used composition from being deleted", () => {
    const s = setup();
    const outer = createComposition({ ids: s.ids });
    const nested = createLayer(outer, "comp", { ids: s.ids, props: { compId: s.id } });
    const doc = mustCommit(s.doc, [
      { type: "layer.move", params: { compositionId: s.id, layerIds: [s.a], index: 1 } },
      { type: "composition.add", params: { composition: outer } },
      { type: "layer.add", params: { compositionId: outer.id, layers: [nested] } },
    ]);
    expect(doc.compositions?.[s.id]?.layerOrder).toEqual([s.b, s.a]);
    const r = strictCommit(
      doc,
      [{ type: "composition.remove", params: { compositionId: s.id } }],
      "user",
    );
    expect(r.ok ? null : r.error.code).toBe("IN_USE");
  });

  it("keeps colour and font tokens alive while layers use them", () => {
    const s = setup();
    const key = Object.keys(s.doc.dna.color)[0] as string;
    const doc = mustCommit(s.doc, [s.set(s.a, "props.fill", { v: { token: `color.${key}` } })]);
    const r = strictCommit(
      doc,
      [{ type: "token.delete", params: { path: `color.${key}` } }],
      "user",
    );
    expect(r.ok).toBe(false);
  });

  it("copies layers with new ids and keeps their links among each other", () => {
    const s = setup();
    const doc = mustCommit(s.doc, [s.set(s.a, "parentId", s.b)]);
    const layers = Object.values(doc.compositions?.[s.id]?.layers ?? {});
    const copies = copyLayers(layers, sequentialIds("copy"));
    const [a, b] = [copies.find((l) => l.name === "A"), copies.find((l) => l.name === "B")];
    expect(a?.parentId).toBe(b?.id);
    expect(copies.some((c) => layers.some((l) => l.id === c.id))).toBe(false);
  });
});

describe("contents of a composition", () => {
  it("lists assets, tokens and texts through nested compositions, each once", () => {
    const inner = createComposition({ name: "Inner" });
    const outer = createComposition({ name: "Outer" });
    const title = createLayer(inner, "text", { props: { text: "Hello" } });
    const nested = [1, 2].map(() => createLayer(outer, "comp", { props: { compId: inner.id } }));
    const r = commit(
      createDocument({ name: "T" }),
      [
        { type: "composition.add", params: { composition: inner } },
        { type: "layer.add", params: { compositionId: inner.id, layers: [title] } },
        { type: "composition.add", params: { composition: outer } },
        { type: "layer.add", params: { compositionId: outer.id, layers: nested } },
      ],
      { actor: "user" },
    );
    if (!r.ok) throw new Error(r.error.message);
    const found = compositionContents(r.doc, outer.id);
    expect(found.compositions).toEqual([outer.id, inner.id]);
    expect(found.texts).toEqual([{ compositionId: inner.id, layerId: title.id, text: "Hello" }]);
    expect(found.tokens).toContain("font.display");
    expect(compositionContents(r.doc, "k_missing").compositions).toEqual([]);
  });
});

describe("particles and fluids", () => {
  const withSource = () => {
    const s = setup();
    const shape = { kind: "layer", layerId: s.b, from: "area" };
    const dust = createLayer({ width: 100, height: 100, duration: 5 }, "particles", { ids: s.ids });
    const smoke = createLayer({ width: 100, height: 100, duration: 5 }, "fluid", {
      ids: s.ids,
      props: { sources: [createFluidSource({ layerId: dust.id }, s.ids)] },
    });
    const doc = mustCommit(s.doc, [
      { type: "layer.add", params: { compositionId: s.id, layers: [dust, smoke] } },
      s.set(dust.id, "props.emitter.shape", shape),
    ]);
    return { s: { ...s, doc }, dust: dust.id, smoke: smoke.id };
  };

  it("lets go of a source that is deleted", () => {
    const { s, dust, smoke } = withSource();
    const doc = mustCommit(s.doc, [
      { type: "layer.remove", params: { compositionId: s.id, layerIds: [s.b] } },
    ]);
    const left = layer(s, doc, dust);
    expect(left?.type === "particles" && left.props.emitter.shape).toEqual({ kind: "point" });
    const without = mustCommit(s.doc, [
      { type: "layer.remove", params: { compositionId: s.id, layerIds: [dust] } },
    ]);
    const flow = layer(s, without, smoke);
    expect(flow?.type === "fluid" && flow.props.sources[0]?.layerId).toBeUndefined();
  });

  it("refuses sources that do not exist or give nothing off", () => {
    const { s, dust, smoke } = withSource();
    const from = (layerId: string) => ({ kind: "layer", layerId, from: "edge" });
    expect(refused(s, [s.set(dust, "props.emitter.shape", from("l_missing1"))])).toBe(
      "INVALID_RESULT",
    );
    expect(refused(s, [s.set(dust, "props.emitter.shape", from(dust))])).toBe("INVALID_RESULT");
    expect(refused(s, [s.set(dust, "props.emitter.shape", from(smoke))])).toBe("INVALID_RESULT");
  });

  it("copies layers so that the copies belong together", () => {
    const { s, dust, smoke } = withSource();
    const all = [s.b, dust, smoke].map((id) => layer(s, s.doc, id) as Layer);
    const [text, copy, flow] = copyLayers(all, s.ids);
    expect(copy?.type === "particles" && copy.props.emitter.shape).toMatchObject({
      layerId: text?.id,
    });
    expect(flow?.type === "fluid" && flow.props.sources[0]?.layerId).toBe(copy?.id);
  });
});
