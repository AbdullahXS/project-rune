import * as fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import {
  area,
  array,
  bend,
  bounds,
  combine,
  drawable,
  extrude,
  faceNormal,
  loadSolids,
  type Mesh,
  type Modifier,
  meshIssues,
  mirror,
  modify,
  refine,
  relax,
  remove,
  shape,
  slice,
  thicken,
  twist,
  volume,
} from "../src/index.ts";

const box = (cuts = 1) => shape("box", [2, 2, 2], 32, cuts);
const moved = (mesh: Mesh, x: number, y = 0, z = 0) =>
  mesh.withPoints(mesh.points.map((v, i) => v + [x, y, z][i % 3]!));
const sound = (mesh: Mesh) => expect(meshIssues(mesh)).toEqual([]);
const step = (x: number, y: number, z: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];

describe("subdivision", () => {
  it("puts every point on the true surface already at the first level", () => {
    const cube = box();
    // Points keep their numbers from level to level.
    const [few, many] = [refine(cube, 1), refine(cube, 6)];
    for (let i = 0; i < few.points.length; i++) {
      expect(few.points[i]).toBeCloseTo(many.points[i]!, 9);
    }
    const plain = refine(cube, 2, false);
    sound(plain);
    expect(volume(plain)).toBeCloseTo(8);
    sound(refine(cube, 3));
  });
  it("keeps borders, sharp edges and textures", () => {
    const plane = shape("plane", [2, 2, 0], 1, 3);
    const next = refine(plane, 2);
    sound(next);
    expect(next.faceCount).toBe(9 * 16);
    expect(next.uv!.every((v) => v >= -1e-6 && v <= 1 + 1e-6)).toBe(true);
    const cube = box();
    const hard = refine(cube.with({ marks: new Uint8Array(cube.cornerCount).fill(2) }), 3);
    sound(hard);
    expect(volume(hard)).toBeCloseTo(8, 6);
  });
});

describe("bend and twist", () => {
  it("bends a plain long box into a ring without added edges, keeping its volume", () => {
    const bar = shape("box", [100, 4, 4]);
    const ring = bend(bar, { axis: "x", angle: 270 });
    sound(ring);
    expect(ring.closed).toBe(true);
    expect(volume(ring) / volume(bar)).toBeCloseTo(1, 2);
    // Every outer corner lies on one of the two circles.
    const r = 100 / ((270 * Math.PI) / 180);
    for (let p = 0; p < ring.pointCount; p++) {
      const [x, y] = ring.point(p);
      expect(Math.abs(Math.abs(Math.hypot(x, y - r) - r) - 2)).toBeLessThan(1e-6);
    }
  });
  it("leaves what is outside the range straight", () => {
    const bar = shape("box", [100, 4, 4]);
    const hook = bend(bar, { axis: "x", angle: 90, range: [0.4, 0.6] });
    sound(hook);
    expect(volume(hook) / volume(bar)).toBeCloseTo(1, 2);
    const end = Array.from({ length: hook.faceCount }, (_, f) => faceNormal(hook, f)).filter(
      (n) => Math.abs(n[0] - Math.SQRT1_2) < 1e-6 && Math.abs(n[1] - Math.SQRT1_2) < 1e-6,
    );
    expect(end.length).toBeGreaterThan(0);
  });
  it("twists by the whole angle from end to end", () => {
    const bar = shape("box", [4, 100, 4]);
    const next = twist(bar, { axis: "y", angle: 90 });
    sound(next);
    for (let p = 0; p < next.pointCount; p++) {
      const [x, y, z] = next.point(p);
      // Turned back, every point is on the upright edge it started from.
      const a = (y / 100) * (Math.PI / 2);
      expect(Math.abs(x * Math.cos(a) - z * Math.sin(a))).toBeCloseTo(2, 6);
    }
  });
  it("cuts hollow faces cleanly", () => {
    const letter = shape("plane", [10, 10, 0]);
    const hollow = slice(letter, [1, 0, 0], [-3, 0, 3]);
    sound(hollow);
    expect(area(hollow)).toBeCloseTo(100);
    expect(hollow.faceCount).toBe(4);
  });
});

