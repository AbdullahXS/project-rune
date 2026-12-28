import { VectorAssetSchema } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  artBoxes,
  boundsOf,
  checkDieline,
  type Dieline,
  dieline,
  dielineAsset,
  dielineOf,
  hiddenLayers,
  KINDS,
  type Kind,
  kindOf,
  lengthOf,
  type Point,
  placeOf,
  sizesOf,
  type Values,
} from "../src/index.ts";
import { flat, pieces, rect, without } from "../src/shape.ts";

const make = (id: string, values?: Values) => dieline(kindOf(id) as Kind, values);
/** Ordinary, thick, small and large ones of every kind. */
const all: [string, Dieline][] = KINDS.flatMap((kind) => [
  [`${kind.id} as offered`, dieline(kind)],
  ...kind.presets.map((p): [string, Dieline] => [`${kind.id} ${p.label}`, dieline(kind, p.values)]),
  ...kind.choices.flatMap((c) =>
    c.options.map(([v]): [string, Dieline] => [
      `${kind.id} ${v}`,
      dieline(kind, { [c.key]: v, board: 2 }),
    ]),
  ),
]);
const far = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(...a.map((v, i) => v - (b[i] ?? 0)));

describe.each(all)("%s", (_, d) => {
  it("edges that meet are equally long and lie on each other when folded", () => {
    for (const { a, b } of d.net.seams) {
      expect(lengthOf(a.edge)).toBeCloseTo(lengthOf(b.edge), 6);
      if (d.net.panels.some((p) => p.roll)) continue;
      const [p, q] = [a, b].map((s) => s.edge.map((point) => placeOf(d, s.panel, point)));
      const straight = Math.max(far(p![0]!, q![0]!), far(p![1]!, q![1]!));
      const turned = Math.max(far(p![0]!, q![1]!), far(p![1]!, q![0]!));
      expect(Math.min(straight, turned)).toBeLessThanOrEqual(d.board + 1e-6);
    }
  });

  it("every crease lies on the edge of both panels it joins", () => {
    for (const p of d.net.panels) {
      if (!p.hinge) continue;
      const parent = d.net.panels.find((q) => q.id === p.parent);
      for (const outline of [p.outline, parent?.outline ?? []]) {
        const sides = pieces(outline).flatMap((s) => (s.arc ? [] : [[s.a, s.b] as const]));
        expect(without(p.hinge, sides)).toEqual([]);
      }
    }
  });

  it("panels do not overlap while flat", () => {
    const inside = (p: Point, ring: Point[]) => {
      let odd = false;
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length] as Point;
        if (
          a[1] > p[1] !== b[1] > p[1] &&
          p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
        ) {
          odd = !odd;
        }
      });
      return odd;
    };
    const rings = d.net.panels.map((p) => flat(p.outline));
    const { x, y, width, height } = d.frame;
    for (let i = 0; i < 60; i++) {
      for (let k = 0; k < 60; k++) {
        // Off the round numbers that creases lie on.
        const p: Point = [x + ((i + 0.4137) / 60) * width, y + ((k + 0.5871) / 60) * height];
        expect(rings.filter((r) => inside(p, r)).length).toBeLessThanOrEqual(1);
      }
    }
  });

  it("the outline with its bleed goes round every panel", () => {
    const net = boundsOf(d.net.panels.flatMap((p) => p.outline));
    expect(d.frame.x).toBeCloseTo(net.x - d.bleed, 1);
    expect(d.frame.y).toBeCloseTo(net.y - d.bleed, 1);
    expect(d.frame.width).toBeCloseTo(net.width + 2 * d.bleed, 1);
    expect(d.frame.height).toBeCloseTo(net.height + 2 * d.bleed, 1);
  });

  it("is a valid drawing at true size with a layer for each kind of line", () => {
    const asset = dielineAsset(d);
    expect(VectorAssetSchema.safeParse(asset).error?.issues).toBeUndefined();
    expect(asset.viewBox[2]).toBeCloseTo(d.frame.width, 2);
    const layers = asset.rootIds.map((id) => asset.nodes[id]);
    expect(layers.at(-1)).toMatchObject({ name: "Cut", spot: "CutContour" });
    expect(new Set(layers.map((l) => l?.spot)).size).toBe(layers.length);
    // The outline is one closed cut.
    const cut = Object.values(asset.nodes).find((v) => v.type === "path" && v.stroke === "#e5007d");
    if (cut?.type !== "path") throw new Error("no cut");
    const holes = d.net.panels.flatMap((p) => p.holes ?? []).length;
    expect(cut.d.match(/M/g)).toHaveLength(1 + holes);
    expect(cut.d.match(/Z/g)).toHaveLength(1 + holes);
    const again = dielineOf(asset.recipe);
    expect(again?.values).toEqual(d.values);
  });
});

