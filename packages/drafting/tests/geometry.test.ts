import { type DraftEntity, sequentialIds } from "@rune/document";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  areaOf,
  type Box,
  BoxTree,
  breakUp,
  crossings,
  cutCorner,
  cutCorners,
  DraftIndex,
  dist,
  type Edit,
  type Entities,
  extend,
  fieldAround,
  join,
  LAYERS,
  nearest,
  type Of,
  offsetPath,
  offsetShape,
  type P,
  type Path,
  piecesOf,
  refused,
  regionArea,
  type Seg,
  Snapper,
  segAt,
  segsOf,
  tangentPoints,
  trim,
} from "../src/index.ts";

const ids = sequentialIds();
const newId = () => ids("e");
const L = "l_outline";
const line = (id: string, a: P, b: P): DraftEntity => ({
  id: `e_${id}0000`,
  layer: L,
  type: "line",
  a: [...a],
  b: [...b],
});
const circle = (id: string, c: P, r: number): DraftEntity => ({
  id: `e_${id}0000`,
  layer: L,
  type: "circle",
  c: [...c],
  r,
});
const poly = (id: string, points: number[][], closed = true): DraftEntity =>
  ({ id: `e_${id}0000`, layer: L, type: "polyline", points, closed }) as DraftEntity;
const world = (...list: DraftEntity[]): Entities => Object.fromEntries(list.map((e) => [e.id, e]));
const index = (all: Entities) => new DraftIndex({ entities: all, layers: [...LAYERS] });
const done = (e: Edit) => {
  if (refused(e)) throw new Error(e.why);
  return e;
};
/** Small pseudo-random numbers, the same in every run. */
const dice = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
  return seed / 2 ** 32;
};

describe("crossings", () => {
  it("stay exact 1000 km from zero", () => {
    for (const o of [0, 1e6, 9e8]) {
      const [h] = crossings(
        { k: "l", a: [o, o], b: [o + 100, o + 100] },
        { k: "l", a: [o, o + 100], b: [o + 100, o] },
      );
      expect(dist(h?.p as P, [o + 50, o + 50])).toBeLessThan(1e-6);
      const hits = crossings(
        { k: "l", a: [o - 10, o + 3], b: [o + 10, o + 3] },
        { k: "a", c: [o, o], r: 5, a0: 0, sweep: Math.PI * 2 },
      );
      expect(hits).toHaveLength(2);
      for (const hit of hits) expect(Math.abs(dist(hit.p, [o, o]) - 5)).toBeLessThan(1e-6);
    }
  });
  it("find one point where a line or circle only touches", () => {
    const c: Seg = { k: "a", c: [0, 0], r: 5, a0: 0, sweep: Math.PI * 2 };
    expect(crossings({ k: "l", a: [-9, 5], b: [9, 5] }, c)).toHaveLength(1);
    expect(crossings(c, { ...c, c: [8, 0], r: 3 })).toHaveLength(1);
    expect(crossings(c, { ...c, c: [2, 0], r: 3 })).toHaveLength(1);
    expect(crossings(c, { ...c, c: [9, 0], r: 3 })).toHaveLength(0);
  });
  it("agree with both shapes for any two circles", () => {
    const n = fc.double({ min: -1000, max: 1000, noNaN: true });
    const r = fc.double({ min: 0.1, max: 1000, noNaN: true });
    fc.assert(
      fc.property(n, n, r, n, n, r, (ax, ay, ar, bx, by, br) => {
        const a: Seg = { k: "a", c: [ax, ay], r: ar, a0: 0, sweep: Math.PI * 2 };
        const b: Seg = { k: "a", c: [bx, by], r: br, a0: 0, sweep: Math.PI * 2 };
        for (const h of crossings(a, b)) {
          // Where circles nearly touch, the point is less certain than its distance.
          expect(Math.abs(dist(h.p, a.c) - ar)).toBeLessThan(2e-6);
          expect(Math.abs(dist(h.p, b.c) - br)).toBeLessThan(2e-6);
        }
      }),
      { seed: 7 },
    );
  });
  it("tangents are square to the radius", () => {
    for (const t of tangentPoints([30, 7], [3, 4], 5)) {
      expect(Math.abs((t[0] - 3) * (t[0] - 30) + (t[1] - 4) * (t[1] - 7))).toBeLessThan(1e-9);
    }
  });
});

