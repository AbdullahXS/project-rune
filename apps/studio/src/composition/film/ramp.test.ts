import {
  type Composition,
  commit,
  createComposition,
  createDocument,
  createLayer,
  type Layer,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { sourceSpeed, sourceTime } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { moveLayers, splitLayers, trimLayers } from "../edits.ts";
import { type CaptionLayer, captionLayer, cuesForFile } from "./captions.ts";
import { rippleTrim, slip } from "./cut.ts";
import { type Camera, cameras, cutAt, cutTo, makeMulticam } from "./multicam.ts";
import * as ramp from "./ramp.ts";

const FPS = 25;

/** A clip of 4 seconds from second 2 of a file of 20, another after it, and subtitles over both. */
function film() {
  const ids = sequentialIds();
  let doc: RuneDocument = createDocument({ name: "Film", ids });
  const run = (ops: Operation[]) => {
    const made = commit(doc, ops, { actor: "user" });
    if (!made.ok) throw new Error(made.error.message);
    doc = made.doc;
  };
  const storage = { key: "take", mime: "video/mp4", bytes: 10, sha256: "a".repeat(64), fps: FPS };
  const size = { width: 640, height: 360, duration: 20, hasAudio: true };
  run([
    {
      type: "asset.add",
      params: {
        asset: {
          id: "a_footage1",
          kind: "video",
          name: "Take",
          origin: "upload",
          storage: { ...storage, ...size },
        },
      },
    } as unknown as Operation,
  ]);
  const base = createComposition({ duration: 30, fps: FPS, ids });
  const clip = (name: string, start: number, end: number, offset: number) =>
    createLayer(base, "video", {
      name,
      start,
      end,
      ids,
      props: { assetId: "a_footage1", offset } as never,
    });
  const [a, b] = [clip("A", 1, 5, 2), clip("B", 5, 8, 10)];
  const words = captionLayer(base, [
    { start: 1.5, end: 2.5, text: "one" },
    { start: 3.5, end: 4.5, text: "two" },
    { start: 6, end: 7, text: "after" },
  ]);
  run([
    { type: "composition.add", params: { composition: base } },
    { type: "layer.add", params: { compositionId: base.id, layers: [a, b, words] as Layer[] } },
  ]);
  const comp = () => doc.compositions?.[base.id] as Composition;
  const get = <T extends Layer = ramp.RampLayer>(id: string = a.id) => comp().layers[id] as T;
  const apply = (made: ramp.RampResult) => {
    if (made.problem) throw new Error(made.problem);
    run(made.ops);
  };
  return {
    a: a.id,
    b: b.id,
    get,
    comp,
    doc: () => doc,
    run,
    apply,
    speeds: () =>
      ramp
        .speedsOf(get())
        .list.map((s) => [s.length, s.speed].map((n) => Math.round(n * 1000) / 1000)),
    at: (t: number) => Math.round(sourceTime(get(), t) * 1000) / 1000,
    cues: () =>
      cuesForFile(comp(), get<CaptionLayer>(words.id)).map((c) => [
        c.text,
        Math.round(c.start * 1000) / 1000,
        Math.round(c.end * 1000) / 1000,
      ]),
  };
}

describe("speeds of a clip", () => {
  it("freezes a picture and goes on after it; what follows moves", () => {
    const f = film();
    f.apply(ramp.freezeAt(f.doc(), f.comp(), f.get(), 3));
    expect(f.speeds()).toEqual([
      [2, 1],
      [1, 0],
      [2, 1],
    ]);
    expect([1, 3, 3.5, 4, 6].map(f.at)).toEqual([2, 4, 4, 4, 6]);
    expect(f.get().end).toBe(6);
    expect(f.get(f.b).start).toBe(6);
    expect(f.cues()).toEqual([
      ["one", 1.5, 2.5],
      ["two", 4.5, 5.5],
      ["after", 7, 8],
    ]);
    // Without the standstill all is as before.
    f.apply(ramp.setStillLength(f.doc(), f.comp(), f.get(), 1, 3));
    expect(f.get().end).toBe(8);
    f.apply(ramp.removeStretch(f.doc(), f.comp(), f.get(), 1));
    expect(f.speeds()).toEqual([[4, 1]]);
    expect(ramp.isRamped(f.get())).toBe(false);
    expect(f.get().props).toMatchObject({ offset: 2, speed: 1 });
    expect(f.cues().map((c) => c[1])).toEqual([1.5, 3.5, 6]);
  });

  it("gives one part another speed: it keeps its part of the source", () => {
    const f = film();
    f.apply(ramp.splitSpeed(f.doc(), f.comp(), f.get(), 3));
    expect(f.get().end).toBe(5);
    f.apply(ramp.setStretchSpeed(f.doc(), f.comp(), f.get(), 1, 0.5));
    expect(f.speeds()).toEqual([
      [2, 1],
      [4, 0.5],
    ]);
    expect([3, 5, 6.9].map(f.at)).toEqual([4, 5, 5.95]);
    expect(f.get(f.b).start).toBe(7);
    // "two" was over source seconds 4.5 to 5.5 and still is.
    expect(f.cues()[1]).toEqual(["two", 4, 6]);
    f.apply(ramp.resetSpeed(f.doc(), f.comp(), f.get()));
    expect(f.speeds()).toEqual([[4, 1]]);
    expect(f.cues()[1]?.[0]).toBe("two");
  });

  it("runs back over what came before, and goes on from there", () => {
    const f = film();
    f.apply(ramp.splitSpeed(f.doc(), f.comp(), f.get(), 3));
    f.apply(ramp.splitSpeed(f.doc(), f.comp(), f.get(), 4));
    f.apply(ramp.setStretchSpeed(f.doc(), f.comp(), f.get(), 1, -1));
    expect([1, 3, 4, 5].map(f.at)).toEqual([2, 4, 3, 4]);
    expect(f.get().end).toBe(5);
    expect(sourceSpeed(f.get(), 3.5)).toBeCloseTo(-1, 6);
  });

  it("turns the whole clip round and back", () => {
    const f = film();
    f.apply(ramp.reverse(f.doc(), f.comp(), f.get()));
    expect([1, 3, 5].map(f.at)).toEqual([6, 4, 2]);
    expect(f.cues()).toEqual([
      ["two", 1.5, 2.5],
      ["one", 3.5, 4.5],
      ["after", 6, 7],
    ]);
    f.apply(ramp.reverse(f.doc(), f.comp(), f.get()));
    expect(f.get().props).toMatchObject({ offset: 2, speed: 1 });
    expect(f.get().props.time).toBeUndefined();
    expect(f.cues()[0]).toEqual(["one", 1.5, 2.5]);
  });

  it("changes smoothly without going past anything", () => {
    const f = film();
    f.apply(ramp.freezeAt(f.doc(), f.comp(), f.get(), 3));
    f.apply(ramp.setSmooth(f.doc(), f.comp(), f.get(), true));
    expect(ramp.isSmooth(f.get())).toBe(true);
    expect(f.speeds()).toEqual([
      [2, 1],
      [1, 0],
      [2, 1],
    ]);
    let last = 0;
    for (let t = 1; t <= 6; t += 0.02) {
      const now = sourceTime(f.get(), t);
      expect(now).toBeGreaterThanOrEqual(last - 1e-6);
      last = now;
    }
    expect(Math.abs(sourceSpeed(f.get(), 2.99))).toBeLessThan(0.1);
    expect(sourceSpeed(f.get(), 1.01)).toBeCloseTo(1, 1);
    // The words stay where they were said.
    expect(f.at(f.cues()[1]?.[1] as number)).toBeCloseTo(4.5, 2);
  });

  it("stops where the file ends", () => {
    const f = film();
    f.run(trimLayers(f.comp(), [f.b], "start", 7));
    f.apply(ramp.splitSpeed(f.doc(), f.comp(), f.get(), 3));
    // Backwards for four seconds, but only three and a half are there.
    f.apply(ramp.setStretchSpeed(f.doc(), f.comp(), f.get(), 0, 0));
    f.apply(ramp.setStretchSpeed(f.doc(), f.comp(), f.get(), 0, -4));
    expect(f.at(1)).toBe(2);
    expect(Math.min(...[1, 1.25, 1.5, 2, 3].map(f.at))).toBe(0);
  });
});

describe("a clip with speeds in the cut", () => {
  const ramped = () => {
    const f = film();
    f.apply(ramp.freezeAt(f.doc(), f.comp(), f.get(), 3));
    return f;
  };

  it("moves with its curve, and shows the same in two halves", () => {
    const f = ramped();
    f.run(moveLayers(f.comp(), [f.a], -1));
    expect([0, 2, 3, 5].map(f.at)).toEqual([2, 4, 4, 6]);
    const { ops, ids } = splitLayers(f.comp(), [f.a], 2.4);
    f.run(ops);
    const second = f.get(ids[0]);
    expect(f.at(2.2)).toBe(4);
    expect(sourceTime(second, 4)).toBeCloseTo(5, 6);
    expect(second.start).toBe(2.4);
  });

  it("is trimmed and slipped like any other", () => {
    const f = ramped();
    f.run(trimLayers(f.comp(), [f.a], "start", 2));
    expect(f.at(2)).toBe(3);
    f.run(rippleTrim(f.doc(), f.comp(), f.a, "start", 0.4).ops);
    expect(f.get().start).toBe(2);
    expect(f.at(2)).toBeCloseTo(3.4, 6);
    f.run(slip(f.doc(), f.comp(), [f.a], -1).ops);
    expect(f.at(2)).toBeCloseTo(4.4, 6);
  });

  it("made longer at an end goes on at the speed it has there", () => {
    const f = ramped();
    f.run(trimLayers(f.comp(), [f.a], "start", 0.4));
    expect(f.at(0.4)).toBeCloseTo(1.4, 6);
    f.run(trimLayers(f.comp(), [f.a], "end", 7));
    expect(f.at(7)).toBeCloseTo(7, 6);
  });

  it("takes all cameras of a shoot along", () => {
    const f = film();
    const made = makeMulticam(f.doc(), f.comp(), [f.a, f.b], [0, 0.5]);
    if (made.problem) throw new Error(made.problem);
    f.run(made.ops);
    f.run(splitLayers(f.comp(), [cutAt(f.comp(), 3)?.id as string], 6).ops);
    const cut = cutAt(f.comp(), 3) as Camera;
    const [one, two] = cameras(f.comp()) as [Camera, Camera];
    const [before, late] = [sourceTime(two, 2), sourceTime(one, 8)];
    f.apply(ramp.freezeAt(f.doc(), f.comp(), cut, 3));
    const [first, second] = cameras(f.comp()) as [Camera, Camera];
    // Both cameras stand still for the same second, and go on together after the cut.
    expect(sourceTime(second, 2)).toBeCloseTo(before, 5);
    expect(sourceTime(second, 3.8)).toBeCloseTo(sourceTime(second, 3.2), 5);
    expect(sourceTime(first, 9)).toBeCloseTo(late, 5);
    f.run(cutTo(f.comp(), 3.4, 2).ops);
    const now = cutAt(f.comp(), 4.5) as Camera;
    expect(now.props.angle).toBe(2);
    expect(sourceTime(now, 4.5)).toBeCloseTo(sourceTime(second, 4.5), 6);
  });
});
