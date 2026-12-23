import {
  type Animated,
  commit,
  createComposition,
  createDocument,
  createEffect,
  createLayer,
  type Layer,
  type Vec2,
} from "@rune/document";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  apply,
  EASINGS,
  ease,
  easeKeys,
  frameAt,
  frameCount,
  invert,
  layerMatrix,
  mixColor,
  mixPath,
  multiply,
  numberAt,
  parseHex,
  pathData,
  positionAt,
  removeKeys,
  setKey,
  setValue,
  shiftKeys,
  snapToFrame,
  transformMatrix,
} from "../src/index.ts";

const ramp: Animated<number> = {
  v: 5,
  keys: [
    { t: 1, v: 0 },
    { t: 3, v: 100 },
  ],
};
const near = (a: Vec2, b: Vec2, digits = 5) => {
  expect(a[0]).toBeCloseTo(b[0], digits);
  expect(a[1]).toBeCloseTo(b[1], digits);
};

describe("keyframes", () => {
  it("holds the first and last value outside the keys and moves evenly between", () => {
    expect([0, 1, 2, 3, 9].map((t) => numberAt(ramp, t))).toEqual([0, 0, 50, 100, 100]);
    expect(numberAt({ v: 5 }, 2)).toBe(5);
  });

  it("matches the CSS cubic-bezier curve", () => {
    // Reference values of cubic-bezier(0.42, 0, 0.58, 1).
    expect(ease([0.42, 0], [0.58, 1], 0.5)).toBeCloseTo(0.5, 6);
    expect(ease([0.42, 0], [0.58, 1], 0.25)).toBeCloseTo(0.129162, 4);
  });

  it("overshoots when a handle does, and always lands exactly on the keys", () => {
    const { out, in: into } = EASINGS.overshoot;
    const peak = Math.max(...Array.from({ length: 99 }, (_, i) => ease(out, into, (i + 1) / 100)));
    expect(peak).toBeGreaterThan(1.02);
    expect([ease(out, into, 0), ease(out, into, 1)]).toEqual([0, 1]);
  });

  it("never jumps, whatever the handles", () => {
    const x = fc.double({ min: 0, max: 1, noNaN: true });
    fc.assert(
      fc.property(x, x, x, (a, b, at) => {
        const value = ease([a, 0], [b, 1], at);
        expect(value).toBeGreaterThanOrEqual(-1e-6);
        expect(value).toBeLessThanOrEqual(1 + 1e-6);
      }),
    );
  });

  it("keeps a held value until the next key", () => {
    const held = {
      v: 0,
      keys: [
        { t: 0, v: 1, hold: true },
        { t: 1, v: 2 },
      ],
    };
    expect([numberAt(held, 0.99), numberAt(held, 1)]).toEqual([1, 2]);
  });

  it("travels a bent motion path at an even speed", () => {
    const path = {
      v: [0, 0] as Vec2,
      keys: [
        { t: 0, v: [0, 0] as Vec2, pathOut: [0, 300] as Vec2 },
        { t: 1, v: [400, 0] as Vec2, pathIn: [0, 20] as Vec2 },
      ],
    };
    const points = Array.from({ length: 41 }, (_, i) => positionAt(path, i / 40));
    const steps = points.slice(1).map((p, i) => {
      const q = points[i] as Vec2;
      return Math.hypot(p[0] - q[0], p[1] - q[1]);
    });
    expect(Math.max(...points.map((p) => p[1]))).toBeGreaterThan(80);
    expect(Math.max(...steps) / Math.min(...steps)).toBeLessThan(1.1);
  });

  it("mixes colours as light and keeps transparent ends from darkening", () => {
    const middle = mixColor(parseHex("#ff0000"), parseHex("#00ff00"), 0.5);
    expect(middle[0]).toBeCloseTo(0.735, 2);
    const faded = mixColor(parseHex("#ff0000"), [0, 0, 0, 0], 0.5);
    expect(faded[0]).toBeCloseTo(1, 9);
    expect(faded[3]).toBe(0.5);
  });

  it("morphs outlines with different numbers of points without moving their ends", () => {
    const line = { closed: false, points: [{ p: [0, 0] as Vec2 }, { p: [100, 0] as Vec2 }] };
    const zigzag = {
      closed: false,
      points: [0, 1, 2, 3].map((i) => ({ p: [i * 40, i % 2 ? 50 : 0] as Vec2 })),
    };
    expect(mixPath(line, zigzag, 0).points).toHaveLength(4);
    near(mixPath(line, zigzag, 0).points.at(-1)?.p as Vec2, [100, 0]);
    near(mixPath(line, zigzag, 1).points[1]?.p as Vec2, [40, 50]);
    expect(pathData(line)).toBe("M0 0L100 0");
  });
});