describe("the tree", () => {
  it("finds what a plain search finds and looks at a small part", () => {
    const next = dice(3);
    const boxes: Box[] = Array.from({ length: 5000 }, () => {
      const [x, y] = [next() * 1000, next() * 1000];
      return { x0: x, y0: y, x1: x + next() * 10, y1: y + next() * 10 };
    });
    const tree = new BoxTree(boxes);
    for (let i = 0; i < 50; i++) {
      const [x, y] = [next() * 1000, next() * 1000];
      const q = { x0: x, y0: y, x1: x + 20, y1: y + 20 };
      const plain = boxes.flatMap((b, k) =>
        b.x0 <= q.x1 && q.x0 <= b.x1 && b.y0 <= q.y1 && q.y0 <= b.y1 ? [k] : [],
      );
      expect(tree.within(q).sort((a, b) => a - b)).toEqual(plain);
    }
    expect(new BoxTree([]).within({ x0: 0, y0: 0, x1: 1, y1: 1 })).toEqual([]);
  });
});

describe("trim and extend", () => {
  const cross = world(
    line("aa", [0, 0], [100, 0]),
    line("bb", [30, -10], [30, 10]),
    line("cc", [70, -10], [70, 10]),
  );
  it("takes out the part between two crossings", () => {
    const { set } = done(trim(cross, index(cross), "e_aa0000", [50, 1], newId));
    expect(set).toMatchObject([
      { id: "e_aa0000", a: [0, 0], b: [30, 0] },
      { a: [70, 0], b: [100, 0] },
    ]);
  });
  it("takes an end off", () => {
    const { set } = done(trim(cross, index(cross), "e_aa0000", [90, 0], newId));
    expect(set).toMatchObject([{ id: "e_aa0000", a: [0, 0], b: [70, 0] }]);
  });
  it("opens circles and closed outlines", () => {
    const all = world(
      circle("aa", [0, 0], 10),
      line("bb", [-20, 0], [20, 0]),
      poly("cc", [
        [0, 50],
        [20, 50],
        [20, 70],
        [0, 70],
      ]),
      line("dd", [10, 40], [10, 80]),
    );
    expect(done(trim(all, index(all), "e_aa0000", [0, 10], newId)).set).toMatchObject([
      { type: "arc", from: 180, to: 0, r: 10 },
    ]);
    const [open] = done(trim(all, index(all), "e_cc0000", [20, 60], newId)).set;
    expect(open).toMatchObject({
      type: "polyline",
      closed: false,
      points: [
        [10, 70],
        [0, 70],
        [0, 50],
        [10, 50],
      ],
    });
  });
  it("says why when nothing crosses", () => {
    const all = world(line("aa", [0, 0], [1, 0]));
    expect(trim(all, index(all), "e_aa0000", [0, 0], newId)).toEqual({
      why: "Nothing crosses this shape",
    });
  });
  it("lengthens the near end to the first thing in its way", () => {
    const all = world(
      line("aa", [0, 0], [10, 0]),
      line("bb", [30, -5], [30, 5]),
      line("cc", [60, -5], [60, 5]),
      line("dd", [-8, -5], [-8, 5]),
    );
    expect(done(extend(all, index(all), "e_aa0000", [9, 0])).set).toMatchObject([
      { a: [0, 0], b: [30, 0] },
    ]);
    expect(done(extend(all, index(all), "e_aa0000", [1, 0])).set).toMatchObject([
      { a: [-8, 0], b: [10, 0] },
    ]);
  });
  it("lengthens an arc along its circle", () => {
    const all = world(
      { id: "e_aa0000", layer: L, type: "arc", c: [0, 0], r: 10, from: 0, to: 45 },
      line("bb", [0, 5], [0, 15]),
    );
    expect(done(extend(all, index(all), "e_aa0000", [7, 7])).set).toMatchObject([
      { from: 0, to: 90 },
    ]);
  });
});

