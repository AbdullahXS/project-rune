import {
  commit,
  createComposition,
  createDocument,
  createEffect,
  createLayer,
  type Layer,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { frameAt, unitWeights } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { layerProps } from "../properties.ts";
import { applyPreset, fits, type Preset } from "./apply.ts";
import { BUILTIN_PRESETS } from "./builtin/index.ts";
import { capturePreset } from "./capture.ts";
import type { Target } from "./context.ts";
import { type OwnPreset, PRESET_FILE_LIMIT, parsePreset } from "./format.ts";

type Case = "normal" | "one frame" | "three frames" | "animated" | "parented";
const CASES: Case[] = ["normal", "one frame", "three frames", "animated", "parented"];
type Kind = "text" | "shape";

const FPS = 30;
const box = { x: -200, y: -100, width: 400, height: 200 };

function scene(kind: Kind, variant: Case, seed = sequentialIds()) {
  const ids = seed;
  const base = createDocument({ name: "T", ids });
  const comp = createComposition({ name: "C", duration: 4, fps: FPS, ids });
  const parent = createLayer(comp, "null", {
    ids,
    transform: { rotation: { v: 30 }, scale: { v: [1.5, 1.5] } },
  });
  const length = variant === "one frame" ? 1 / FPS : variant === "three frames" ? 3 / FPS : 4 - 0.5;
  const moving = {
    position: {
      v: [960, 540] as [number, number],
      keys: [
        { t: 0.5, v: [300, 300] as [number, number] },
        { t: 3.5, v: [1500, 700] as [number, number] },
      ],
    },
    scale: {
      v: [1, 1] as [number, number],
      keys: [
        { t: 0.5, v: [1, 1] as [number, number] },
        { t: 3.5, v: [2, 2] as [number, number] },
      ],
    },
    rotation: {
      v: 0,
      keys: [
        { t: 0.5, v: 0 },
        { t: 3.5, v: 90 },
      ],
    },
    opacity: {
      v: 1,
      keys: [
        { t: 0.5, v: 0.4 },
        { t: 3.5, v: 0.9 },
      ],
    },
  };
  const options = {
    ids,
    start: 0.5,
    end: Math.round((0.5 + length) * 1e6) / 1e6,
    ...(variant === "animated" && { transform: moving }),
    ...(variant === "parented" && { parentId: parent.id }),
  };
  const layer = (
    kind === "text"
      ? createLayer(comp, "text", { ...options, props: { text: "Make it move now\nAgain" } })
      : createLayer(comp, "shape", { ...options })
  ) as Layer;
  const made = commit(
    base,
    [
      { type: "composition.add", params: { composition: comp } },
      {
        type: "layer.add",
        params: { compositionId: comp.id, layers: [parent as Layer, layer] },
      },
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(made.error.message);
  return { doc: made.doc, compId: comp.id, layerId: layer.id, ids };
}

const get = (doc: RuneDocument, compId: string, id: string) => {
  const comp = doc.compositions?.[compId];
  const layer = comp?.layers[id];
  if (!comp || !layer) throw new Error("gone");
  return { comp, layer };
};

function run(preset: Preset, s: ReturnType<typeof scene>, time = 0) {
  const { comp, layer } = get(s.doc, s.compId, s.layerId);
  const target: Target = { doc: s.doc, comp, layer, time, box, ids: s.ids };
  const placed = applyPreset(preset, target);
  const made = commit(s.doc, placed.ops, { actor: "user" });
  if (!made.ok) throw new Error(`${preset.name}: ${made.error.message}`);
  return { ...placed, doc: made.doc };
}

const drawn = (doc: RuneDocument, compId: string, id: string, t: number) => {
  const comp = doc.compositions?.[compId];
  return comp && frameAt(doc, comp, t).layers.find((l) => l.id === id);
};

const kindFor = (preset: Preset): Kind => {
  const s = scene("shape", "normal");
  return fits(preset, get(s.doc, s.compId, s.layerId).layer) ? "shape" : "text";
};

/** Added effects and animators change nothing any more, and the layer stands where it did. */
function expectOwnState(
  before: RuneDocument,
  after: RuneDocument,
  s: ReturnType<typeof scene>,
  at?: number,
) {
  const { layer } = get(before, s.compId, s.layerId);
  const t = at ?? Math.round((layer.end - 1 / FPS) * 1e6) / 1e6;
  const was = drawn(before, s.compId, s.layerId, t);
  const now = drawn(after, s.compId, s.layerId, t);
  expect(Boolean(now)).toBe(Boolean(was));
  if (!was || !now) return;
  for (const [i, v] of now.matrix.entries()) expect(v).toBeCloseTo(was.matrix[i] as number, 2);
  expect(now.opacity).toBeCloseTo(was.opacity, 3);
  for (const fx of now.effects) {
    for (const key of ["progress", "radius", "length", "amount"]) {
      if (fx.type !== "directionalBlur" && key === "length") continue;
      if (fx.type === "dissolve" && key !== "progress") continue;
      if (key in fx.params) expect(fx.params[key], `${fx.type}.${key}`).toBeCloseTo(0, 3);
    }
  }
  if (now.content.type === "text") {
    for (const a of now.content.animators) {
      const count = { letter: 19, word: 5, line: 2 }[a.selector.unit];
      for (const w of unitWeights(a.selector, count)) expect(Math.abs(w)).toBeLessThan(1e-3);
    }
  }
  if (now.content.type === "shape" && was.content.type === "shape") {
    expect(now.content.trim?.end ?? 1).toBeCloseTo(was.content.trim?.end ?? 1, 3);
  }
}

describe("built-in presets", () => {
  it("have their own ids and names", () => {
    expect(new Set(BUILTIN_PRESETS.map((p) => p.id)).size).toBe(BUILTIN_PRESETS.length);
    expect(new Set(BUILTIN_PRESETS.map((p) => p.name)).size).toBe(BUILTIN_PRESETS.length);
  });

  describe.each(BUILTIN_PRESETS.map((p) => [p.id, p] as const))("%s", (_, preset) => {
    it.each(CASES)("applies to a layer that is %s", (variant) => {
      const s = scene(kindFor(preset), variant);
      // The playhead at the start, in the middle and at the end of the layer.
      const { layer } = get(s.doc, s.compId, s.layerId);
      for (const time of [0, (layer.start + layer.end) / 2, layer.end]) {
        const result = run(preset, s, time);
        expect(result.ops.length + result.skipped.length).toBeGreaterThan(0);
        const next = get(result.doc, s.compId, s.layerId).layer;
        // Keys that were there are still there, with their values.
        for (const prop of layerProps(layer)) {
          const now = layerProps(next).find((p) => p.path === prop.path);
          for (const key of prop.anim?.keys ?? []) expect(now?.anim?.keys).toContainEqual(key);
        }
        // Every key lies on a frame.
        for (const comp of Object.values(result.doc.compositions ?? {})) {
          for (const l of Object.values(comp.layers)) {
            for (const p of layerProps(l)) {
              for (const k of p.anim?.keys ?? []) {
                expect(Math.abs(k.t * FPS - Math.round(k.t * FPS))).toBeLessThan(1e-3);
              }
            }
          }
        }
        if (preset.kind === "text-in" || preset.kind === "layer-in") {
          expectOwnState(s.doc, result.doc, s);
        }
      }
    });
  });

  it.each(BUILTIN_PRESETS.filter((p) => p.kind.endsWith("-out")).map((p) => [p.id, p] as const))(
    "%s leaves from the layer's own state",
    (_, preset) => {
      const s = scene(kindFor(preset), "normal");
      const result = run(preset, s);
      expectOwnState(s.doc, result.doc, s, 0.5);
      const t = 4 - 1 / FPS;
      expect(drawn(result.doc, s.compId, s.layerId, t)).not.toEqual(
        drawn(s.doc, s.compId, s.layerId, t),
      );
    },
  );

  it("start an entrance at the playhead and end an exit with the layer", () => {
    const s = scene("shape", "normal");
    const rise = BUILTIN_PRESETS.find((p) => p.id === "in-slide-up") as Preset;
    const fall = BUILTIN_PRESETS.find((p) => p.id === "out-slide") as Preset;
    const times = (doc: RuneDocument) =>
      get(doc, s.compId, s.layerId).layer.transform.position.keys?.map((k) => k.t);
    expect(times(run(rise, s, 1).doc)?.[0]).toBe(1);
    expect(times(run(fall, s, 0).doc)?.at(-1)).toBeCloseTo(4 - 1 / FPS, 5);
    // One after the other on the same layer, without a controller.
    const both = run(rise, s, 0);
    const after = run(fall, { ...s, doc: both.doc }, 0);
    expect(Object.keys(after.doc.compositions?.[s.compId]?.layers ?? {})).toHaveLength(2);
    expect(times(after.doc)).toHaveLength(4);
  });

  it("put a movement on a controller when the layer already moves", () => {
    const s = scene("shape", "animated");
    const pop = BUILTIN_PRESETS.find((p) => p.id === "in-pop") as Preset;
    const result = run(pop, s);
    const comp = result.doc.compositions?.[s.compId];
    const layer = comp?.layers[s.layerId];
    const controller = comp?.layers[layer?.parentId ?? ""];
    expect(controller?.type).toBe("null");
    expect(layer?.transform).toEqual(get(s.doc, s.compId, s.layerId).layer.transform);
    expect(result.skipped).toEqual(["Opacity is already animated"]);
  });
});

describe("own presets", () => {
  const made = () => {
    const s = scene("text", "normal");
    const pop = BUILTIN_PRESETS.find((p) => p.id === "text-rise") as Preset;
    const slide = BUILTIN_PRESETS.find((p) => p.id === "in-slide-up") as Preset;
    let doc = run(pop, s, 0).doc;
    doc = run(slide, { ...s, doc }, 0).doc;
    const comp = doc.compositions?.[s.compId];
    const layer = comp?.layers[s.layerId] as Layer;
    const fx = createEffect("glow", { radius: { v: 40 } }, s.ids);
    const withFx = commit(
      doc,
      [
        {
          type: "layer.set",
          params: { compositionId: s.compId, layerId: s.layerId, path: "effects", value: [fx] },
        },
      ],
      { actor: "user" },
    );
    if (!comp || !withFx.ok) throw new Error("setup");
    const now = get(withFx.doc, s.compId, s.layerId);
    const captured = capturePreset(now.comp, now.layer, {
      name: "Mine",
      kind: "text-in",
      take: { animators: true, effects: true, shape: false, keys: true },
      selected: [],
    });
    if (!captured.ok) throw new Error(captured.message);
    return { preset: captured.preset, layer };
  };

  it("survive a file and apply to another layer", () => {
    const { preset } = made();
    const parsed = parsePreset(JSON.stringify(preset));
    expect(parsed).toEqual({ ok: true, preset });
    for (const variant of CASES) {
      const s = scene("text", variant);
      const result = run(preset, s);
      const layer = get(result.doc, s.compId, s.layerId).layer;
      expect(layer.type === "text" && layer.props.animators?.length).toBeGreaterThan(0);
      expect(layer.effects).toHaveLength(1);
      expectOwnState(s.doc, { ...result.doc, ...withoutEffects(result.doc, s) } as RuneDocument, s);
    }
  });

  it("adapts to the frame size", () => {
    const { preset } = made();
    expect(preset.tracks?.find((t) => t.on === "position")?.keys[0]?.v).toEqual([0, 160]);
  });

  const good = () => JSON.parse(JSON.stringify(made().preset)) as OwnPreset & Record<string, never>;
  it.each([
    ["no JSON", () => "{"],
    ["another format", () => JSON.stringify({ ...good(), format: "other" })],
    ["a later version", () => JSON.stringify({ ...good(), version: 2 })],
    ["unknown fields", () => JSON.stringify({ ...good(), script: "alert(1)" })],
    [
      "a prototype key",
      () => JSON.stringify(good()).replace('{"format"', '{"__proto__":{"a":1},"evil":1,"format"'),
    ],
    [
      "an unknown effect",
      () => JSON.stringify({ ...good(), effects: [{ type: "nope", params: {} }] }),
    ],
    [
      "a value out of range",
      () =>
        JSON.stringify({ ...good(), effects: [{ type: "blur", params: { radius: { v: 1e9 } } }] }),
    ],
    [
      "keys out of order",
      () =>
        JSON.stringify({
          ...good(),
          tracks: [
            {
              on: "rotation",
              keys: [
                { t: 1, v: 0 },
                { t: 0, v: 1 },
              ],
            },
          ],
        }),
    ],
    [
      "an endless list of keys",
      () =>
        JSON.stringify({
          ...good(),
          tracks: [{ on: "rotation", keys: Array.from({ length: 600 }, (_, t) => ({ t, v: 0 })) }],
        }),
    ],
    ["a very deep value", () => `${"[".repeat(100_000)}${"]".repeat(100_000)}`],
    ["too large a file", () => " ".repeat(PRESET_FILE_LIMIT + 1)],
  ])("refuses %s", (_, text) => {
    expect(parsePreset(text()).ok).toBe(false);
  });
});

function withoutEffects(doc: RuneDocument, s: ReturnType<typeof scene>) {
  const copy = structuredClone(doc);
  const layer = copy.compositions?.[s.compId]?.layers[s.layerId];
  if (layer) layer.effects = [];
  return { compositions: copy.compositions };
}