describe("mirror, array, thickness, smooth", () => {
  it("mirrors half a body into a closed one", () => {
    const open = remove(box(2), {
      mode: "face",
      ids: Array.from({ length: 24 }, (_, f) => f).filter((f) => {
        const mesh = box(2);
        return mesh.loop(f).every((p) => mesh.point(p)[0] < -0.9);
      }),
    }).mesh;
    const whole = mirror(open, { axis: "x", weld: 1e-3 });
    sound(whole);
    expect(whole.closed).toBe(true);
    expect(volume(whole)).toBeCloseTo(8);
    // A body beside the middle gets a partner of its own.
    const pair = mirror(moved(box(), 5), { axis: "x", weld: 1e-3 });
    sound(pair);
    expect(volume(pair)).toBeCloseTo(16);
  });
  it("joins touching copies into one body without inner walls", () => {
    const row = array(box(), { count: 5, step: step(2, 0, 0), weld: 1e-3 });
    sound(row);
    expect(row.closed).toBe(true);
    expect(volume(row)).toBeCloseTo(40);
    expect(row.faceCount).toBe(5 * 4 + 2);
  });
  it("gives a skin an even wall", () => {
    const open = remove(box(), { mode: "face", ids: [4] }).mesh;
    const cup = thicken(open, { amount: 0.1 });
    sound(cup);
    expect(cup.closed).toBe(true);
    expect(bounds(cup).max[0]).toBeCloseTo(1);
    // The inside is 1.8 wide and 1.9 deep.
    expect(volume(cup)).toBeCloseTo(8 - 1.8 * 1.8 * 1.9, 4);
  });
  it("evens out noise without shrinking, unlike plain averaging", () => {
    const ball = refine(box(), 4);
    let seed = 1;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647 - 0.5;
    };
    const rough = ball.withPoints(ball.points.map((v) => v + random() * 0.05));
    const bumps = (m: Mesh) => {
      let sum = 0;
      for (const h of m.edges()) {
        const [a, b] = [faceNormal(m, m.faceOf[h]!), faceNormal(m, m.faceOf[m.twin[h]!]!)];
        sum += 1 - (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
      }
      return sum;
    };
    const kept = relax(rough, { strength: 1, repeat: 40 });
    const plain = relax(rough, { strength: 1, repeat: 40, keepSize: false });
    expect(bumps(kept)).toBeLessThan(bumps(rough) / 8);
    const loss = (m: Mesh) => Math.abs(1 - volume(m) / volume(ball));
    expect(loss(kept)).toBeLessThan(0.02);
    expect(loss(plain)).toBeGreaterThan(loss(kept) * 4);
  });
});

describe("boolean", () => {
  beforeAll(() => loadSolids());
  const run = (a: Mesh, b: Mesh, how: "union" | "subtract" | "intersect") => {
    const { mesh, problem } = combine(a, b, how);
    expect(problem).toBeUndefined();
    sound(mesh!);
    expect(mesh!.closed).toBe(true);
    return mesh!;
  };
  it("is exact for faces that lie on one another", () => {
    // Same box; boxes side by side; a hole whose ends lie in the surface; a corner cut.
    expect(volume(run(box(), box(), "union"))).toBeCloseTo(8, 9);
    const wide = run(box(), moved(box(), 2), "union");
    expect(volume(wide)).toBeCloseTo(16, 9);
    expect(wide.faceCount).toBeLessThanOrEqual(10);
    const slot = run(box(), shape("box", [1, 2, 2]), "subtract");
    expect(volume(slot)).toBeCloseTo(4, 9);
    const corner = run(box(), moved(box(), 1, 1, 1), "subtract");
    expect(volume(corner)).toBeCloseTo(7, 9);
    expect(combine(box(), box(), "subtract").problem).toBeTruthy();
  });
  it("holds the volumes together in a thousand touching pairs", () => {
    const place = fc.constantFrom(-2, -1, -0.5, 0, 0.5, 1, 2);
    const size = fc.constantFrom(0.5, 1, 2, 3);
    fc.assert(
      fc.property(
        fc.tuple(size, size, size),
        fc.tuple(place, place, place),
        fc.constantFrom("box", "cylinder", "cone"),
        (s, p, name) => {
          const [a, b] = [box(), moved(shape(name, s, 12), ...p)];
          const both = combine(a, b, "intersect").mesh;
          const less = combine(a, b, "subtract").mesh;
          const all = combine(a, b, "union").mesh!;
          for (const m of [both, less, all]) {
            if (!m) continue;
            expect(meshIssues(m)).toEqual([]);
            expect(m.closed).toBe(true);
          }
          const [va, vb, vi] = [volume(a), volume(b), both ? volume(both) : 0];
          expect(volume(all)).toBeCloseTo(va + vb - vi, 6);
          expect(less ? volume(less) : 0).toBeCloseTo(va - vi, 6);
        },
      ),
      { numRuns: 1000, seed: 3 },
    );
  }, 120_000);
  it("keeps materials, textures and flat faces whole", () => {
    const cut = shape("cylinder", [1, 4, 1], 24);
    const drill = cut.with({ material: new Uint16Array(cut.faceCount).fill(1) });
    const out = run(box(), drill, "subtract");
    const { groups, uvs } = drawable(out);
    expect(groups.map((g) => g.material)).toEqual([0, 1]);
    expect(uvs.some((v) => v !== 0)).toBe(true);
    // Four sides stay one face each.
    const sides = Array.from({ length: out.faceCount }, (_, f) => out.sides(f)).filter(
      (n) => n === 4,
    );
    expect(sides.length).toBeGreaterThanOrEqual(4 + 24);
  });
});

