import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  area,
  bevel,
  borders,
  bounds,
  bridge,
  buildMesh,
  drawable,
  edgeLoop,
  edgeRing,
  edgesOver,
  everything,
  extrude,
  faceNormal,
  fill,
  flip,
  followers,
  grow,
  inset,
  loopCut,
  type Mesh,
  MeshError,
  type Mode,
  merge,
  mergeNear,
  meshIssues,
  type Picked,
  remove,
  shape,
  shrink,
  subdivide,
  transform,
  trianglesOf,
  volume,
} from "../src/index.ts";

const box = (cuts = 1) => shape("box", [2, 2, 2], 32, cuts);
const facing = (mesh: Mesh, axis: number, sign: number) =>
  Array.from({ length: mesh.faceCount }, (_, f) => f).filter(
    (f) => faceNormal(mesh, f)[axis]! * sign > 0.9,
  );
const face = (ids: number[]): Picked => ({ mode: "face", ids });
const sound = (mesh: Mesh) => expect(meshIssues(mesh)).toEqual([]);

describe("shapes", () => {
  it.each([
    ["box", 8],
    ["sphere", 4.1888],
    ["cylinder", 6.2832],
    ["cone", 2.0944],
    ["capsule", 4.1888],
  ] as const)("%s is closed and holds its volume", (name, expected) => {
    const mesh = shape(name, [2, 2, 2], 256);
    sound(mesh);
    expect(mesh.closed).toBe(true);
    expect(volume(mesh)).toBeCloseTo(expected, 2);
  });
  it("torus and plane", () => {
    const torus = shape("torus", [2, 2, 0.6], 64);
    sound(torus);
    expect(torus.closed).toBe(true);
    expect(volume(torus)).toBeGreaterThan(0);
    expect(bounds(torus).max[2]).toBeCloseTo(0.3, 3);
    const plane = shape("plane", [2, 2, 0], 1, 3);
    sound(plane);
    expect(borders(plane)[0]).toHaveLength(12);
    expect(faceNormal(plane, 0)[2]).toBeCloseTo(1);
  });
});

describe("structure", () => {
  it("parts faces that cannot be neighbours, and points that hold two fans", () => {
    const p = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, -1, 0, 0, 0, -1, 0];
    const f = (points: number[]) => ({ points, material: 0, smooth: false });
    // Three faces at one edge, one of them the wrong way round.
    const three = buildMesh(p, [f([0, 1, 2]), f([1, 0, 3]), f([0, 1, 5])]).mesh;
    sound(three);
    expect(three.faceCount).toBe(3);
    // Two triangles that touch in a point only.
    const bow = buildMesh(p, [f([0, 1, 2]), f([0, 4, 5])]).mesh;
    sound(bow);
    expect(bow.pointCount).toBe(6);
    // A loop that meets itself.
    const eight = buildMesh(p, [f([0, 1, 2, 0, 4, 5]), f([1, 1, 2])]).mesh;
    sound(eight);
    expect(eight.faceCount).toBe(2);
  });
});

describe("picking", () => {
  const mesh = shape("sphere", [2, 2, 2], 16);
  it("finds loops and rings", () => {
    const ringEdge = mesh.edges().find((h) => {
      const [a, b] = [mesh.point(mesh.from(h)), mesh.point(mesh.to(h))];
      return Math.abs(a[1]) < 1e-9 && Math.abs(b[1]) < 1e-9;
    })!;
    expect(edgeLoop(mesh, ringEdge)).toHaveLength(16);
    // From pole to pole, without the triangles at the ends.
    expect(edgeRing(mesh, ringEdge).faces).toHaveLength(6);
    const upright = mesh.edge(mesh.next(ringEdge));
    expect(edgeRing(mesh, upright)).toMatchObject({ closed: true });
    expect(edgeRing(mesh, upright).faces).toHaveLength(16);
  });
  it("grows and shrinks", () => {
    const grid = shape("plane", [1, 1, 0], 1, 7);
    const one = face([24]);
    expect(grow(grid, one).ids).toHaveLength(9);
    expect(shrink(grid, grow(grid, one)).ids).toEqual([24]);
  });
});