describe("corners", () => {
  const two = world(line("aa", [0, 0], [100, 0]), line("bb", [0, 0], [0, 80]));
  it("rounds two lines with a touching arc", () => {
    const { set } = done(
      cutCorner(
        two,
        { e: "e_aa0000", at: [50, 0] },
        { e: "e_bb0000", at: [0, 40] },
        { kind: "fillet", r: 12 },
        newId,
      ),
    );
    expect(set).toMatchObject([
      { a: [12, 0], b: [100, 0] },
      { a: [0, 12], b: [0, 80] },
      { type: "arc", c: [12, 12], r: 12, from: 180, to: 270 },
    ]);
  });
  it("brings lines that do not meet to a corner with radius 0", () => {
    const all = world(line("aa", [10, 0], [100, 0]), line("bb", [0, 10], [0, 80]));
    const { set } = done(
      cutCorner(
        all,
        { e: "e_aa0000", at: [50, 0] },
        { e: "e_bb0000", at: [0, 40] },
        { kind: "fillet", r: 0 },
        newId,
      ),
    );
    expect(set).toMatchObject([
      { a: [0, 0], b: [100, 0] },
      { a: [0, 0], b: [0, 80] },
    ]);
  });
  it("refuses a radius that does not fit", () => {
    expect(
      cutCorner(
        two,
        { e: "e_aa0000", at: [50, 0] },
        { e: "e_bb0000", at: [0, 40] },
        { kind: "fillet", r: 90 },
        newId,
      ),
    ).toEqual({ why: "The radius is too large for this corner" });
  });
  it("cuts a corner by two lengths", () => {
    const { set } = done(
      cutCorner(
        two,
        { e: "e_aa0000", at: [50, 0] },
        { e: "e_bb0000", at: [0, 40] },
        { kind: "chamfer", a: 10, b: 20 },
        newId,
      ),
    );
    expect(set).toMatchObject([
      { a: [10, 0] },
      { a: [0, 20] },
      { type: "line", a: [10, 0], b: [0, 20] },
    ]);
  });
  it("rounds every corner of a rectangle; the area says so", () => {
    const [round] = done(
      cutCorners(
        poly("aa", [
          [0, 0],
          [100, 0],
          [100, 60],
          [0, 60],
        ]) as never,
        null,
        { kind: "fillet", r: 10 },
      ),
    ).set;
    expect(areaOf(round as DraftEntity)).toBeCloseTo(6000 - (4 - Math.PI) * 100, 8);
    expect(piecesOf(round)).toHaveLength(8);
  });
  it("touches both shapes for a line and an arc", () => {
    const all = world(line("aa", [-50, 0], [50, 0]), {
      id: "e_bb0000",
      layer: L,
      type: "arc",
      c: [0, 0],
      r: 30,
      from: 0,
      to: 180,
    });
    const { set } = done(
      cutCorner(
        all,
        { e: "e_aa0000", at: [-5, 0] },
        { e: "e_bb0000", at: [0, 30] },
        { kind: "fillet", r: 5 },
        newId,
      ),
    );
    const arc = set.at(-1) as Extract<DraftEntity, { type: "arc" }>;
    expect(arc.c[1]).toBeCloseTo(5, 9);
    expect(Math.abs(Math.hypot(...arc.c) - 25)).toBeLessThan(1e-9);
  });
});