describe("sizes", () => {
  it("a closed tuck box measures what was asked for", () => {
    const values = { length: 100, width: 50, height: 150, board: 1 };
    const span = (measure: string) => {
      const d = make("tuck", { ...values, measure });
      const points = ["front", "right", "back"].flatMap((id) => {
        const p = d.net.panels.find((q) => q.id === id);
        return flat(p?.outline ?? []).map((point) => placeOf(d, id, point));
      });
      const [xs, zs] = [points.map((p) => p[0]), points.map((p) => p[2])];
      return [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)];
    };
    // Creases run in the middle of the board: half a thickness of it on either side.
    expect(span("inside").map((v) => Math.round((v - 1) * 1000) / 1000)).toEqual([100, 50]);
    expect(span("outside").map((v) => Math.round((v + 1) * 1000) / 1000)).toEqual([100, 50]);
  });

  it("a wrap label goes round its can exactly once, plus the overlap", () => {
    const d = make("wrap", { diameter: 66, height: 92, glue: 8, board: 0.1, bleed: 0 });
    expect(d.frame.width).toBeCloseTo(Math.PI * 66.1 + 8, 1);
  });

  it("artwork reaches over cut edges and stops at creases", () => {
    const d = make("tray", { bleed: 3 });
    const boxes = new Map(artBoxes(d).map((b) => [b.panel.id, b]));
    const base = boundsOf(d.net.panels[0]!.outline);
    expect(boxes.get("base")).toMatchObject(base);
    const back = boundsOf(d.net.panels[1]!.outline);
    expect(boxes.get("back")).toMatchObject({ y: back.y - 3, height: back.height + 3, x: back.x });
  });

  it("nonsense from a file is brought back into range", () => {
    for (const kind of KINDS) {
      for (const end of ["min", "max"] as const) {
        const raw = Object.fromEntries(sizesOf(kind).map((s) => [s.key, s[end]]));
        const asset = dielineAsset(dieline(kind, raw));
        expect(
          VectorAssetSchema.safeParse(asset).error?.issues,
          `${kind.id} ${end}`,
        ).toBeUndefined();
      }
      const odd = dieline(kind, {
        length: Number.NaN,
        height: -5,
        board: 1e9,
        style: "x",
        more: 1,
      });
      expect(odd.values.board).toBe(8);
      expect(odd.values).not.toHaveProperty("more");
    }
    expect(
      dielineOf({ generator: "truchet", version: 1, seed: 0, settings: {}, colors: ["#000000"] }),
    ).toBeNull();
  });

  it("hidden layers stay hidden", () => {
    const asset = dielineAsset(make("tuck"), new Set(["bleed", "glue"]));
    expect([...hiddenLayers(asset)].sort()).toEqual(["bleed", "glue"]);
  });

  it("says what will not work", () => {
    expect(checkDieline(make("tuck", { width: 5, board: 3 })).join()).toContain("too thick");
    expect(checkDieline(make("mailer", { length: 900, width: 600 })).join()).toContain("B1");
    expect(checkDieline(make("tuck"))).toEqual([]);
    expect(pieces(rect(0, 0, 10, 10, 5)).filter((p) => p.arc)).toHaveLength(4);
  });
});
