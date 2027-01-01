import {
  commit,
  createLayer,
  type LayerOf,
  type Operation,
  type RuneDocument,
  sequentialIds,
} from "@rune/document";
import { audioClips, mediaTime } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { setOp, splitLayers, toggleAnimation, trimLayers, writeValue } from "./edits.ts";
import { writeFormula } from "./film/expression.ts";
import { layerProps } from "./properties.ts";
import { sample } from "./testing.ts";
import { waveColumns } from "./Waveform.tsx";

const sha256 = "a".repeat(64);

/** A composition of 4 s with six seconds of sound from 1 s to 3 s, begun 2 s into its file. */
function setup(props: Partial<LayerOf<"audio">["props"]> = {}) {
  const made = sample(["Card"]);
  let doc: RuneDocument = made.doc;
  const comp = () => {
    const c = doc.compositions?.[made.compId];
    if (!c) throw new Error("no composition");
    return c;
  };
  const run = (ops: Operation[]) => {
    const result = commit(doc, ops, { actor: "user" });
    if (!result.ok) throw new Error(result.error.message);
    doc = result.doc;
  };
  const storage = { key: `local/${sha256}`, sha256, bytes: 9, duration: 6, mime: "audio/wav" };
  const asset = { id: "a_sound00001", kind: "audio", name: "Song", origin: "upload", storage };
  const ids = sequentialIds();
  const layer = createLayer(comp(), "audio", {
    ids: (p) => `${ids(p)}snd`,
    start: 1,
    end: 3,
    props: { assetId: asset.id, offset: 2, ...props } as never,
  });
  run([
    { type: "asset.add", params: { asset } },
    { type: "layer.add", params: { compositionId: made.compId, layers: [layer] } },
  ]);
  const get = (id = layer.id) => comp().layers[id] as LayerOf<"audio">;
  /** Seconds of the file heard at `t`, over all layers. */
  const heard = (t: number) =>
    Object.values(comp().layers).flatMap((l) =>
      l.type === "audio" && t >= l.start && t < l.end ? [mediaTime(l, 6, t)] : [],
    );
  return { id: layer.id, comp, run, get, heard, doc: () => doc };
}

describe("cutting footage and sound", () => {
  it("trims without moving what plays", () => {
    const { id, comp, run, get, heard } = setup({ speed: 1.5 });
    const before = heard(2.5);
    run(trimLayers(comp(), [id], "start", 2));
    expect([get().start, get().props.offset]).toEqual([2, 3.5]);
    expect(heard(2.5)).toEqual(before);
    run(trimLayers(comp(), [id], "end", 2.75));
    expect(heard(2.5)).toEqual(before);
  });

  it("uncovers no more than the file has", () => {
    const { id, comp, run, get } = setup({ offset: 0.5 });
    run(trimLayers(comp(), [id], "start", 0));
    expect([get().start, get().props.offset]).toEqual([0.5, 0]);
  });

  it("splits in two that sound like one", () => {
    const { id, comp, run, get, heard, doc } = setup({ fadeIn: 0.2, fadeOut: 0.3 });
    const times = [1, 1.9, 2, 2.1, 2.9];
    const before = times.map(heard);
    const { ops, ids } = splitLayers(comp(), [id], 2);
    run(ops);
    expect(ids).toHaveLength(1);
    expect(times.map(heard)).toEqual(before);
    const [first, second] = [get(), get(ids[0])];
    expect([first.end, second.start, second.end]).toEqual([2, 2, 3]);
    expect([first.props.fadeIn, first.props.fadeOut]).toEqual([0.2, 0]);
    expect([second.props.fadeIn, second.props.fadeOut]).toEqual([0, 0.3]);
    expect(splitLayers(comp(), [id], 0.5).ops).toEqual([]);
    const joined = () =>
      audioClips(doc(), comp())
        .sort((a, b) => a.start - b.start)
        .map((c) => c.joined);
    const [cut, whole] = [
      { start: false, end: true },
      { start: true, end: false },
    ];
    expect(joined()).toEqual([cut, whole]);
    run([setOp(comp(), id, "props.volume", { v: 0.5 })]);
    expect(joined()).toEqual([undefined, undefined]);
  });

  it("splits several, each above its own first half", () => {
    const { comp, run, id } = setup();
    const card = comp().layerOrder.find((l) => l !== id) as string;
    const { ops, ids } = splitLayers(comp(), [card, id], 2);
    run(ops);
    expect(ids).toHaveLength(2);
    const order = comp().layerOrder;
    for (const made of ids) {
      const name = comp().layers[made]?.type;
      expect(comp().layers[order[order.indexOf(made) - 1] as string]?.type).toBe(name);
    }
  });
});

describe("sound in the timeline", () => {
  it("offers its volume, and no place in the picture", () => {
    expect(layerProps(setup().get()).map((p) => p.path)).toEqual(["props.volume", "props.pan"]);
  });

  it("places a sound left or right, and leaves nothing behind once it is back in the middle", () => {
    const { id, comp, run, get } = setup();
    const ref = { layerId: id, path: "props.pan" };
    run(writeValue(comp(), ref, 1, -0.4));
    expect(get().props.pan).toEqual({ v: -0.4 });
    run(writeValue(comp(), ref, 1, 0));
    expect(get().props).not.toHaveProperty("pan");
    // With keys it stays, whatever it is just now.
    run(toggleAnimation(comp(), ref, 1, 0));
    expect(get().props.pan?.keys).toHaveLength(1);
    run(toggleAnimation(comp(), ref, 1, 0));
    expect(get().props).not.toHaveProperty("pan");
    run(writeFormula(comp(), get(), ref.path, "value + 10"));
    expect(get().props.pan).toEqual({ v: 0, expr: "value + 10" });
    run(writeFormula(comp(), get(), ref.path, null));
    expect(get().props).not.toHaveProperty("pan");
  });

  it("draws what is heard: cut, looped and at its volume", () => {
    const { doc, comp } = setup({ volume: { v: 0.5 }, offset: 5, loop: true });
    const [clip] = audioClips(doc(), comp());
    if (!clip) throw new Error("no clip");
    const asked: number[] = [];
    const engine = {
      peakColumns: (_: unknown, from: number) => {
        asked.push(from);
        return Float32Array.from([-1, 1]);
      },
    };
    const wave = waveColumns(engine as never, {} as never, [clip], 6, 0, 2, 8);
    expect([...wave].filter((_, i) => i % 2)).toEqual([0, 0, 0.5, 0.5, 0.5, 0.5, 0, 0]);
    expect(asked).toEqual([5, 5.5, 0, 0.5]);
  });
});