describe("offset", () => {
  const segs = (points: number[][], closed = true): Path => ({
    segs: segsOf(poly("aa", points, closed) as never),
    closed,
  });
  /** Largest error of the distance to the original, over many points of the copy. */
  const error = (from: Path, to: Path[], d: number) =>
    Math.max(
      ...to
        .flatMap((p) => p.segs)
        .flatMap((s) =>
          Array.from({ length: 33 }, (_, i) => {
            const at = segAt(s, i / 32);
            return Math.abs(Math.min(...from.segs.map((o) => nearest(o, at).d)) - d);
          }),
        ),
    );
  it("keeps corners sharp or rounds them", () => {
    const box = segs([
      [0, 0],
      [100, 0],
      [100, 60],
      [0, 60],
    ]);
    const [sharp] = offsetPath(box, -10);
    expect(sharp?.segs).toHaveLength(4);
    expect(
      areaOf(
        poly(
          "aa",
          (sharp as Path).segs.map((s) => [...segAt(s, 0)]),
        ),
      ),
    ).toBeCloseTo(120 * 80, 9);
    expect(offsetPath(box, -10, "round")[0]?.segs).toHaveLength(8);
    expect(offsetPath(box, 10)[0]?.segs).toHaveLength(4);
    expect(offsetPath(box, 31)).toHaveLength(0);
  });
  it("falls apart where a waist is too narrow", () => {
    const bone = segs([
      [0, 0],
      [40, 0],
      [40, 15],
      [60, 15],
      [60, 0],
      [100, 0],
      [100, 40],
      [60, 40],
      [60, 25],
      [40, 25],
      [40, 40],
      [0, 40],
    ]);
    const inner = offsetPath(bone, 7);
    expect(inner).toHaveLength(2);
    expect(error(bone, inner, 7)).toBeLessThan(1e-9);
  });
  it("is exact for hundreds of random outlines with arcs", () => {
    const next = dice(11);
    let worst = 0;
    let copies = 0;
    for (let n = 0; n < 200; n++) {
      const count = 5 + Math.floor(next() * 12);
      const points = Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2;
        const r = 40 + next() * 60;
        return [Math.cos(a) * r, Math.sin(a) * r, next() < 0.4 ? next() * 0.6 - 0.3 : 0];
      });
      const path = segs(points);
      for (const d of [-12, 4, 12]) {
        const out = offsetPath(path, d, "round");
        copies += out.length;
        for (const p of out) expect(p.closed).toBe(true);
        if (out.length) worst = Math.max(worst, error(path, out, Math.abs(d)));
      }
    }
    expect(copies).toBeGreaterThan(500);
    expect(worst).toBeLessThan(1e-7);
  });
  it("gives the same copy 400 km from zero", () => {
    const next = dice(23);
    for (let n = 0; n < 60; n++) {
      const at = (o: number) =>
        Array.from({ length: 9 }, (_, i) => {
          const a = (i / 9) * Math.PI * 2;
          const r = 60 + ((n * 7 + i * 13) % 40);
          // Quarters of a millimetre are stored exactly at both places.
          const q = (v: number) => Math.round(v * 4) / 4;
          return [q(Math.cos(a) * r) + o, q(Math.sin(a) * r) - o, i % 3 === 0 ? 0.25 : 0];
        });
      const by = next() * 12;
      const [here, there] = [0, 4e8].map((o) =>
        done(offsetShape(poly("aa", at(o)), by, [o + 500, -o], newId)).set.map(areaOf),
      ) as [number[], number[]];
      expect(there).toHaveLength(here.length);
      for (const [i, v] of here.entries()) {
        expect(Math.abs((there[i] as number) - (v as number))).toBeLessThan(1e-3);
      }
    }
  });
  it("goes to the side that was pointed at", () => {
    const box = poly("aa", [
      [0, 0],
      [100, 0],
      [100, 60],
      [0, 60],
    ]);
    expect(areaOf(done(offsetShape(box, 5, [50, 50], newId)).set[0] as DraftEntity)).toBeCloseTo(
      90 * 50,
    );
    expect(areaOf(done(offsetShape(box, 5, [50, 90], newId)).set[0] as DraftEntity)).toBeCloseTo(
      110 * 70,
    );
    const wall = poly(
      "bb",
      [
        [0, 0],
        [50, 0],
        [50, 50],
      ],
      false,
    );
    expect(done(offsetShape(wall, 5, [40, 10], newId)).set[0]).toMatchObject({
      points: [
        [0, 5],
        [45, 5],
        [45, 50],
      ],
    });
    const outer = done(offsetShape(wall, 5, [60, -10], newId)).set[0] as Of<"polyline">;
    [
      [0, -5],
      [55, -5],
      [55, 50],
    ].forEach((p, i) => {
      expect(dist(outer.points[i] as unknown as P, p as unknown as P)).toBeLessThan(1e-12);
    });
  });
});

