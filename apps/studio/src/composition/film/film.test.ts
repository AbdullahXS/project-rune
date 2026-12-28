import {
  commit,
  copyLayers,
  createLayer,
  type Layer,
  type LayerOf,
  type Operation,
  propertyRange,
  propertyUnit,
  type RuneDocument,
  type VideoAsset,
} from "@rune/document";
import { apply, layerMatrix, setKey } from "@rune/motion";
import { proxySize } from "@rune/render/proxy";
import { describe, expect, it } from "vitest";
import { writeValue } from "../edits.ts";
import { layerProps } from "../properties.ts";
import { sample } from "../testing.ts";
import { bakeFormula, canHaveFormula, starters, writeFormula } from "./expression.ts";
import { type TrackPoint, trackOps, trackTimes } from "./track.ts";

/** Edits a document as the editor does: one step each, refused in words. */
function sessionWith(name: string) {
  const made = sample([name]);
  const steps: RuneDocument[] = [made.doc];
  const doc = () => steps.at(-1) as RuneDocument;
  return {
    doc,
    comp() {
      const comp = doc().compositions?.[made.compId];
      if (!comp) throw new Error("missing");
      return comp;
    },
    run(ops: Operation[]): string | null {
      const result = commit(doc(), ops, { actor: "user" });
      if (!result.ok) return result.error.message;
      steps.push(result.doc);
      return null;
    },
    undo: () => void steps.pop(),
  };
}

describe("formulas in the inspector", () => {
  it("counts in the units the inspector shows, within the range the document allows", () => {
    const s = sessionWith("A");
    const comp = s.comp();
    const text = createLayer(comp, "text", {}) as Layer;
    for (const layer of [Object.values(comp.layers)[0] as Layer, text]) {
      for (const prop of layerProps(layer)) {
        if (!canHaveFormula(layer, prop)) continue;
        expect([prop.path, propertyUnit(prop.path)]).toEqual([prop.path, prop.scale ?? 1]);
        const [low, high] = propertyRange(layer.type, prop.path);
        expect(low, prop.path).toBeLessThanOrEqual(prop.min ?? 0);
        expect(high, prop.path).toBeGreaterThanOrEqual(Math.min(1e6, prop.max ?? 0));
        if (prop.path === "transform.opacity") expect([low, high]).toEqual([0, 1]);
      }
    }
  });

  it("is added, survives a new value, copy and undo, and becomes keyframes", () => {
    const s = sessionWith("A");
    const layer = () => Object.values(s.comp().layers)[0] as Layer;
    const path = "transform.rotation";
    s.run(writeFormula(s.comp(), layer(), path, "time * 90"));
    s.run(writeValue(s.comp(), { layerId: layer().id, path }, 0, 7));
    expect(layer().transform.rotation).toEqual({ v: 7, expr: "time * 90" });
    expect(copyLayers([layer()])[0]?.transform.rotation.expr).toBe("time * 90");
    s.run(bakeFormula(s.doc(), s.comp(), layer(), path));
    const { rotation } = layer().transform;
    expect(rotation.expr).toBeUndefined();
    // A steady turn needs no more than its two ends.
    expect(rotation.keys).toHaveLength(2);
    expect(rotation.keys?.at(-1)?.v).toBeCloseTo((rotation.keys?.at(-1)?.t ?? 0) * 90, 3);
    s.undo();
    expect(layer().transform.rotation.expr).toBe("time * 90");
  });

  it("offers a loop only to what moves", () => {
    const s = sessionWith("A");
    const layer = Object.values(s.comp().layers)[0] as Layer;
    const prop = layerProps(layer).find((p) => p.path === "transform.rotation");
    if (!prop) throw new Error("missing");
    const names = (p: typeof prop) => starters(p, s.comp()).map((x) => x.name);
    expect(names(prop)).not.toContain("Loop");
    expect(names({ ...prop, anim: setKey({ v: 0 }, 1, 5) })).toContain("Loop");
  });
});

