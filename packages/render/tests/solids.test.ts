import type { Vec2 } from "@rune/document";
import { parsePath } from "@rune/graphics";
import { type BufferGeometry, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { extrude } from "../src/scene/solids/extrude.ts";
import {
  area,
  flatten,
  merge,
  type Ring,
  strokeArea,
  subtract,
} from "../src/scene/solids/outline.ts";

const rect = (x: number, y: number, w: number, h: number): Ring => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];
const flip = (x: number, y: number): Vec2 => [x, -y];
const drawn = (d: string) => flatten(parsePath(d), flip);
const total = (rings: Ring[]) => rings.reduce((sum, r) => sum + area(r), 0);

/** Volume and closedness: every edge of a watertight solid is used once in each direction. */
function inspect(g: BufferGeometry) {
  const p = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const index = g.getIndex()?.array ?? [];
  const at = (i: number) => new Vector3().fromBufferAttribute(p, i);
  const key = (v: Vector3) =>
    v
      .toArray()
      .map((x) => Math.round(x * 500))
      .join();
  const edges = new Map<string, number>();
  let volume = 0;
  let wrong = 0;
  for (let i = 0; i < index.length; i += 3) {
    const ids = [index[i], index[i + 1], index[i + 2]] as [number, number, number];
    const [a, b, c] = ids.map(at) as [Vector3, Vector3, Vector3];
    volume += a.dot(b.clone().cross(c)) / 6;
    const face = b.clone().sub(a).cross(c.clone().sub(a));
    if (face.length() > 0.05) {
      const mean = ids.reduce(
        (s, id) => s.add(new Vector3().fromBufferAttribute(n, id)),
        new Vector3(),
      );
      if (face.dot(mean) <= 0) wrong++;
    }
    const keys = [a, b, c].map(key);
    if (new Set(keys).size < 3) continue;
    for (let e = 0; e < 3; e++) {
      const [from, to] = [keys[e], keys[(e + 1) % 3]];
      edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
    }
  }
  let open = 0;
  for (const [edge, count] of edges) {
    const [from, to] = edge.split(">");
    if (edges.get(`${to}>${from}`) !== count) open++;
  }
  const finite = [...p.array, ...n.array].every(Number.isFinite);
  return { volume, open, wrong, finite, size: g.boundingBox?.getSize(new Vector3()).toArray() };
}

describe("outlines", () => {
  it("merge overlapping pieces and keep holes", () => {
    const rings = merge([rect(0, 0, 10, 10), rect(5, 0, 10, 10)]);
    expect(rings).toHaveLength(1);
    expect(total(rings)).toBeCloseTo(150, 3);
    const ring = merge([rect(0, 0, 10, 10), rect(2, 2, 6, 6)], "evenodd");
    expect(ring).toHaveLength(2);
    expect(total(ring)).toBeCloseTo(64, 3);
    expect(total(subtract([rect(0, 0, 10, 10)], [rect(0, 0, 5, 10)]))).toBeCloseTo(50, 3);
  });

  it("turn drawn lines into areas", () => {
    const line = drawn("M0 0L100 0");
    expect(total(strokeArea(line, 10, "butt", "miter"))).toBeCloseTo(1000, 0);
    expect(total(strokeArea(line, 10, "round", "round"))).toBeCloseTo(1000 + Math.PI * 25, 0);
    const box = strokeArea(drawn("M0 0L100 0L100 100L0 100Z"), 10, "butt", "miter");
    expect(box).toHaveLength(2);
    expect(total(box)).toBeCloseTo(110 * 110 - 90 * 90, 0);
  });
});

describe("solids", () => {
  const bevel = { size: 10, profile: "round", segments: 6 } as const;
  const circle = merge(drawn("M0 50A50 50 0 0 0 100 50A50 50 0 0 0 0 50Z").map((f) => f.points));
  const shapes: Record<string, Ring[]> = {
    square: [rect(0, 0, 100, 100)],
    circle,
    frame: merge([rect(0, 0, 100, 100), rect(30, 30, 40, 40)], "evenodd"),
    // A stroke thinner than two bevels, joined to a thick one.
    thin: merge([rect(0, 0, 100, 100), rect(100, 44, 120, 12)]),
    star: merge([
      Array.from({ length: 10 }, (_, i): Vec2 => {
        const r = i % 2 ? 40 : 100;
        return [Math.cos((i * Math.PI) / 5) * r, Math.sin((i * Math.PI) / 5) * r];
      }),
    ]),
    needle: merge([
      [
        [0, 0],
        [200, 4],
        [0, 8],
      ],
    ]),
  };

  it.each(Object.keys(shapes))("%s is closed and faces outward, plain and with bevels", (name) => {
    const rings = shapes[name] as Ring[];
    const plain = inspect(extrude(rings, { depth: 40, unit: 100 }));
    expect(plain).toMatchObject({ open: 0, wrong: 0, finite: true });
    expect(plain.volume / (total(rings) * 40)).toBeCloseTo(1, 3);
    for (const profile of ["round", "chamfer"] as const) {
      const cut = inspect(extrude(rings, { depth: 40, bevel: { ...bevel, profile }, unit: 100 }));
      expect(cut, profile).toMatchObject({ open: 0, wrong: 0, finite: true });
      expect(cut.volume, profile).toBeLessThan(plain.volume);
      expect(cut.volume, profile).toBeGreaterThan(plain.volume * 0.4);
    }
  });

  it("keep their outline with a bevel, and its height within the depth", () => {
    const deep = inspect(extrude([rect(0, 0, 100, 100)], { depth: 8, bevel, unit: 100 }));
    expect(deep.size?.map((v) => Math.round(v * 100) / 100)).toEqual([100, 100, 8]);
    expect(deep).toMatchObject({ open: 0, wrong: 0 });
  });

  it("have exactly the volume of a cut edge", () => {
    const cut = inspect(
      extrude([rect(0, 0, 100, 100)], {
        depth: 40,
        bevel: { size: 10, profile: "chamfer", segments: 1 },
        unit: 100,
      }),
    );
    // Two frustums of 100 to 80 over a height of 10, and 20 of full wall.
    const frustum = (10 / 3) * (10000 + 6400 + 8000);
    expect(cut.volume).toBeCloseTo(200000 + 2 * frustum, 0);
  });

  it("survive nothing, no depth and a bevel of zero", () => {
    expect(inspect(extrude([], { depth: 10, unit: 1 })).volume).toBe(0);
    const sheet = extrude([rect(0, 0, 10, 10)], { depth: 0, bevel, unit: 1 });
    expect(inspect(sheet).finite).toBe(true);
    expect(sheet.getIndex()?.count).toBe(12);
    const zero = { ...bevel, size: 0 };
    expect(
      inspect(extrude([rect(0, 0, 10, 10)], { depth: 10, bevel: zero, unit: 1 })).volume,
    ).toBeCloseTo(1000, 3);
  });
});