describe("edits", () => {
  it("extrudes by an exact amount", () => {
    const mesh = box();
    const { mesh: next, picked } = extrude(mesh, face(facing(mesh, 1, 1)), { distance: 0.5 });
    sound(next);
    expect(volume(next)).toBeCloseTo(10);
    expect(next.faceCount).toBe(10);
    expect(faceNormal(next, picked.ids[0]!)[1]).toBeCloseTo(1);
  });
  it("keeps an even thickness around a corner", () => {
    const mesh = box();
    const faces = [...facing(mesh, 0, 1), ...facing(mesh, 1, 1), ...facing(mesh, 2, 1)];
    const out = extrude(mesh, face(faces), { distance: 0.5, way: "outwards" }).mesh;
    sound(out);
    expect(bounds(out).max.map((v) => +v.toFixed(5))).toEqual([1.5, 1.5, 1.5]);
  });
  it("extrudes each face by itself, and faces that touch in a point", () => {
    const mesh = box(2);
    const top = facing(mesh, 1, 1);
    const single = extrude(mesh, face(top), { distance: 1, way: "single" }).mesh;
    sound(single);
    expect(volume(single)).toBeCloseTo(12);
    const [a] = top;
    const across = top.find(
      (f) => f !== a && mesh.loop(f).filter((p) => mesh.loop(a!).includes(p)).length === 1,
    );
    const two = extrude(mesh, face([a!, across!]), { distance: 1 }).mesh;
    sound(two);
    expect(two.closed).toBe(true);
    expect(volume(two)).toBeCloseTo(10);
  });
  it("extrudes open edges in the plane of their face", () => {
    const plane = shape("plane", [2, 2, 0]);
    const edge = plane
      .edges()
      .find((h) => plane.point(plane.from(h))[0] > 0 && plane.point(plane.to(h))[0] > 0)!;
    const { mesh } = extrude(plane, { mode: "edge", ids: [edge] }, { distance: 1 });
    sound(mesh);
    expect(bounds(mesh).max[0]).toBeCloseTo(2);
    expect(area(mesh)).toBeCloseTo(6);
    expect(faceNormal(mesh, 1)[2]).toBeCloseTo(1);
  });
  it("insets with an even rim, and no further than there is room", () => {
    const mesh = box();
    const top = facing(mesh, 1, 1);
    const next = inset(mesh, face(top), { amount: 0.25, depth: -0.5 });
    sound(next.mesh);
    expect(
      area(
        remove(next.mesh, {
          mode: "face",
          ids: [...Array(next.mesh.faceCount).keys()].filter((f) => f !== next.picked.ids[0]),
        }).mesh,
      ),
    ).toBeCloseTo(2.25);
    const far = inset(mesh, face(top), { amount: 50 }).mesh;
    sound(far);
    expect(volume(far)).toBeCloseTo(8, 1);
  });
  it("cuts loops where asked", () => {
    const mesh = box();
    const edge = mesh.edges()[0]!;
    const { mesh: next, picked } = loopCut(mesh, edge, { count: 3 });
    sound(next);
    expect(next.faceCount).toBe(2 + 4 * 4);
    expect(picked.ids).toHaveLength(12);
    expect(volume(next)).toBeCloseTo(8);
    const slid = loopCut(mesh, edge, { slide: 0.5 }).mesh;
    sound(slid);
    const axis = [0, 1, 2].find(
      (k) => mesh.point(mesh.from(edge))[k] !== mesh.point(mesh.to(edge))[k],
    )!;
    const heights = new Set(
      Array.from({ length: slid.pointCount }, (_, p) => Math.abs(slid.point(p)[axis]!).toFixed(4)),
    );
    expect(heights).toEqual(new Set(["1.0000", "0.4995"]));
  });
  it("joins two openings, also with different numbers of points", () => {
    const a = shape("cylinder", [2, 1, 2], 16);
    const b = shape("cylinder", [2, 1, 2], 11);
    const both = buildMesh(
      [...a.points, ...Array.from(b.points, (v, i) => (i % 3 === 1 ? v + 3 : v))],
      [a, b].flatMap((m, k) =>
        Array.from({ length: m.faceCount }, (_, f) => ({
          points: m.loop(f).map((p) => p + (k ? a.pointCount : 0)),
          material: 0,
          smooth: false,
        })),
      ),
    ).mesh;
    const caps = everything(both, "face").ids.filter((f) => {
      const [, y] = both.point(both.loop(f)[0]!);
      return both.sides(f) > 4 && (Math.abs(y - 0.5) < 1e-6 || Math.abs(y - 2.5) < 1e-6);
    });
    expect(caps).toHaveLength(2);
    const joined = bridge(both, face(caps), { segments: 4 }).mesh;
    sound(joined);
    expect(joined.closed).toBe(true);
    // 16 and 11 corners: between the two prisms' own volumes times the length.
    expect(volume(joined)).toBeGreaterThan(4 * 2.97);
    expect(volume(joined)).toBeLessThan(4 * 3.07);
  });
  it("bridges the inside of a box into a tunnel", () => {
    const mesh = box(3);
    const middle = everything(mesh, "face").ids.filter((f) =>
      mesh
        .loop(f)
        .every((p) => Math.abs(mesh.point(p)[0]) < 0.5 && Math.abs(mesh.point(p)[1]) < 0.5),
    );
    const tunnel = bridge(mesh, face(middle)).mesh;
    sound(tunnel);
    expect(tunnel.closed).toBe(true);
    expect(volume(tunnel)).toBeCloseTo(8 - (2 / 3) ** 2 * 2);
  });
  it("removes, dissolves, fills and merges", () => {
    const mesh = box();
    const top = facing(mesh, 1, 1);
    const open = remove(mesh, face(top)).mesh;
    sound(open);
    expect(open.closed).toBe(false);
    const rim = borders(open)[0]!.map((h) => open.edge(h));
    const closed = fill(open, { mode: "edge", ids: rim }).mesh;
    sound(closed);
    expect(volume(closed)).toBeCloseTo(8);
    const cut = loopCut(mesh, 0);
    const back = remove(cut.mesh, cut.picked, true).mesh;
    sound(back);
    expect([back.pointCount, back.faceCount]).toEqual([8, 6]);
    const pointy = merge(mesh, face(top)).mesh;
    sound(pointy);
    expect(volume(pointy)).toBeCloseTo(8 / 3);
    const loose = buildMesh(
      everything(mesh, "face").ids.flatMap((f) => mesh.loop(f).flatMap((p) => mesh.point(p))),
      everything(mesh, "face").ids.map((_, f) => ({
        points: [0, 1, 2, 3].map((k) => f * 4 + k),
        material: 0,
        smooth: false,
      })),
    ).mesh;
    expect(loose.closed).toBe(false);
    const joined = mergeNear(loose, everything(loose, "point"), 1e-4);
    sound(joined.mesh);
    expect([joined.joined, joined.mesh.closed]).toEqual([16, true]);
  });
  it("subdivides without changing the shape", () => {
    const mesh = box();
    const { mesh: next } = subdivide(mesh, face([]), [0, 1]);
    sound(next);
    expect(volume(next)).toBeCloseTo(8);
  });
  it("turns a body inside out and back", () => {
    const mesh = box(2);
    const once = flip(mesh, face([0])).mesh;
    sound(once);
    expect(volume(once)).toBeCloseTo(-8);
    expect(flip(once, face([0])).mesh.marks).toEqual(mesh.marks);
  });
  it("moves with a soft edge", () => {
    const plane = shape("plane", [2, 2, 0], 1, 10);
    const centre = everything(plane, "point").ids.find(
      (p) => Math.hypot(...plane.point(p)) < 1e-9,
    )!;
    const follow = followers(plane, { mode: "point", ids: [centre] }, 0.5);
    const up = transform(plane, follow, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1]);
    expect(up.point(centre)[2]).toBe(1);
    const heights = everything(up, "point").ids.map((p) => up.point(p)[2]);
    expect(heights.filter((z) => z > 0 && z < 1).length).toBeGreaterThan(4);
    expect(heights.filter((z) => z === 0).length).toBeGreaterThan(80);
  });
});