describe("tracking", () => {
  const setup = () => {
    const s = sessionWith("Label");
    const sha256 = "a".repeat(64);
    const asset: VideoAsset = {
      id: "a_clip0000000",
      kind: "video",
      name: "Clip",
      origin: "upload",
      storage: {
        key: `local/${sha256}`,
        sha256,
        bytes: 10,
        duration: 2,
        mime: "video/mp4",
        width: 800,
        height: 600,
        fps: 25,
        hasAudio: false,
      },
    };
    const layer = createLayer(s.comp(), "video", {
      name: "Clip",
      props: { assetId: asset.id } as never,
    }) as LayerOf<"video">;
    layer.start = 1;
    layer.end = 3;
    layer.transform.scale = { v: [0.5, 0.5] };
    expect(
      s.run([
        { type: "asset.add", params: { asset } },
        { type: "layer.add", params: { compositionId: s.comp().id, layers: [layer] } },
      ]),
    ).toBeNull();
    const clip = s.comp().layers[layer.id] as LayerOf<"video">;
    const other = Object.values(s.comp().layers).find((l) => l.name === "Label") as Layer;
    const points: TrackPoint[] = [0, 1, 2].map((i) => ({
      t: 1 + i,
      at: [i * 100, i * 20],
      scale: 1 + i,
      rotation: i * 10,
    }));
    return { s, clip, other, points };
  };

  it("goes from the playhead to both ends of the clip and stops where a loop begins again", () => {
    const { s, clip } = setup();
    const { fps } = s.comp();
    const on = trackTimes(s.comp(), clip, 2, 2, 1);
    const back = trackTimes(s.comp(), clip, 2, 2, -1);
    expect(on[0]).toEqual({ t: 2, file: 1 });
    expect(on).toHaveLength(fps);
    expect(back.at(-1)).toEqual({ t: 1, file: 0 });
    const looped = { ...clip, props: { ...clip.props, loop: true } };
    expect(trackTimes(s.comp(), looped, 0.5, 1, 1).at(-1)?.file).toBeLessThan(0.5);
    expect(trackTimes(s.comp(), looped, 0.5, 1, 1).length).toBeLessThanOrEqual(fps / 2 + 1);
  });

  it("gives the path to a new null, a layer that keeps its distance, or the footage", () => {
    const { s, clip, other, points } = setup();
    const { doc } = s;
    const place = (id: string, t: number) =>
      apply(layerMatrix(s.comp(), s.comp().layers[id] as Layer, t), [0, 0]);
    const path = points.map((p) => apply(layerMatrix(s.comp(), clip, p.t), p.at));

    const made = trackOps(doc(), s.comp(), clip, points, 1, "null", true);
    expect(s.run(made?.ops ?? [])).toBeNull();
    points.forEach((p, i) => {
      const [x, y] = place(made?.pick ?? "", p.t);
      expect(Math.hypot(x - (path[i]?.[0] ?? 0), y - (path[i]?.[1] ?? 0))).toBeLessThan(0.01);
    });
    s.undo();

    const before = place(other.id, 1);
    const follow = trackOps(doc(), s.comp(), clip, points, 1, { layerId: other.id }, false);
    expect(s.run(follow?.ops ?? [])).toBeNull();
    expect(place(other.id, 3)[0] - before[0]).toBeCloseTo(
      (path[2]?.[0] ?? 0) - (path[0]?.[0] ?? 0),
    );
    s.undo();

    const steady = trackOps(doc(), s.comp(), clip, points, 1, "steady", false);
    expect(s.run(steady?.ops ?? [])).toBeNull();
    const held = points.map((p) =>
      apply(layerMatrix(s.comp(), s.comp().layers[clip.id] as Layer, p.t), p.at),
    );
    for (const [x, y] of held) {
      expect(Math.hypot(x - (held[0]?.[0] ?? 0), y - (held[0]?.[1] ?? 0))).toBeLessThan(0.01);
    }
  });
});

it("a proxy is even, no larger than its footage, and at most 1280 long", () => {
  expect(proxySize(3840, 2160)).toEqual({ width: 1280, height: 720 });
  expect(proxySize(2160, 3840)).toEqual({ width: 720, height: 1280 });
  expect(proxySize(641, 361)).toEqual({ width: 640, height: 360 });
  expect(proxySize(20000, 1)).toEqual({ width: 1280, height: 2 });
});
