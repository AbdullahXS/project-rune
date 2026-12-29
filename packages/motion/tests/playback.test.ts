import {
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type RuneDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { audioClips, frameAt, sourceRange, sourceSpeed, spansInside } from "../src/index.ts";

const sha = "b".repeat(64);
const film = {
  id: "a_video001",
  kind: "video",
  name: "Clip",
  origin: "upload",
  storage: {
    key: `local/${sha}`,
    bytes: 1000,
    duration: 6,
    sha256: sha,
    mime: "video/mp4",
    width: 1920,
    height: 1080,
    fps: 25,
    hasAudio: true,
  },
};
const comp = createComposition({ duration: 10 });
const outer = createComposition({ duration: 20 });
type Keys = { t: number; v: number; hold?: true }[];
const curve = (keys: Keys) => ({ v: keys[0]?.v ?? 0, keys });
const video = (keys: Keys, props: object = {}, set: object = {}) =>
  createLayer(comp, "video", {
    ...set,
    props: { assetId: film.id, time: curve(keys), ...props },
  } as never) as Layer;

function build(layers: Layer[], outside: Layer[] = []): RuneDocument {
  const r = commit(
    createDocument({ name: "T" }),
    [
      { type: "asset.add", params: { asset: film } },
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
const times = (doc: RuneDocument, at: number[]) =>
  at.map((t) => {
    const content = frameAt(doc, get(doc, comp.id), t).layers[0]?.content;
    return content?.type === "video" ? Math.round(content.time * 1000) / 1000 : null;
  });

/** Normal, frozen from 2 to 4, then backwards at double speed. */
const mixed: Keys = [
  { t: 0, v: 1 },
  { t: 2, v: 3 },
  { t: 4, v: 3 },
  { t: 5, v: 1 },
];

describe("a clip along a curve", () => {
  it("shows the moment the curve names: forwards, still and backwards", () => {
    const doc = build([video(mixed)]);
    expect(times(doc, [0, 1, 2, 3, 4, 4.5, 5, 9])).toEqual([1, 2, 3, 3, 3, 2, 1, 1]);
    const layer = Object.values(get(doc, comp.id).layers)[0] as never;
    expect([1, 3, 4.5, 2, 4].map((t) => Math.round(sourceSpeed(layer, t) * 100) / 100)).toEqual([
      1, 0, -2, 0, -2,
    ]);
    expect(sourceRange(layer, 0, 5)).toEqual([1, 3]);
  });

  it("stays on the last picture of the file, and wraps in a loop", () => {
    const run: Keys = [
      { t: 0, v: 5 },
      { t: 2, v: 7 },
    ];
    expect(times(build([video(run)]), [0.5, 1, 1.5])).toEqual([5.5, 5.96, 5.96]);
    expect(times(build([video(run, { loop: true })]), [0.5, 1.5])).toEqual([5.5, 0.5]);
  });

  it("is heard where the file has sound, along the same curve", () => {
    const doc = build([
      video([
        { t: 0, v: 4 },
        { t: 4, v: 8 },
        { t: 8, v: 4 },
      ]),
    ]);
    const clips = audioClips(doc, get(doc, comp.id));
    expect(clips.map((c) => [c.start, c.end].map((n) => Math.round(n * 1000) / 1000))).toEqual([
      [0, 2],
      [6, 10],
    ]);
    expect(clips[0]?.place?.(1)).toBeCloseTo(5, 9);
    expect(clips[1]?.place?.(7)).toBeCloseTo(5, 9);
    expect(new Set(clips.map((c) => c.id)).size).toBe(2);
  });

  it("cut in two sounds as one", () => {
    const [a, b] = [video(mixed, {}, { end: 1.5 }), video(mixed, {}, { start: 1.5 })];
    const doc = build([a, b]);
    const clips = audioClips(doc, get(doc, comp.id));
    expect(clips.find((c) => c.id === a.id)?.joined?.end).toBe(true);
    expect(clips.find((c) => c.id === b.id)?.joined?.start).toBe(true);
  });

  it("carries the sound inside a composition that runs along a curve", () => {
    const nested = createLayer(outer, "comp", {
      props: {
        compId: comp.id,
        time: curve([
          { t: 0, v: 6 },
          { t: 6, v: 0 },
        ]),
      },
    } as never) as Layer;
    const inside = createLayer(comp, "video", {
      start: 1,
      end: 3,
      props: { assetId: film.id, offset: 2, speed: 2 },
    } as never) as Layer;
    const doc = build([inside], [nested]);
    const clips = audioClips(doc, get(doc, outer.id));
    expect(clips).toHaveLength(1);
    expect(clips[0]?.start).toBeCloseTo(3, 3);
    expect(clips[0]?.end).toBeCloseTo(5, 3);
    // Second 4 of the outer film is second 2 inside, which is second 4 of the file.
    expect(clips[0]?.place?.(4)).toBeCloseTo(4, 9);
  });

  it("finds the parts of a curve inside a range", () => {
    const wave = (t: number) => Math.sin(t);
    const got = spansInside(wave, 0, 2 * Math.PI, 0.5, 2);
    expect(got).toHaveLength(1);
    expect(got[0]?.[0]).toBeCloseTo(Math.PI / 6, 4);
    expect(got[0]?.[1]).toBeCloseTo((5 * Math.PI) / 6, 4);
    expect(spansInside(wave, 0, 1, 5, 6)).toEqual([]);
  });
});
