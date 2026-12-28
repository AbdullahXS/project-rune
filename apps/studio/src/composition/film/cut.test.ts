// @vitest-environment jsdom
import {
  type Composition,
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type LayerOf,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  BLOCKED,
  type CutResult,
  closeGap,
  endAtLastClip,
  gapAt,
  rippleDelete,
  rippleTrim,
  roll,
  slide,
  slip,
} from "./cut.ts";

/** Three clips of an hour-long file end to end, a title over the second, and music below all. */
function film() {
  const ids = sequentialIds();
  let doc: RuneDocument = createDocument({ name: "Film", ids });
  const run = (ops: Operation[]) => {
    const made = commit(doc, ops, { actor: "user" });
    if (!made.ok) throw new Error(made.error.message);
    doc = made.doc;
  };
  const storage = { key: "take", mime: "video/mp4", bytes: 10, sha256: "a".repeat(64), fps: 25 };
  run([
    {
      type: "asset.add",
      params: {
        asset: {
          id: "a_footage1",
          kind: "video",
          name: "Take",
          origin: "upload",
          storage: { ...storage, width: 640, height: 360, duration: 20, hasAudio: true },
        },
      },
    } as unknown as Operation,
  ]);
  const comp = createComposition({ duration: 12, fps: 25, ids });
  const video = (name: string, start: number, end: number, offset: number) =>
    createLayer(comp, "video", {
      name,
      start,
      end,
      ids,
      props: { assetId: "a_footage1", offset } as never,
    });
  const title = createLayer(comp, "text", { name: "Title", start: 5, end: 7, ids });
  title.transform.opacity = {
    v: 1,
    keys: [
      { t: 5, v: 0 },
      { t: 6, v: 1 },
    ],
  };
  const music = createLayer(comp, "shape", { name: "Ground", start: 0, end: 12, ids });
  const layers = [music, video("A", 0, 4, 2), video("B", 4, 8, 6), video("C", 8, 12, 1), title];
  run([
    { type: "composition.add", params: { composition: comp } },
    { type: "layer.add", params: { compositionId: comp.id, layers: layers as Layer[] } },
  ]);
  const now = () => doc.compositions?.[comp.id] as Composition;
  const get = (name: string) =>
    Object.values(now().layers).find((l) => l.name === name) as LayerOf<"video">;
  const span = (name: string) => [get(name).start, get(name).end, get(name).props.offset];
  const apply = (r: CutResult) => {
    run(r.ops);
    return r.by;
  };
  return { doc: () => doc, now, get, span, run, apply };
}

describe("ripple", () => {
  it("trims an end and takes along all that follows, keys too", () => {
    const f = film();
    expect(f.apply(rippleTrim(f.doc(), f.now(), f.get("A").id, "end", -1.51))).toBe(-1.52);
    expect(f.span("A")).toEqual([0, 2.48, 2]);
    expect(f.span("B")).toEqual([2.48, 6.48, 6]);
    expect(f.span("C")).toEqual([6.48, 10.48, 1]);
    expect(f.get("Title").start).toBe(3.48);
    expect(f.get("Title").transform.opacity.keys?.map((k) => k.t)).toEqual([3.48, 4.48]);
    expect(f.get("Ground").end).toBe(12);
  });

  it("trims a beginning without moving the clip", () => {
    const f = film();
    expect(f.apply(rippleTrim(f.doc(), f.now(), f.get("B").id, "start", 1))).toBe(1);
    expect(f.span("B")).toEqual([4, 7, 7]);
    expect(f.span("C")).toEqual([7, 11, 1]);
    // Longer again: exactly as before.
    f.apply(rippleTrim(f.doc(), f.now(), f.get("B").id, "start", -1));
    expect(f.span("B")).toEqual([4, 8, 6]);
    expect(f.span("C")).toEqual([8, 12, 1]);
  });

  it("stops at the ends of the file, at one frame and before other clips", () => {
    const f = film();
    const by = (name: string, edge: "start" | "end", d: number) =>
      rippleTrim(f.doc(), f.now(), f.get(name).id, edge, d).by;
    expect(by("A", "start", -9)).toBe(-2);
    expect(by("B", "end", 99)).toBe(10);
    expect(by("C", "end", -99)).toBe(-3.96);
    // Shortening the title may not push C over B.
    expect(by("Title", "end", -1)).toBe(0);
  });

  it("deletes and closes up, or says what is in the way", () => {
    const f = film();
    expect(rippleDelete(f.now(), [f.get("Title").id]).error).toBe(BLOCKED);
    f.run(rippleDelete(f.now(), [f.get("A").id, f.get("B").id, f.get("Title").id]).ops);
    expect(f.span("C")).toEqual([0, 4, 1]);
    expect(Object.keys(f.now().layers)).toHaveLength(2);
    f.run(endAtLastClip(f.now()));
    expect(f.now().duration).toBe(12);
  });

  it("leaves locked layers alone", () => {
    const f = film();
    f.run([
      {
        type: "layer.set",
        params: {
          compositionId: f.now().id,
          layerId: f.get("Title").id,
          path: "locked",
          value: true,
        },
      },
    ]);
    f.apply(rippleTrim(f.doc(), f.now(), f.get("A").id, "end", -1));
    expect(f.get("Title").start).toBe(5);
    expect(f.span("C")).toEqual([7, 11, 1]);
  });
});

describe("gaps", () => {
  it("are found under the playhead and closed", () => {
    const f = film();
    f.run(rippleDelete(f.now(), []).ops);
    f.run([
      {
        type: "layer.remove",
        params: { compositionId: f.now().id, layerIds: [f.get("B").id, f.get("Title").id] },
      },
    ]);
    expect(gapAt(f.now(), 2)).toBeNull();
    expect(gapAt(f.now(), 5)).toEqual({ start: 4, end: 8 });
    f.run(closeGap(f.now(), 5, undefined).ops);
    expect(f.span("C")).toEqual([4, 8, 1]);
    expect(closeGap(f.now(), 5, f.get("C") as Layer).error).toBeTruthy();
  });
});

describe("roll, slip and slide", () => {
  it("rolls a cut from either side", () => {
    const f = film();
    f.apply(roll(f.doc(), f.now(), f.get("A").id, "end", 1));
    expect([f.span("A"), f.span("B")]).toEqual([
      [0, 5, 2],
      [5, 8, 7],
    ]);
    f.apply(roll(f.doc(), f.now(), f.get("B").id, "start", -2));
    expect([f.span("A"), f.span("B")]).toEqual([
      [0, 3, 2],
      [3, 8, 5],
    ]);
    // C begins one second into its file.
    expect(roll(f.doc(), f.now(), f.get("C").id, "start", -3).by).toBe(-1);
  });

  it("slips within the file", () => {
    const f = film();
    expect(f.apply(slip(f.doc(), f.now(), [f.get("B").id], 2))).toBe(2);
    expect(f.span("B")).toEqual([4, 8, 4]);
    expect(slip(f.doc(), f.now(), [f.get("B").id], 99).by).toBe(4);
    expect(slip(f.doc(), f.now(), [f.get("B").id], -99).by).toBe(-12);
  });

  it("slides between neighbours that give way", () => {
    const f = film();
    f.apply(slide(f.doc(), f.now(), [f.get("B").id], 0.4));
    expect(f.span("A")).toEqual([0, 4.4, 2]);
    expect(f.span("B")).toEqual([4.4, 8.4, 6]);
    expect(f.span("C")).toEqual([8.4, 12, 1.4]);
    expect(slide(f.doc(), f.now(), [f.get("B").id], -9).by).toBe(-1.4);
  });
});
