// @vitest-environment jsdom
import { type Composition, commit, type Operation } from "@rune/document";
import { describe, expect, it } from "vitest";
import { splitLayers, trimLayers } from "../edits.ts";
import { sample } from "../testing.ts";
import {
  addCue,
  type CaptionLayer,
  captionLayer,
  cuesForFile,
  joinCue,
  lookOps,
  moveCue,
  putCues,
  splitCue,
  trimCue,
} from "./captions.ts";
import { rippleDelete, rippleTrim } from "./cut.ts";

const cue = (start: number, end: number, text = "") => ({ start, end, text });

/** Two clips of two seconds and a subtitle layer over both. */
function film(cues = [cue(0.5, 1.5, "One"), cue(1.8, 2.4, "Over the cut"), cue(3, 3.5, "Three")]) {
  const made = sample(["A", "B"]);
  let { doc } = made;
  const run = (ops: Operation[]) => {
    const r = commit(doc, ops, { actor: "user" });
    if (!r.ok) throw new Error(r.error.message);
    doc = r.doc;
  };
  const [a, b] = made.ids as [string, string];
  const now = () => doc.compositions?.[made.compId] as Composition;
  const words = captionLayer(now(), cues);
  run([
    { type: "layer.add", params: { compositionId: made.compId, layers: [words] } },
    ...(
      [
        [a, "end"],
        [b, "start"],
      ] as const
    ).map(([layerId, path]) => ({
      type: "layer.set",
      params: { compositionId: made.compId, layerId, path, value: 2 },
    })),
  ] as Operation[]);
  const layer = (id = words.id) => now().layers[id] as CaptionLayer;
  const put = (c: typeof cues) => run(putCues(now(), layer(), c));
  return { a, b, id: words.id, run, now, layer, put, doc: () => doc };
}
const spans = (l: CaptionLayer) => l.props.cues.map((c) => [c.start, c.end]);

describe("subtitles", () => {
  it("are added where nothing is said", () => {
    const f = film();
    expect(addCue(f.now(), f.layer(), 1)).toBeNull();
    const made = addCue(f.now(), f.layer(), 2.5);
    expect(made?.index).toBe(2);
    expect(made?.cues[2]).toEqual(cue(2.5, 3));
  });

  it("move and trim between their neighbours", () => {
    const f = film();
    f.put(moveCue(f.now(), f.layer(), 0, 9));
    expect(spans(f.layer())[0]).toEqual([0.8, 1.8]);
    f.put(moveCue(f.now(), f.layer(), 0, -9));
    f.put(trimCue(f.now(), f.layer(), 0, "end", 9));
    expect(spans(f.layer())[0]).toEqual([0, 1.8]);
    f.put(trimCue(f.now(), f.layer(), 0, "start", 9));
    expect(spans(f.layer())[0]?.[0]).toBeCloseTo(1.8 - 1 / 30, 5);
  });

  it("split at a gap between words and join again", () => {
    const f = film([cue(0, 2, "Hello there my friend")]);
    f.put(splitCue(f.now(), f.layer(), 0, 1) ?? []);
    expect(f.layer().props.cues).toEqual([cue(0, 1, "Hello there"), cue(1, 2, "my friend")]);
    f.put(joinCue(f.layer(), 0) ?? []);
    expect(f.layer().props.cues).toEqual([cue(0, 2, "Hello there my friend")]);
  });

  it("follow a ripple edit of the pictures below", () => {
    const f = film();
    f.run(rippleTrim(f.doc(), f.now(), f.a, "end", -1).ops);
    expect(spans(f.layer())).toEqual([
      [0.5, 1],
      [1, 1.4],
      [2, 2.5],
    ]);
    const g = film();
    g.run(rippleDelete(g.now(), [g.a]).ops);
    expect(spans(g.layer())).toEqual([
      [0, 0.4],
      [1, 1.5],
    ]);
  });

  it("stay in place when their layer is trimmed or cut in two", () => {
    const f = film();
    f.run(trimLayers(f.now(), [f.id], "start", 1));
    expect(f.layer().props.offset).toBe(1);
    expect(cuesForFile(f.now(), f.layer()).map((c) => c.start)).toEqual([1, 1.8, 3]);
    const { ops, ids } = splitLayers(f.now(), [f.id], 2);
    f.run(ops);
    expect(cuesForFile(f.now(), f.layer())).toHaveLength(2);
    expect(cuesForFile(f.now(), f.layer(ids[0]))).toEqual([
      cue(2, 2.4, "Over the cut"),
      cue(3, 3.5, "Three"),
    ]);
  });

  it("take a look as one step", () => {
    const f = film();
    f.run(lookOps(f.now(), f.layer(), "plate"));
    expect(f.layer().props.plate).toBeDefined();
    expect(f.layer().props.outline).toBeUndefined();
  });
});