describe("bevel", () => {
  const all = (mesh: Mesh): Picked => ({ mode: "edge", ids: edgesOver(mesh, 30) });
  it.each([1, 2, 3, 4, 5, 8])(
    "rounds a box with %i faces across onto the exact ball",
    (segments) => {
      const mesh = box();
      const { mesh: next } = bevel(mesh, all(mesh), { width: 0.5, segments });
      sound(next);
      expect(next.closed).toBe(true);
      let worst = 0;
      for (let p = 0; p < next.pointCount; p++) {
        const q = next.point(p).map((v) => Math.max(0, Math.abs(v) - 0.5));
        worst = Math.max(worst, Math.abs(Math.hypot(...q) - 0.5));
      }
      expect(worst).toBeLessThan(1e-9);
      expect(
        everything(next, "face").ids.every((f) => {
          const n = faceNormal(next, f);
          const c = next
            .loop(f)
            .reduce((s, p) => s.map((v, k) => v + next.point(p)[k]!), [0, 0, 0]);
          return n[0] * c[0]! + n[1] * c[1]! + n[2] * c[2]! > 0;
        }),
      ).toBe(true);
    },
  );
  it("cuts one edge of a box, its end faces taking in the curve", () => {
    const mesh = box();
    const { mesh: next } = bevel(
      mesh,
      { mode: "edge", ids: [mesh.edges()[0]!] },
      { width: 0.5, segments: 4 },
    );
    sound(next);
    expect(next.closed).toBe(true);
    expect(next.faceCount).toBe(6 + 4);
    const polygon = 0.25 - 2 * Math.sin(Math.PI / 8) * 0.25;
    expect(volume(next)).toBeCloseTo(8 - 2 * polygon, 6);
  });
  it("runs a rim around the lid without gaps", () => {
    const mesh = box();
    const top = facing(mesh, 1, 1)[0]!;
    const ids = mesh.loop(top).map((_, i) => mesh.edge(mesh.starts[top]! + i));
    const { mesh: next } = bevel(mesh, { mode: "edge", ids }, { width: 0.3, segments: 5 });
    sound(next);
    expect(next.closed).toBe(true);
    expect(next.faceCount).toBe(6 + 20);
  });
  it("never cuts wider than there is room", () => {
    const mesh = box();
    const { mesh: next } = bevel(mesh, all(mesh), { width: 40, segments: 6 });
    sound(next);
    expect(bounds(next).max[0]).toBeLessThanOrEqual(1 + 1e-9);
    expect(volume(next)).toBeCloseTo(4.19, 0);
  });
});

