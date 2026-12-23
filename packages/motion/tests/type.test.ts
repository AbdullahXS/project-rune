import {
  commit,
  copyLayers,
  createComposition,
  createDocument,
  createLayer,
  createTextAnimator,
  type Layer,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  type FrameSelector,
  frameAt,
  noise,
  repeatCopies,
  shuffled,
  unitWeights,
} from "../src/index.ts";

const all: FrameSelector = {
  unit: "letter",
  start: 0,
  end: 1,
  offset: 0,
  amount: 1,
  shape: "square",
};

describe("text selectors", () => {
  it("lets units out of the range one after another as the offset grows", () => {
    expect(unitWeights(all, 4)).toEqual([1, 1, 1, 1]);
    expect(unitWeights({ ...all, offset: 0.5 }, 4)).toEqual([0, 0, 1, 1]);
    expect(unitWeights({ ...all, offset: 0.375 }, 4)).toEqual([0, 0.5, 1, 1]);
    expect(unitWeights({ ...all, offset: 1 }, 4)).toEqual([0, 0, 0, 0]);
  });

  it("copes with a start after the end, an empty range and no units", () => {
    expect(unitWeights({ ...all, start: 1, end: 0 }, 2)).toEqual([1, 1]);
    for (const shape of [
      "square",
      "ramp-up",
      "ramp-down",
      "triangle",
      "round",
      "smooth",
    ] as const) {
      const w = unitWeights({ ...all, shape, start: 0.5, end: 0.5 }, 5);
      expect(w.every((x) => x >= 0 && x <= 1)).toBe(true);
      expect(unitWeights({ ...all, shape }, 0)).toEqual([]);
    }
  });

  it("shapes the range evenly", () => {
    const w = unitWeights({ ...all, shape: "triangle" }, 5);
    expect(w[2]).toBe(1);
    expect(w[0]).toBeCloseTo(w[4] as number, 9);
    expect(unitWeights({ ...all, shape: "ramp-up" }, 2)).toEqual([0.25, 0.75]);
  });

  it("shuffles without losing a unit, always the same way", () => {
    expect([...shuffled(50, 3)].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 50 }, (_, i) => i),
    );
    expect(shuffled(50, 3)).toEqual(shuffled(50, 3));
    expect(shuffled(50, 3)).not.toEqual(shuffled(50, 4));
  });

  it("wavers smoothly between -1 and 1", () => {
    const values = Array.from({ length: 1000 }, (_, i) => noise(i / 50, 2, 9));
    expect(Math.max(...values.map(Math.abs))).toBeLessThanOrEqual(1);
    const jumps = values.slice(1).map((v, i) => Math.abs(v - (values[i] as number)));
    expect(Math.max(...jumps)).toBeLessThan(0.1);
  });
});

describe("repeated shapes", () => {
  const step = { copies: 3, offset: 0, position: [10, 0], scale: [0.5, 0.5], rotation: 0, fade: 0 };
  it("adds a step per copy, fades towards the last and lets a new one fade in", () => {
    const copies = repeatCopies(step as never);
    expect(copies.map((c) => c.matrix[4])).toEqual([0, 10, 20]);
    expect(copies.map((c) => c.matrix[0])).toEqual([1, 0.5, 0.25]);
    expect(copies.map((c) => c.opacity)).toEqual([1, 0.5, 0]);
    expect(repeatCopies({ ...step, fade: 1, copies: 2.25 } as never).at(-1)?.opacity).toBe(0.25);
    expect(repeatCopies({ ...step, copies: 0 } as never)).toEqual([]);
  });
  it("leaves out copies that have no finite place", () => {
    expect(repeatCopies({ ...step, scale: [0, 0], offset: -1 } as never)).toHaveLength(2);
  });
});

describe("in a composition", () => {
  it("evaluates animators and operators, and gives copies their own ids", () => {
    const comp = createComposition({ duration: 2 });
    const text = createLayer(comp, "text", {
      props: {
        animators: [
          createTextAnimator({
            opacity: { v: 0 },
            position: { v: [0, 80] },
            selector: {
              offset: {
                v: 0,
                keys: [
                  { t: 0, v: 0 },
                  { t: 1, v: 1 },
                ],
              },
            },
          }),
          createTextAnimator({ off: true }),
        ],
      },
    });
    const shape = createLayer(comp, "shape", {
      props: {
        repeat: {
          copies: { v: 4 },
          offset: { v: 0 },
          position: { v: [50, 0] },
          scale: { v: [1, 1] },
          rotation: { v: 0 },
          fade: { v: 1 },
        },
      },
    });
    const r = commit(
      createDocument({ name: "T" }),
      [
        { type: "composition.add", params: { composition: comp } },
        { type: "layer.add", params: { compositionId: comp.id, layers: [shape, text] } },
      ],
      { actor: "user" },
    );
    if (!r.ok) throw new Error(r.error.message);
    const [a, b] = frameAt(r.doc, r.doc.compositions?.[comp.id] as typeof comp, 0.5).layers;
    expect(a?.content.type === "shape" && a.content.copies).toHaveLength(4);
    expect(b?.content.type === "text" && b.content.animators).toMatchObject([
      { selector: { offset: 0.5 }, position: [0, 80], opacity: 0, scale: [1, 1], fill: null },
    ]);
    const [copy] = copyLayers([text as Layer]);
    expect(copy?.type === "text" && copy.props.animators?.[0]?.id).not.toBe(
      text.props.animators?.[0]?.id,
    );
  });
});
