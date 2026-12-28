import {
  type Composition,
  commit,
  copyLayers,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type Operation,
  sequentialIds,
  type TransitionIn,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  audioClips,
  EASINGS,
  type FrameTransition,
  frameAt,
  transitionSpans,
} from "../src/index.ts";

const sha = "a".repeat(64);
const take = {
  id: "a_video001",
  kind: "video",
  name: "Take",
  origin: "upload",
  storage: {
    key: "take",
    bytes: 1000,
    sha256: sha,
    mime: "video/mp4",
    width: 640,
    height: 360,
    fps: 25,
    duration: 6,
    hasAudio: true,
  },
};

/** Two clips that meet at 4 s, with a transition of 2 s between them. */
function film(set: Partial<TransitionIn> = {}, props: [object, object] = [{}, {}]) {
  const ids = sequentialIds();
  const comp = createComposition({ duration: 10, fps: 25, ids });
  const clip = (name: string, start: number, end: number, p: object) =>
    createLayer(comp, "video", {
      name,
      start,
      end,
      ids,
      props: { assetId: take.id, ...p },
    }) as Layer;
  const a = clip("A", 0, 4, props[0]);
  const b = clip("B", 4, 8, props[1]);
  b.transitionIn = { kind: "dissolve", duration: 2, from: a.id, ...set };
  let doc = createDocument({ name: "T", ids });
  const run = (ops: unknown[]) => {
    const r = commit(doc, ops as Operation[], { actor: "user" });
    if (!r.ok) throw new Error(r.error.message);
    doc = r.doc;
  };
  run([
    { type: "asset.add", params: { asset: take } },
    { type: "composition.add", params: { composition: comp } },
    { type: "layer.add", params: { compositionId: comp.id, layers: [a, b] } },
  ]);
  const now = () => doc.compositions?.[comp.id] as Composition;
  const at = (t: number) => frameAt(doc, now(), t).layers;
  const mix = (t: number) => at(t)[0]?.content as FrameTransition;
  const set2 = (layerId: string, path: string, value?: unknown) =>
    run([{ type: "layer.set", params: { compositionId: comp.id, layerId, path, value } }]);
  return { a, b, run, now, at, mix, set: set2, doc: () => doc, id: comp.id };
}
const video = (l: { content: { type: string } } | null) =>
  (l?.content as { time?: number } | undefined)?.time;

describe("transitions", () => {
  it("draw both clips as one layer while they last", () => {
    const f = film();
    expect(f.at(2.9).map((l) => l.id)).toEqual([f.a.id]);
    expect(f.at(3.5)).toHaveLength(1);
    const { from, to, progress } = f.mix(3.5);
    expect([from?.id, to?.id, progress]).toEqual([f.a.id, f.b.id, 0.25]);
    expect(f.mix(4.5).progress).toBe(0.75);
    expect(f.at(5).map((l) => l.id)).toEqual([f.b.id]);
  });

  it("reach before the cut, after it or both", () => {
    const span = (align: "center" | "start" | "end") => {
      const f = film({ align });
      const [s] = transitionSpans(f.now());
      return [s?.start, s?.end];
    };
    expect([span("center"), span("start"), span("end")]).toEqual([
      [3, 5],
      [4, 6],
      [2, 4],
    ]);
  });

  it("follow their curve", () => {
    const { out, in: into } = EASINGS.strong;
    const f = film({ ease: { out: [...out], in: [...into] } });
    expect(f.mix(3.25).progress).toBeLessThan(0.05);
    expect(f.mix(4).progress).toBeCloseTo(0.5, 5);
  });

  it("use the footage beyond the cut, and hold a picture where there is none", () => {
    const f = film({}, [{ offset: 1.5 }, { offset: 0 }]);
    // The file is 6 s long: A has half a second left, B nothing before its beginning.
    expect(video(f.mix(4.4).from)).toBeCloseTo(5.9, 5);
    expect(video(f.mix(4.9).from)).toBeCloseTo(5.96, 5);
    expect(video(f.mix(3.5).to)).toBe(0);
    expect(video(f.mix(4.5).to)).toBeCloseTo(0.5, 5);
  });

  it("come out of nothing once the clips no longer touch", () => {
    const f = film();
    f.set(f.a.id, "end", 3);
    expect(f.at(3.5)).toEqual([]);
    expect(f.mix(4.5).from).toBeNull();
    expect(f.at(4.5)).toHaveLength(1);
  });

  it("never overlap on a short clip", () => {
    const f = film({ duration: 9 });
    f.set(f.b.id, "transitionOut", { kind: "dip", duration: 9 });
    const spans = transitionSpans(f.now()).map((s) => [s.start, s.end]);
    expect(spans).toEqual([
      [0, 6],
      [6, 8],
    ]);
  });

  it("go with a deleted clip and stay with copies", () => {
    const f = film();
    const [a, b] = copyLayers([f.a, f.b], sequentialIds("copy"));
    expect(b?.transitionIn?.from).toBe(a?.id);
    f.run([{ type: "layer.remove", params: { compositionId: f.id, layerIds: [f.a.id] } }]);
    expect(f.now().layers[f.b.id]?.transitionIn).toBeUndefined();
  });

  it("cross-fade the sound over the same time, as loud as before", () => {
    const f = film({}, [{ offset: 1 }, { offset: 1.5 }]);
    const [a, b] = audioClips(f.doc(), f.now());
    expect([a?.start, a?.end]).toEqual([0, 5]);
    expect([b?.start, b?.offset]).toEqual([3, 0.5]);
    for (const t of [3, 3.5, 4, 4.7]) {
      expect((a?.gain(t) ?? 0) ** 2 + (b?.gain(t) ?? 0) ** 2).toBeCloseTo(1, 6);
    }
    // One file playing on across the cut adds up to itself.
    const g = film({}, [{ offset: 0 }, { offset: 4 }]);
    const [c, d] = audioClips(g.doc(), g.now());
    expect((c?.gain(3.7) ?? 0) + (d?.gain(3.7) ?? 0)).toBeCloseTo(1, 6);
  });
});
