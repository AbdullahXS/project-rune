import {
  commit,
  createDocument,
  type DraftEntity,
  type Drafting,
  sequentialIds,
  type VectorAsset,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  applied,
  artOf,
  Book,
  blankDrafting,
  cutCorners,
  DraftIndex,
  type Edit,
  type Entities,
  letter,
  movedEntity,
  type P,
  paperSize,
  pictureOf,
  refused,
  settle,
  trim,
  unknownLetters,
  without,
} from "../src/index.ts";

const ids = sequentialIds();
const newId = () => ids("e");
const base = { layer: "l_outline" };
const drawing = (...list: DraftEntity[]): Drafting => ({
  ...blankDrafting("mm"),
  scale: 10,
  entities: Object.fromEntries(list.map((e) => [e.id, e])),
});
const box = (w: number, h: number): DraftEntity => ({
  ...base,
  id: "e_box000",
  type: "polyline",
  closed: true,
  points: [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ],
});
const width: DraftEntity = {
  ...base,
  id: "e_width0",
  type: "dimension",
  kind: "linear",
  angle: 0,
  from: { e: "e_box000", v: 0 },
  to: { e: "e_box000", v: 1 },
  off: -50,
};
const says = (d: Drafting, id: string) => pictureOf(d, d.entities[id] as DraftEntity).label;
const after = (d: Drafting, c: Edit): Drafting => {
  if (refused(c)) throw new Error(c.why);
  return { ...d, entities: applied(d.entities, settle(d, c)) };
};

describe("dimensions", () => {
  it("say the new length when the shape changes", () => {
    const d = drawing(box(1000, 600), width);
    expect(says(d, "e_width0")).toBe("1000");
    expect(
      says({ ...d, entities: { ...d.entities, e_box000: box(1250.5, 600) } }, "e_width0"),
    ).toBe("1250.5");
    expect(says({ ...d, unit: "ft", precision: 4 }, "e_width0")).toBe("3'-3 3/8\"");
  });
  it("keep measuring to the corner after it is rounded", () => {
    const d = drawing(box(1000, 600), width);
    const round = after(
      d,
      cutCorners(d.entities.e_box000 as never, null, { kind: "fillet", r: 100 }),
    );
    expect(says(round, "e_width0")).toBe("1000");
    expect(round.entities.e_width0).toMatchObject({ from: { x: expect.anything() } });
  });
  it("follow a line that is trimmed", () => {
    const line = (id: string, a: [number, number], b: [number, number]): DraftEntity => ({
      ...base,
      id,
      type: "line",
      a,
      b,
    });
    const d = drawing(line("e_long00", [0, 0], [100, 0]), line("e_cut000", [60, -9], [60, 9]), {
      ...width,
      from: { e: "e_long00", at: "a" },
      to: { e: "e_long00", at: "b" },
    } as DraftEntity);
    const index = new DraftIndex(d);
    const short = after(d, trim(d.entities, index, "e_long00", [90, 0], newId));
    expect(says(short, "e_width0")).toBe("60");
  });
  it("cover angles, radii, areas and lengths", () => {
    const circle: DraftEntity = { ...base, id: "e_ring00", type: "circle", c: [0, 0], r: 125 };
    const d = drawing(
      box(1000, 600),
      circle,
      {
        ...base,
        id: "e_angle0",
        type: "angle",
        corner: { e: "e_box000", v: 0 },
        from: { e: "e_box000", v: 1 },
        to: { e: "e_box000", v: 3 },
        off: 80,
      },
      {
        ...base,
        id: "e_radius",
        type: "radius",
        of: { e: "e_ring00" },
        across: false,
        turn: 30,
        off: 200,
      },
      {
        ...base,
        id: "e_across",
        type: "radius",
        of: { e: "e_ring00" },
        across: true,
        turn: 30,
        off: 20,
        text: "4 × <> H7",
      },
      { ...base, id: "e_area00", type: "reading", kind: "area", of: ["e_box000"], by: [0, 0] },
      { ...base, id: "e_round0", type: "reading", kind: "length", of: ["e_box000"], by: [0, -20] },
    );
    expect(says(d, "e_angle0")).toBe("90°");
    expect(says(d, "e_radius")).toBe("R125");
    expect(says(d, "e_across")).toBe("4 × ⌀250 H7");
    expect(says(d, "e_area00")).toBe("6000 cm²");
    expect(says(d, "e_round0")).toBe("3200 mm");
  });
  it("go with the shape they were made for", () => {
    const d = drawing(box(1000, 600), width);
    expect(without(d.entities, ["e_box000"]).remove.sort()).toEqual(["e_box000", "e_width0"]);
  });
  it("mirror to the other side", () => {
    const flipped = { ...box(10, 5) };
    const m = { about: [0, 0] as P, mirror: 90 };
    const all: Entities = { e_box000: movedEntity(flipped, m), e_width0: movedEntity(width, m) };
    const d = { ...drawing(), entities: all };
    expect(says(d, "e_width0")).toBe("10");
    expect(movedEntity(movedEntity(flipped, m), m)).toEqual(flipped);
  });
});

