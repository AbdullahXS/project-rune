import {
  commit,
  createLayer,
  type Layer,
  type LayerOf,
  type Operation,
  type RuneDocument,
  sequentialIds,
  type VideoAsset,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { setOp } from "../edits.ts";
import { sample } from "../testing.ts";
import {
  cameras,
  cutAt,
  cuts,
  cutTo,
  makeMulticam,
  placeBySound,
  shiftCamera,
  soundFrom,
  zeroOf,
} from "./multicam.ts";

/** Three recordings of 20, 30 and 10 seconds, at 30 frames a second. */
function film() {
  const made = sample(["Bed"]);
  const ids = sequentialIds();
  const doc = structuredClone(made.doc);
  const lengths = [20, 30, 10];
  const assets = lengths.map((duration, i): VideoAsset => {
    const id = `a_camera00${i}`;
    return {
      id,
      kind: "video",
      name: `Camera ${i + 1}.mp4`,
      storage: {
        key: String(i).repeat(64),
        sha256: String(i).repeat(64),
        mime: "video/mp4",
        bytes: 1000,
        width: 1920,
        height: 1080,
        duration,
        fps: 30,
        hasAudio: true,
      },
      origin: "upload",
    } as VideoAsset;
  });
  for (const a of assets) doc.assets[a.id] = a;
  const comp = () =>
    doc.compositions?.[made.compId] as NonNullable<RuneDocument["compositions"]>[string];
  const layers = assets.map(
    (a, i) =>
      createLayer(comp(), "video", {
        name: `C${i + 1}`,
        ids,
        start: 0,
        end: 4,
        props: { assetId: a.id },
      }) as Layer,
  );
  let at: RuneDocument = doc;
  const run = (ops: Operation[]) => {
    const result = commit(at, ops, { actor: "user" });
    if (!result.ok) throw new Error(result.error.message);
    at = result.doc;
  };
  run([{ type: "layer.add", params: { compositionId: made.compId, layers } }]);
  return {
    doc: () => at,
    comp: () => at.compositions?.[made.compId] as ReturnType<typeof comp>,
    run,
    ids: layers.map((l) => l.id),
    makeId: undefined,
  };
}

/** Every clip of the cut shows the moment of its camera's file that belongs to its place. */
function inSync(f: ReturnType<typeof film>) {
  for (const clip of cuts(f.comp())) {
    const camera = cameras(f.comp()).find((c) => c.props.angle === clip.props.angle);
    expect(clip.start - clip.props.offset).toBeCloseTo(zeroOf(camera as never), 4);
  }
}
const plan = (f: ReturnType<typeof film>) =>
  cuts(f.comp()).map((c) => [c.props.angle, c.start, c.end]);

describe("cameras cut together", () => {
  const made = () => {
    const f = film();
    // The second camera began 3 s before the first, the third 8 s after it.
    f.run(makeMulticam(f.doc(), f.comp(), f.ids, [0, -3, 8], f.makeId).ops);
    return f;
  };

  it("lays the sources out by their sound, out of sight, and one clip of the cut over them", () => {
    const f = made();
    expect(cameras(f.comp()).map((c) => [zeroOf(c), c.end, Boolean(c.hidden)])).toEqual([
      [3, 23, true],
      [0, 30, false],
      [11, 21, true],
    ]);
    expect(f.comp().duration).toBe(30);
    expect(plan(f)).toEqual([[2, 0, 30]]);
    inSync(f);
  });

  it("cuts at the playhead up to the next cut, joins what meets and changes a whole clip", () => {
    const f = made();
    f.run(cutTo(f.comp(), 5, 1, false, f.makeId).ops);
    expect(plan(f)).toEqual([
      [2, 0, 5],
      [1, 5, 23],
      [2, 23, 30],
    ]);
    f.run(cutTo(f.comp(), 12, 3, false, f.makeId).ops);
    expect(plan(f)).toEqual([
      [2, 0, 5],
      [1, 5, 12],
      [3, 12, 21],
      [1, 21, 23],
      [2, 23, 30],
    ]);
    inSync(f);
    // Later: the whole middle clip goes back to camera 1 and the three become one.
    f.run(cutTo(f.comp(), 15, 1, true, f.makeId).ops);
    expect(plan(f)).toEqual([
      [2, 0, 5],
      [1, 5, 23],
      [2, 23, 30],
    ]);
    inSync(f);
    expect(cutAt(f.comp(), 5)?.props.angle).toBe(1);
  });

  it("refuses a camera that was not running then", () => {
    const f = made();
    expect(cutTo(f.comp(), 2, 1).problem).toMatch(/no picture/);
    expect(cutTo(f.comp(), 2, 9).ops).toEqual([]);
    expect(cutTo(f.comp(), 2, 2).ops).toEqual([]);
  });

  it("moves a camera by hand with its clips, and takes the sound from another", () => {
    const f = made();
    f.run(cutTo(f.comp(), 5, 1, false, f.makeId).ops);
    f.run(shiftCamera(f.doc(), f.comp(), 1, 0.5).ops);
    expect(zeroOf(cameras(f.comp())[0] as never)).toBeCloseTo(3.5, 4);
    inSync(f);
    f.run(shiftCamera(f.doc(), f.comp(), 1, -0.5).ops);
    inSync(f);
    f.run(soundFrom(f.comp(), 1).ops);
    expect(cameras(f.comp()).map((c) => Boolean(c.hidden))).toEqual([false, true, true]);
  });

  it("keeps a camera whose sound is switched off, and cuts as before", () => {
    const f = made();
    f.run(cutTo(f.comp(), 5, 1, false, f.makeId).ops);
    f.run(cutTo(f.comp(), 15, 3, false, f.makeId).ops);
    const before = plan(f);
    const heard = cameras(f.comp()).find((c) => !c.hidden)?.id as string;
    f.run([setOp(f.comp(), heard, "props.muted", true)]);
    expect(cameras(f.comp()).map((c) => c.props.angle)).toEqual([1, 2, 3]);
    expect(plan(f)).toEqual(before);
    f.run(cutTo(f.comp(), 10, 2, false, f.makeId).ops);
    expect(plan(f).slice(0, 4)).toEqual([
      [2, 0, 5],
      [1, 5, 10],
      [2, 10, 15],
      [3, 15, 21],
    ]);
    const source = f.comp().layers[heard];
    expect([source?.start, source?.end]).toEqual([0, 30]);
    // Its loudspeaker brings the sound back.
    f.run(soundFrom(f.comp(), 2).ops);
    expect((f.comp().layers[heard] as LayerOf<"video">).props.muted).toBeUndefined();
  });

  it("has one source for each camera, also when a clip of the cut is hidden or unmuted", () => {
    const f = made();
    const id = cuts(f.comp())[0]?.id as string;
    f.run([setOp(f.comp(), id, "props.muted", undefined)]);
    expect(cameras(f.comp()).map((c) => c.props.angle)).toEqual([1, 2, 3]);
    expect(plan(f)).toEqual([[2, 0, 30]]);
    f.run([setOp(f.comp(), id, "hidden", true)]);
    expect(cameras(f.comp()).map((c) => c.props.angle)).toEqual([1, 2, 3]);
    expect(plan(f)).toEqual([]);
  });

  it("takes the sound from the longest clip that has any", () => {
    const f = film();
    const [first, second] = f.ids as [string, string];
    const doc = structuredClone(f.doc());
    const silent = doc.assets[(f.comp().layers[second] as LayerOf<"video">).props.assetId];
    if (silent?.kind === "video") silent.storage.hasAudio = false;
    f.run(makeMulticam(doc, f.comp(), f.ids, [0, 0, 0], f.makeId).ops);
    expect(cameras(f.comp()).map((c) => Boolean(c.hidden))).toEqual([false, true, true]);
    expect(f.comp().layers[first]).toBeDefined();
  });

  it("lines up those that share a sound, and leaves a silent one where it lies", () => {
    const f = film();
    f.run([setOp(f.comp(), f.ids[1] as string, "props.offset", 1)]);
    const clips = f.ids.map((id) => f.comp().layers[id] as LayerOf<"video">);
    // Found against the last one; the first is silent.
    expect(placeBySound(clips, [null, 2.5, 0])).toEqual([0, -1, -3.5]);
    expect(placeBySound(clips, [1, 4, 0])).toEqual([0, 3, -1]);
    expect(placeBySound(clips, [null, null, null])).toEqual([0, -1, 0]);
  });

  it("wants two clips at their own speed", () => {
    const f = film();
    expect(makeMulticam(f.doc(), f.comp(), [f.ids[0] as string], [0]).problem).toBeDefined();
  });
});