describe("join and break up", () => {
  it("makes one outline of lines in any order and direction, and back", () => {
    const all = world(
      line("aa", [0, 0], [10, 0]),
      line("bb", [10, 10], [10, 0]),
      line("cc", [0, 0], [10, 10]),
    );
    const { set, remove } = done(join(all, Object.keys(all)));
    expect(set).toMatchObject([{ id: "e_aa0000", closed: true }]);
    expect(remove).toHaveLength(2);
    expect(areaOf(set[0] as DraftEntity)).toBe(50);
    expect(done(breakUp(set[0], newId)).set).toHaveLength(3);
  });
});

describe("fields", () => {
  const room = world(
    line("aa", [-10, 0], [110, 0]),
    line("bb", [100, -10], [100, 90]),
    line("cc", [110, 80], [-10, 80]),
    line("dd", [0, 90], [0, -10]),
    circle("ee", [30, 30], 10),
    poly("ff", [
      [60, 40],
      [80, 40],
      [80, 60],
      [60, 60],
    ]),
    circle("gg", [70, 50], 2),
  );
  it("are found between lines that go on past the corners, less their islands", () => {
    const field = fieldAround(Object.values(room), [10, 10]);
    expect(regionArea(field?.region ?? [])).toBeCloseTo(8000 - Math.PI * 100 - 400, 6);
    expect(field?.of).not.toContain("e_gg0000");
    expect(regionArea(fieldAround(Object.values(room), [65, 45])?.region ?? [])).toBeCloseTo(
      400 - Math.PI * 4,
      6,
    );
    expect(regionArea(fieldAround(Object.values(room), [30, 30])?.region ?? [])).toBeCloseTo(
      Math.PI * 100,
      6,
    );
  });
  it("need a closed outline", () => {
    expect(fieldAround(Object.values(room), [200, 200])).toBeNull();
    const { e_cc0000: _, ...open } = room;
    expect(fieldAround(Object.values(open), [10, 10])).toBeNull();
  });
});

describe("snapping", () => {
  const all = world(
    line("aa", [0, 0], [100, 0]),
    line("bb", [50, -40], [50, 60]),
    circle("cc", [200, 0], 30),
  );
  const snapper = new Snapper({ entities: all, layers: [...LAYERS] });
  it.each([
    [[99, 1], "end", [100, 0]],
    [[51, 1], "crossing", [50, 0]],
    [[50.5, 11], "mid", [50, 10]],
    [[201, 1], "centre", [200, 0]],
    [[200, 31], "quarter", [200, 30]],
    [[20, 2], "on", [20, 0]],
  ] as [P, string, P][])("near %j is the %s", (p, kind, to) => {
    const s = snapper.snap(p, { reach: 3 });
    expect(s?.kind).toBe(kind);
    expect(dist(s?.p as P, to)).toBeLessThan(1e-9);
  });
  it("finds tangents and perpendiculars from the last point", () => {
    const t = snapper.snap([206, -29], { reach: 4, from: [100, -50] });
    expect(t?.kind).toBe("tangent");
    const p = snapper.snap([20.5, 0.5], { reach: 3, from: [20, 40] });
    expect(p).toMatchObject({ kind: "perpendicular", p: [20, 0] });
  });
  it("falls back to the grid and leaves moving shapes out", () => {
    expect(snapper.snap([12, 27], { reach: 3, grid: 5 })).toMatchObject({
      kind: "grid",
      p: [10, 25],
    });
    expect(snapper.snap([99, 1], { reach: 3, without: new Set(["e_aa0000"]) })).toBeNull();
  });
  it("looks at a few dozen of 20 000 lines", () => {
    const next = dice(5);
    const many = world(
      ...Array.from({ length: 20_000 }, (_, i) => {
        const p: P = [next() * 1e5, next() * 1e5];
        return line(`n${i}x`, p, [p[0] + next() * 500, p[1] + next() * 500]);
      }),
    );
    const big = new Snapper({ entities: many, layers: [...LAYERS] });
    let looked = 0;
    const near = big.index.near.bind(big.index);
    big.index.near = (b: Box) => {
      const out = near(b);
      looked += out.length;
      return out;
    };
    for (let i = 0; i < 100; i++) big.snap([next() * 1e5, next() * 1e5], { reach: 50 });
    expect(looked / 100).toBeLessThan(40);
  });
});