describe("drawing", () => {
  it("cuts hollow faces into triangles that cover them once", () => {
    const comb: number[] = [];
    for (let i = 0; i < 40; i++) comb.push(i, 0, 0);
    for (let i = 39; i >= 0; i--) comb.push(i, i % 2 ? 5 : 1, 0);
    const n = comb.length / 3;
    const mesh = buildMesh(comb, [
      { points: [...Array(n).keys()], material: 0, smooth: false },
    ]).mesh;
    const { corners } = trianglesOf(mesh);
    let sum = 0;
    for (let i = 0; i < corners.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => mesh.point(mesh.from(corners[i + k]!))) as unknown as [
        number[],
        number[],
        number[],
      ];
      const s = ((b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)) / 2;
      expect(s).toBeGreaterThan(-1e-9);
      sum += s;
    }
    expect(sum).toBeCloseTo(area(mesh), 6);
  });
  it("shares corners of smooth faces only", () => {
    expect(drawable(box()).positions.length / 3).toBe(24);
    const ball = shape("sphere", [2, 2, 2], 32);
    const { normals, positions } = drawable(ball);
    // Three degrees at most, beside the poles, where narrow faces meet wide ones.
    for (let i = 0; i < normals.length; i++) {
      expect(Math.abs(normals[i]! - positions[i]!)).toBeLessThan(0.055);
    }
  });
});

describe("any order of edits", () => {
  const step = fc.record({
    op: fc.nat(15),
    pick: fc.array(fc.nat(100000), { minLength: 1, maxLength: 6 }),
    mode: fc.constantFrom<Mode>("point", "edge", "face"),
    a: fc.double({ min: -1, max: 1, noNaN: true }),
    n: fc.integer({ min: 1, max: 4 }),
  });
  it("leaves a sound mesh", () => {
    let done = 0;
    fc.assert(
      fc.property(
        fc.constantFrom("box", "sphere", "cylinder", "plane", "torus", "cone"),
        fc.array(step, { minLength: 1, maxLength: 9 }),
        (name, steps) => {
          let mesh = shape(name, [2, 2, 2], 8, 2);
          for (const { op, pick, mode, a, n } of steps) {
            if (mesh.faceCount > 3000) return;
            const all = everything(mesh, mode).ids;
            let picked: Picked = { mode, ids: [...new Set(pick.map((i) => all[i % all.length]!))] };
            if (n > 2) picked = grow(mesh, picked);
            const edge = mesh.edges()[pick[0]! % mesh.edges().length]!;
            try {
              const way = (["together", "outwards", "single"] as const)[n % 3]!;
              if (op <= 1) mesh = extrude(mesh, picked, { distance: a, way }).mesh;
              else if (op <= 3)
                mesh = inset(mesh, picked, {
                  amount: Math.abs(a),
                  depth: a / 3,
                  single: n % 2 === 0,
                }).mesh;
              else if (op <= 6)
                mesh = bevel(mesh, picked, {
                  width: Math.abs(a),
                  segments: n,
                  profile: (a + 1) / 2,
                }).mesh;
              else if (op <= 8) mesh = loopCut(mesh, edge, { count: n, slide: a }).mesh;
              else if (op === 9) mesh = remove(mesh, picked).mesh;
              else if (op === 10) mesh = remove(mesh, picked, true).mesh;
              else if (op === 11) mesh = merge(mesh, picked).mesh;
              else if (op === 12) mesh = fill(mesh, picked).mesh;
              else if (op === 13)
                mesh = bridge(mesh, picked, { segments: n, bulge: Math.abs(a) }).mesh;
              else if (op === 14)
                mesh = subdivide(mesh, picked, picked.mode === "face" ? picked.ids : []).mesh;
              else mesh = mergeNear(mesh, everything(mesh, "point"), Math.abs(a) / 2).mesh;
              done++;
            } catch (error) {
              // A refusal in words is fine; anything else is a fault.
              if (!(error instanceof MeshError)) throw error;
            }
            const issues = meshIssues(mesh);
            if (issues.length) throw new Error(`${op}: ${issues.join("; ")}`);
          }
        },
      ),
      { numRuns: 1500, seed: 7 },
    );
    expect(done).toBeGreaterThan(2000);
  }, 120_000);
});
