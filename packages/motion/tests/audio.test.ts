import {
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type RuneDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { audioClips, frameAt } from "../src/index.ts";

const sha = "a".repeat(64);
const storage = { key: `local/${sha}`, bytes: 1000, duration: 6, sha256: sha };
const assets = [
  {
    id: "a_sound001",
    kind: "audio",
    name: "Song",
    origin: "upload",
    storage: { ...storage, mime: "audio/mpeg" },
  },
  {
    id: "a_video001",
    kind: "video",
    name: "Clip",
    origin: "upload",
    storage: { ...storage, mime: "video/mp4", width: 1920, height: 1080, fps: 25, hasAudio: true },
  },
];
const comp = createComposition({ duration: 10 });
const outer = createComposition({ duration: 10 });

function build(layers: Layer[], outside: Layer[] = []): RuneDocument {
  const r = commit(
    createDocument({ name: "T" }),
    [
      ...assets.map((asset) => ({ type: "asset.add", params: { asset } })),
      { type: "composition.add", params: { composition: comp } },
      { type: "layer.add", params: { compositionId: comp.id, layers } },
      { type: "composition.add", params: { composition: outer } },
      ...(outside.length
        ? [{ type: "layer.add", params: { compositionId: outer.id, layers: outside } }]
        : []),
    ],
    { actor: "user" },
  );
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
}
const get = (doc: RuneDocument, id: string) => doc.compositions?.[id] as typeof comp;
const sound = (set: object = {}, props: object = {}) =>
  createLayer(comp, "audio", { ...set, props: { assetId: "a_sound001", ...props } }) as Layer;

describe("sound", () => {
  it("ends with the file, and goes on when looped", () => {
    const doc = build([sound({ start: 1 }, { offset: 2 }), sound({}, { loop: true, offset: 7 })]);
    const [once, looped] = audioClips(doc, get(doc, comp.id));
    expect(once).toMatchObject({ start: 1, end: 5, offset: 2 });
    expect(looped).toMatchObject({ start: 0, end: 10, offset: 1 });
  });

  it("starts inside the file when the layer begins before the composition", () => {
    const doc = build([sound({ start: -2 }, { speed: 2 })]);
    expect(audioClips(doc, get(doc, comp.id))[0]).toMatchObject({ start: 0, end: 1, offset: 4 });
  });

  it("fades with equal power inside the layer and multiplies with the keys", () => {
    const doc = build([sound({ end: 4 }, { fadeIn: 2, fadeOut: 1, volume: { v: 0.5 } })]);
    const gain = audioClips(doc, get(doc, comp.id))[0]?.gain ?? (() => Number.NaN);
    expect(gain(0)).toBe(0);
    expect(gain(1)).toBeCloseTo(0.5 * Math.SQRT1_2, 9);
    expect(gain(2.5)).toBe(0.5);
    expect(gain(4)).toBeCloseTo(0, 9);
  });

  it("leaves out muted, hidden and silent layers", () => {
    const doc = build([sound({ hidden: true }), sound({}, { muted: true }), sound({}, {})]);
    expect(audioClips(doc, get(doc, comp.id))).toHaveLength(1);
  });

  it("carries sound out of nested compositions, with their speed and cut", () => {
    const nested = createLayer(outer, "comp", {
      start: 3,
      end: 5,
      props: { compId: comp.id, offset: 1, speed: 2 },
    }) as Layer;
    const doc = build([sound({ start: 2 }, { fadeIn: 1 })], [nested]);
    const [clip] = audioClips(doc, get(doc, outer.id));
    // Inside, the sound starts at 2 s: half a second after the nested layer does.
    expect(clip).toMatchObject({ start: 3.5, end: 5, offset: 0, speed: 2 });
    expect(clip?.gain(3.75)).toBeCloseTo(Math.SQRT1_2, 9);
  });
});

describe("footage", () => {
  it("shows the moment inside the file and disappears at its end", () => {
    const clip = createLayer(comp, "video", {
      start: 1,
      props: { assetId: "a_video001", offset: 1, speed: 2 },
    }) as Layer;
    const doc = build([clip]);
    const at = (t: number) => frameAt(doc, get(doc, comp.id), t).layers[0]?.content;
    expect(at(2)).toEqual({ type: "video", assetId: "a_video001", time: 3 });
    expect(at(3.5)).toBeUndefined();
  });

  it("cannot be put on a layer of another kind", () => {
    expect(() => build([sound({}, { assetId: "a_video001" })])).toThrow(/expected audio/);
  });
});