describe("hatches", () => {
  it("fill the area but not the hole", () => {
    const d = drawing(
      box(1000, 600),
      { ...base, id: "e_hole00", type: "circle", c: [500, 300], r: 100 },
      {
        ...base,
        id: "e_hatch0",
        type: "hatch",
        of: ["e_box000", "e_hole00"],
        pattern: "lines",
        spacing: 2,
        angle: 0,
      },
    );
    const pic = pictureOf(d, d.entities.e_hatch0 as DraftEntity);
    expect(pic.value).toBeCloseTo(600000 - Math.PI * 10000, 5);
    const [mark] = pic.marks;
    if (mark?.k !== "stroke") throw new Error("no lines");
    const length = mark.paths.reduce((sum, p) => {
      const s = p.segs[0] as { a: P; b: P };
      return sum + Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]);
    }, 0);
    // Lines 20 mm apart are as long together as the area divided by 20.
    expect(Math.abs((length * 20) / (pic.value as number) - 1)).toBeLessThan(0.01);
  });
  it.each(["double", "cross", "brick", "concrete", "insulation", "earth", "dots"] as const)(
    "%s stays inside",
    (pattern) => {
      const d = drawing(box(300, 200), {
        ...base,
        id: "e_hatch0",
        type: "hatch",
        of: ["e_box000"],
        pattern,
        spacing: 3,
        angle: 20,
      });
      const [mark] = pictureOf(d, d.entities.e_hatch0 as DraftEntity).marks;
      if (mark?.k !== "stroke") throw new Error("no lines");
      expect(mark.paths.length).toBeGreaterThan(10);
      for (const p of mark.paths) {
        for (const [x, y] of p.segs.flatMap((s) => (s.k === "l" ? [s.a, s.b] : []))) {
          expect(x > -1e-6 && x < 300 + 1e-6 && y > -1e-6 && y < 200 + 1e-6).toBe(true);
        }
      }
    },
  );
});

describe("lettering", () => {
  it("knows accents and names what it cannot draw", () => {
    expect(unknownLetters("Küche 12,5 m² ⌀8 ±0.1 45° Größe Çà")).toEqual([]);
    expect(unknownLetters("План 図")).toHaveLength(5);
    expect(letter("ii").width).toBeLessThan(letter("WW").width / 4);
  });
});

describe("artwork", () => {
  const asset = (d: Drafting): VectorAsset => {
    const art = artOf(new Book(d), null, {});
    return {
      id: "a_drawing00",
      kind: "vector",
      name: "Plan",
      viewBox: art.viewBox,
      nodes: Object.fromEntries(art.set.map((n) => [n.id, n])),
      rootIds: art.rootIds,
      origin: "generated",
      drafting: d,
    };
  };
  it("is as large on paper as its scale says", () => {
    const { width: w, height: h } = paperSize(asset(drawing(box(1000, 600))).viewBox);
    // 1000 × 600 mm at 1:10, with the line's own width and a hair of room.
    expect(w).toBeGreaterThan(100);
    expect(w).toBeLessThan(101.2);
    expect(h).toBeLessThan(61.2);
  });
  it("changes only what an edit touches, and the operation keeps it valid through undo", () => {
    const many = Array.from(
      { length: 600 },
      (_, i): DraftEntity => ({
        ...base,
        id: `e_line${String(i).padStart(4, "0")}`,
        type: "line",
        a: [i, 0],
        b: [i, 50],
      }),
    );
    const d = drawing(box(1000, 600), width, ...many);
    const doc = createDocument({ name: "Test", ids: sequentialIds("doc") });
    const first = commit(doc, [{ type: "asset.add", params: { asset: asset(d) } }], {
      actor: "user",
    });
    if (!first.ok) throw new Error(first.error.message);
    const had = first.doc.assets.a_drawing00 as VectorAsset;

    const book = new Book(d);
    const moved = box(1200, 600);
    const next = { ...d, entities: { ...d.entities, e_box000: moved } };
    const changed = book.update(next);
    expect([...changed].sort()).toEqual(["e_box000", "e_width0"]);
    const art = artOf(book, changed, had.nodes, d);
    expect(art.set.length).toBeLessThan(Object.keys(had.nodes).length / 2);
    const second = commit(
      first.doc,
      [
        {
          type: "drafting.update",
          params: { assetId: "a_drawing00", set: [moved], remove: [], art },
        },
      ],
      { actor: "user" },
    );
    if (!second.ok) throw new Error(second.error.message);
    const got = second.doc.assets.a_drawing00 as VectorAsset;
    // Exactly what drawing it anew gives.
    const anew = asset(next);
    expect(got.nodes).toEqual(anew.nodes);
    expect(got.rootIds).toEqual(anew.rootIds);
    expect(got.viewBox).toEqual(anew.viewBox);
  });
  it("splits paths that would be too long to store", () => {
    const d = drawing(box(60000, 60000), {
      ...base,
      id: "e_hatch0",
      type: "hatch",
      of: ["e_box000"],
      pattern: "dots",
      spacing: 1,
      angle: 0,
    });
    for (const n of Object.values(asset(d).nodes))
      if (n.type === "path") expect(n.d.length).toBeLessThan(200_000);
  });
});