describe("editing keys", () => {
  it("adds in order, replaces at the same time and keeps easing", () => {
    const eased = easeKeys(ramp, [1], EASINGS.easy);
    const next = setKey(setKey(eased, 2, 7), 1, 9);
    expect(next.keys?.map((k) => [k.t, k.v])).toEqual([
      [1, 9],
      [2, 7],
      [3, 100],
    ]);
    expect(next.keys?.[0]?.out).toEqual([0.33, 0]);
  });

  it("changes a plain value without creating keys", () => {
    expect(setValue({ v: 1 }, 2, 4)).toEqual({ v: 4 });
    expect(setValue(ramp, 2, 4).keys).toHaveLength(3);
  });

  it("replaces a key that another one is dropped on, and keeps the value of the last key", () => {
    expect(shiftKeys(ramp, [1], 2).keys).toEqual([{ t: 3, v: 0 }]);
    expect(removeKeys(ramp, [1, 3])).toEqual({ v: 0 });
  });

  it("snaps to the frame grid without drifting", () => {
    expect(snapToFrame(0.52, 24)).toBeCloseTo(12 / 24, 6);
    expect(snapToFrame(snapToFrame(1.01, 29.97), 29.97)).toBe(snapToFrame(1.01, 29.97));
    expect(frameCount({ duration: 2.5, fps: 24 })).toBe(60);
  });
});

describe("matrices", () => {
  it("turns and scales around the anchor", () => {
    const m = transformMatrix({
      anchor: [50, 50],
      position: [200, 100],
      scale: [2, 2],
      rotation: 90,
    });
    near(apply(m, [50, 50]), [200, 100]);
    near(apply(m, [60, 50]), [200, 120]);
    near(apply(multiply(invert(m) ?? m, m), [3, 4]), [3, 4]);
    expect(invert([0, 0, 0, 0, 5, 5])).toBeNull();
  });
});

function scene(change: (layers: { a: Layer; b: Layer }) => void = () => {}) {
  const doc = createDocument({ name: "T" });
  const comp = createComposition({ duration: 4, width: 1000, height: 500 });
  const a = createLayer(comp, "shape", { name: "A" }) as Layer;
  const b = createLayer(comp, "shape", { name: "B" }) as Layer;
  change({ a, b });
  const r = commit(
    doc,
    [
      { type: "composition.add", params: { composition: comp } },
      { type: "layer.add", params: { compositionId: comp.id, layers: [a, b] } },
    ],
    { actor: "user" },
  );
  if (!r.ok) throw new Error(r.error.message);
  const stored = r.doc.compositions?.[comp.id];
  if (!stored) throw new Error("missing");
  return { doc: r.doc, comp: stored, a, b, at: (t: number) => frameAt(r.doc, stored, t) };
}

describe("frames", () => {
  it("shows a layer from its start up to its end", () => {
    const s = scene(({ a }) => {
      a.start = 1;
      a.end = 2;
    });
    expect([0.99, 1, 1.99, 2].map((t) => s.at(t).layers.length)).toEqual([1, 2, 2, 1]);
  });

  it("follows the parent's transform but not its opacity", () => {
    const s = scene(({ a, b }) => {
      b.transform = { ...b.transform, position: { v: [100, 0] }, rotation: { v: 90 } };
      b.transform.opacity = { v: 0.2 };
      a.parentId = b.id;
      a.transform.position = { v: [10, 0] };
    });
    near(apply(layerMatrix(s.comp, s.comp.layers[s.a.id] as Layer, 0), [0, 0]), [100, 10]);
    expect(s.at(0).layers[0]?.opacity).toBe(1);
  });

  it("does not draw a matte by itself, and hides the layer while its matte is away", () => {
    const s = scene(({ a, b }) => {
      a.matte = { layerId: b.id, mode: "alpha" };
      b.end = 1;
    });
    expect(s.at(0).layers.map((l) => l.id)).toEqual([s.a.id]);
    expect(s.at(0).layers[0]?.matte?.layer.id).toBe(s.b.id);
    expect(s.at(2).layers).toEqual([]);
  });

  it("shows only solo layers and resolves effects with their defaults", () => {
    const s = scene(({ a }) => {
      a.solo = true;
      a.effects = [{ ...createEffect("glow"), params: { radius: ramp } }];
    });
    const [layer] = s.at(2).layers;
    expect(s.at(2).layers).toHaveLength(1);
    expect(layer?.effects[0]?.params).toMatchObject({
      radius: 50,
      intensity: 1,
      tint: [1, 1, 1, 1],
    });
  });

  it("runs a nested composition on its own time", () => {
    const s = scene();
    const outer = createComposition({ duration: 10 });
    const nested = createLayer(outer, "comp", {
      start: 2,
      props: { compId: s.comp.id, offset: 1, speed: 2 },
    });
    outer.layers[nested.id] = nested;
    outer.layerOrder.push(nested.id);
    const content = frameAt(s.doc, outer, 3).layers[0]?.content;
    expect(content?.type === "comp" && content.frame.time).toBe(3);
    expect(frameAt(s.doc, outer, 4).layers).toEqual([]);
  });
});