describe("the list", () => {
  beforeAll(() => loadSolids());
  it("gives the same mesh every time and says what could not be done", () => {
    const list: Modifier[] = [
      { kind: "bevel", width: 0.2, segments: 3, profile: 0.5, angle: 30 },
      { kind: "boolean", how: "subtract", with: shape("cylinder", [1, 4, 1], 32) },
      { kind: "array", count: 3, step: step(2.5, 0, 0), weld: 0 },
      { kind: "twist", axis: "x", angle: 45, range: [0, 1] },
      { kind: "boolean", how: "union", with: null },
    ];
    const [one, two] = [modify(box(), list), modify(box(), list)];
    sound(one.mesh);
    expect(one.mesh.points).toEqual(two.mesh.points);
    expect([...one.problems.keys()]).toEqual([4]);
  });
  it("stops growing before the memory does", () => {
    const ball = shape("sphere", [2, 2, 2], 64);
    const { mesh, problems } = modify(ball, [{ kind: "subdivide", levels: 12, smooth: true }]);
    expect(mesh.cornerCount).toBeLessThanOrEqual(6_000_000);
    expect(problems.size).toBe(1);
  });
  it("stays sound for any list on any edited body", () => {
    const axis = fc.constantFrom("x" as const, "y" as const, "z" as const);
    const amount = fc.double({ min: -1, max: 1, noNaN: true });
    const one: fc.Arbitrary<Modifier> = fc.oneof(
      fc.record({
        kind: fc.constant("mirror" as const),
        axis,
        at: amount,
        cut: fc.boolean(),
        weld: fc.constant(1e-3),
      }),
      fc.record({
        kind: fc.constant("array" as const),
        count: fc.integer({ min: 1, max: 3 }),
        step: amount.map((v) => step(2, v, 0)),
        weld: fc.constantFrom(0, 1e-3),
      }),
      fc.record({
        kind: fc.constant("subdivide" as const),
        levels: fc.constant(1),
        smooth: fc.boolean(),
      }),
      fc.record({
        kind: fc.constant("bevel" as const),
        width: amount.map(Math.abs),
        segments: fc.integer({ min: 1, max: 4 }),
        profile: fc.constant(0.5),
        angle: fc.constantFrom(5, 30, 60),
      }),
      fc.record({
        kind: fc.constant("boolean" as const),
        how: fc.constantFrom("union" as const, "subtract" as const, "intersect" as const),
        with: amount.map((v) => moved(box(), 1, v, 0)),
      }),
      fc.record({
        kind: fc.constant("thickness" as const),
        amount: amount.map((v) => v / 4),
        side: fc.constantFrom(-1, 0, 1),
      }),
      fc.record({
        kind: fc.constant("smooth" as const),
        strength: fc.constant(1),
        repeat: fc.integer({ min: 0, max: 5 }),
        keepSize: fc.boolean(),
      }),
      fc.record({
        kind: fc.constant("bend" as const),
        axis,
        angle: amount.map((v) => v * 360),
        direction: amount.map((v) => v * 90),
        range: fc.constantFrom([0, 1] as const, [0.2, 0.7] as const),
      }),
      fc.record({
        kind: fc.constant("twist" as const),
        axis,
        angle: amount.map((v) => v * 360),
        range: fc.constant([0, 1] as const),
      }),
    );
    fc.assert(
      fc.property(
        fc.constantFrom("box", "cylinder", "plane", "cone"),
        fc.nat(20),
        fc.array(one, { minLength: 1, maxLength: 4 }),
        (name, pick, list) => {
          const base = shape(name, [2, 2, 2], 8);
          const edited = extrude(
            base,
            { mode: "face", ids: [pick % base.faceCount] },
            { distance: 0.7 },
          ).mesh;
          const { mesh } = modify(edited, list);
          const issues = meshIssues(mesh);
          if (issues.length) throw new Error(`${list.map((m) => m.kind)}: ${issues.join("; ")}`);
        },
      ),
      { numRuns: 400, seed: 11 },
    );
  });
});
