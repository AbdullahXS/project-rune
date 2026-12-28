import type { DraftEntity, DraftRule } from "@rune/document";
import { describe, expect, it } from "vitest";
import {
  applied,
  cross,
  dist,
  dot,
  type Entities,
  kept,
  nearest,
  type Of,
  type P,
  type RuleKind,
  sub,
  withRule,
} from "../src/index.ts";

const l = { layer: "l_a" };
const line = (n: string, a: [number, number], b: [number, number]): Of<"line"> => ({
  ...l,
  id: `e_line0${n}`,
  type: "line",
  a,
  b,
});
const ring = (n: string, c: [number, number], r: number): Of<"circle"> => ({
  ...l,
  id: `e_ring0${n}`,
  type: "circle",
  c,
  r,
});
const sheet = (...list: DraftEntity[]): Entities => Object.fromEntries(list.map((e) => [e.id, e]));
const at = (all: Entities, n: string) => all[`e_line0${n}`] as Of<"line">;
const dir = (e: Of<"line">): P => sub(e.b, e.a);
const size = (e: Of<"line">) => dist(e.a, e.b);

/** Adds rules one after the other, as in the program. */
function rule(all: Entities, steps: [RuleKind, ...string[]][]) {
  let now = all;
  let rules: DraftRule[] = [];
  for (const [kind, ...ids] of steps) {
    const r = withRule(
      now,
      rules,
      kind,
      ids.map((e) => ({ e: `e_${e}` })),
    );
    if ("why" in r) return { all: now, rules, why: r.why };
    now = applied(now, { set: r.set, remove: [] });
    rules = r.rules;
  }
  return { all: now, rules, why: null };
}

/** A four-sided figure of single lines, drawn by a shaky hand. */
const wonky = () =>
  sheet(
    line("a", [0, 0], [101, 4]),
    line("b", [101, 4], [97, 63]),
    line("c", [97, 63], [-3, 58]),
    line("d", [-3, 58], [0, 0]),
  );

describe("rules", () => {
  it("makes a clean rectangle of a shaky one and keeps it joined", () => {
    const { all, why } = rule(wonky(), [
      ["level", "line0a"],
      ["perpendicular", "line0a", "line0b"],
      ["parallel", "line0a", "line0c"],
      ["parallel", "line0b", "line0d"],
      ["length", "line0a"],
    ]);
    expect(why).toBeNull();
    const [a, b, c, d] = ["a", "b", "c", "d"].map((n) => at(all, n)) as Of<"line">[] as [
      Of<"line">,
      Of<"line">,
      Of<"line">,
      Of<"line">,
    ];
    expect(Math.abs(a.a[1] - a.b[1])).toBeLessThan(1e-8);
    expect(Math.abs(dot(dir(a), dir(b)))).toBeLessThan(1e-6);
    expect(Math.abs(cross(dir(a), dir(c)))).toBeLessThan(1e-6);
    for (const [p, q] of [
      [a.b, b.a],
      [b.b, c.a],
      [c.b, d.a],
      [d.b, a.a],
    ] as [P, P][]) {
      expect(dist(p, q)).toBeLessThan(1e-7);
    }
    // Nothing went further than the shaking of the hand.
    const was = wonky();
    for (const n of ["a", "b", "c", "d"]) expect(dist(at(all, n).a, at(was, n).a)).toBeLessThan(8);
  });

  it("follows a side that is dragged, and leaves the drag where it was put", () => {
    const { all, rules } = rule(wonky(), [
      ["level", "line0a"],
      ["perpendicular", "line0a", "line0b"],
      ["parallel", "line0a", "line0c"],
      ["parallel", "line0b", "line0d"],
    ]);
    const b = at(all, "b");
    const moved = { ...b, a: [b.a[0] + 40, b.a[1]], b: [b.b[0] + 40, b.b[1]] } as Of<"line">;
    const next = applied(all, { set: [moved], remove: [] });
    const more = kept(next, rules, new Set([b.id])) as DraftEntity[];
    const end = applied(next, { set: more, remove: [] });
    expect(more.some((e) => e.id === b.id)).toBe(false);
    expect(size(at(end, "a"))).toBeCloseTo(size(at(all, "a")) + 40, 6);
    expect(at(end, "d").a[0]).toBeCloseTo(at(all, "d").a[0], 6);
  });

  it("keeps circles touching lines and each other, and radii equal", () => {
    const { all, why } = rule(
      sheet(line("a", [0, 0], [100, 7]), ring("a", [30, 25], 17), ring("b", [80, 40], 11)),
      [
        ["tangent", "line0a", "ring0a"],
        ["equal", "ring0a", "ring0b"],
        ["tangent", "ring0a", "ring0b"],
      ],
    );
    expect(why).toBeNull();
    const [a, b] = [all.e_ring0a, all.e_ring0b] as [Of<"circle">, Of<"circle">];
    expect(a.r).toBeCloseTo(b.r, 8);
    expect(dist(a.c, b.c)).toBeCloseTo(a.r + b.r, 8);
    const e = at(all, "a");
    expect(nearest({ k: "l", a: e.a, b: e.b }, a.c, true).d).toBeCloseTo(a.r, 8);
  });

  it("says no to what contradicts and changes nothing", () => {
    const { all, rules } = rule(wonky(), [
      ["parallel", "line0a", "line0c"],
      ["length", "line0a"],
    ]);
    const no = withRule(all, rules, "perpendicular", [{ e: "e_line0a" }, { e: "e_line0c" }]);
    expect(no).toEqual({ why: "This contradicts the other rules" });
  });

  it("takes a rule that is already true without moving anything", () => {
    const all = sheet(line("a", [0, 0], [10, 0]), line("b", [0, 5], [10, 5]));
    const r = withRule(all, [], "parallel", [{ e: "e_line0a" }, { e: "e_line0b" }]);
    expect(r).toMatchObject({ set: [] });
  });

  it("holds far from the origin and for a chain of 200 lines", () => {
    const list: Of<"line">[] = [];
    let p: [number, number] = [5e8, 5e8];
    for (let i = 0; i < 200; i++) {
      const q: [number, number] = [p[0] + (i % 2 ? 3 : 100), p[1] + (i % 2 ? 100 : -4)];
      list.push(line(String(i).padStart(3, "0"), p, q));
      p = q;
    }
    const rules: DraftRule[] = list.flatMap((e, i): DraftRule[] => [
      { kind: i % 2 ? "upright" : "level", a: { e: e.id } },
      ...(i
        ? [
            {
              kind: "joined",
              a: { e: (list[i - 1] as Of<"line">).id, at: "b" },
              b: { e: e.id, at: "a" },
            } as const,
          ]
        : []),
      ...(i > 1
        ? [{ kind: "equal", a: { e: (list[i - 2] as Of<"line">).id }, b: { e: e.id } } as const]
        : []),
    ]);
    const all = sheet(...list);
    const set = kept(all, rules, new Set([(list[0] as Of<"line">).id])) as DraftEntity[];
    const end = applied(all, { set, remove: [] });
    let worst = 0;
    list.forEach((e, i) => {
      const now = end[e.id] as Of<"line">;
      worst = Math.max(worst, Math.abs(now.a[i % 2 ? 0 : 1] - now.b[i % 2 ? 0 : 1]));
      if (i > 1)
        worst = Math.max(
          worst,
          Math.abs(size(now) - size(end[(list[i - 2] as Of<"line">).id] as Of<"line">)),
        );
    });
    expect(worst).toBeLessThan(1e-3);
  });
});
