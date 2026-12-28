import { beforeAll, describe, expect, it } from "vitest";
import {
  asPercent,
  bevel,
  circle,
  combine,
  everything,
  flatten,
  layoutPieces,
  loadSolids,
  type Mesh,
  mark,
  meshIssues,
  movePieces,
  overlaps,
  type Piece,
  pack,
  repack,
  SEAM,
  shape,
  stretchOf,
  unwrap,
} from "../src/index.ts";
import { open } from "../src/unwrap/charts.ts";
import { upright } from "../src/unwrap/pack.ts";

beforeAll(() => loadSolids());

/** Triangles of the stored layout, piece by piece. */
function pieces(mesh: Mesh): Piece[] {
  return layoutPieces(mesh).faces.map((faces) => {
    const opened = open(mesh, faces, new Set(mesh.edges().filter((h) => mesh.marks[h]! & SEAM)));
    const uv = new Float64Array((opened.sheet.points.length / 3) * 2);
    for (const [h, p] of opened.corner) {
      uv[p * 2] = mesh.uv![h * 2]!;
      uv[p * 2 + 1] = mesh.uv![h * 2 + 1]!;
    }
    return { uv, triangles: opened.sheet.triangles };
  });
}
/** Everything in one picture: any place used twice, by one piece or by two. */
function twice(mesh: Mesh) {
  const all = pieces(mesh);
  let base = 0;
  const uv: number[] = [];
  const triangles: number[] = [];
  for (const p of all) {
    for (const i of Array.from(p.triangles)) triangles.push(i + base);
    for (const v of p.uv) uv.push(v);
    base += p.uv.length / 2;
  }
  return overlaps({ uv: Float64Array.from(uv), triangles }, 1024);
}

const box = shape("box", [2, 2, 2]);
const shapes: [string, () => Mesh, number, number][] = [
  // Name, mesh, most pieces, most stretch in per cent.
  ["box", () => box, 4, 0.1],
  ["cylinder", () => shape("cylinder", [2, 4, 2], 32), 3, 0.2],
  ["cone", () => shape("cone", [2, 3, 2], 32), 3, 0.2],
  ["sphere", () => shape("sphere", [2, 2, 2], 32), 3, 16],
  ["torus", () => shape("torus", [4, 1, 4], 32), 4, 16],
  ["capsule", () => shape("capsule", [2, 5, 2], 24), 4, 16],
  [
    "rounded box",
    () => bevel(box, everything(box, "edge"), { width: 0.2, segments: 3 }).mesh,
    6,
    6,
  ],
  [
    "drilled plate",
    () =>
      combine(shape("box", [4, 2, 4]), shape("cylinder", [2, 4, 2], 32), "subtract").mesh as Mesh,
    7,
    0.5,
  ],
];

describe("unwrapping", () => {
  it.each(shapes)(
    "lays a %s flat without overlaps",
    (_, make, most, stretch) => {
      const done = unwrap(make());
      const { mesh } = done;
      expect(meshIssues(mesh)).toEqual([]);
      expect(done.pieces).toBeLessThanOrEqual(most);
      expect(done.stretch).toBeLessThan(stretch);
      expect(done.filled).toBeGreaterThan(0.5);
      for (const v of mesh.uv!) expect(v >= 0 && v <= 1).toBe(true);
      expect(twice(mesh)).toBe(false);
      // No triangle is turned over.
      for (const { uv, triangles } of pieces(mesh)) {
        for (let t = 0; t < triangles.length; t += 3) {
          const [a, b, c] = [triangles[t]! * 2, triangles[t + 1]! * 2, triangles[t + 2]! * 2];
          const area =
            (uv[b]! - uv[a]!) * (uv[c + 1]! - uv[a + 1]!) -
            (uv[b + 1]! - uv[a + 1]!) * (uv[c]! - uv[a]!);
          expect(area).toBeGreaterThan(-1e-9);
        }
      }
      // The cuts it made give the same pieces again.
      expect(unwrap(mesh, { marked: true }).pieces).toBe(done.pieces);
    },
    60_000,
  );

  it("cuts along marked seams, and gives every closed piece what it still needs", () => {
    const tube = shape("cylinder", [2, 4, 2], 24);
    const clean = tube.with({ marks: tube.marks.map((m) => m & ~SEAM) });
    const done = unwrap(clean, { marked: true });
    // One cut opens it; laid flat it would lie over itself, which asks for a second piece.
    expect(done.pieces).toBeLessThanOrEqual(2);
    expect(twice(done.mesh)).toBe(false);
    const rings = clean
      .edges()
      .filter((h) => clean.sides(clean.faceOf[h]!) !== clean.sides(clean.faceOf[clean.twin[h]!]!));
    const cut = mark(clean, { mode: "edge", ids: rings }, "seam", true);
    expect(unwrap(cut, { marked: true }).pieces).toBe(3);
  }, 60_000);

  it("stops when asked", () => {
    expect(() => unwrap(shape("sphere", [2, 2, 2], 32), { stop: () => true })).toThrow(/Stopped/);
  });
});

describe("flattening", () => {
  it("stretches far less than an even spread over a circle, and flips nothing", () => {
    const ball = shape("sphere", [2, 2, 2], 32);
    const half = Array.from({ length: ball.faceCount }, (_, f) => f).filter((f) =>
      ball.loop(f).every((p) => ball.point(p)[1] > -0.01),
    );
    const { sheet } = open(ball, half, new Set());
    const plain = stretchOf(sheet, circle(sheet));
    const { stretch } = flatten(sheet);
    // Lambert's map of half a ball, which keeps areas, comes to 26 % by this measure.
    expect(asPercent(stretch.mean) * 2).toBeLessThan(asPercent(plain.mean));
    expect(asPercent(stretch.mean)).toBeLessThan(21);
    expect(stretch.worst).toBeLessThan(plain.worst);
  });
});

describe("packing", () => {
  const ring = (n: number, r: number, inner: number): Piece => {
    const uv: number[] = [];
    const triangles: number[] = [];
    for (let i = 0; i < n; i++) {
      // Three quarters of a ring: a hollow that small pieces fit into.
      const a = (i / (n - 1)) * Math.PI * 1.5;
      uv.push(Math.cos(a) * r, Math.sin(a) * r, Math.cos(a) * inner, Math.sin(a) * inner);
      if (i) triangles.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1);
    }
    return { uv: Float64Array.from(uv), triangles };
  };
  const mixed = Array.from({ length: 60 }, (_, i) => ring(16, 1 + (i % 7) * 0.4, (i % 3) * 0.3));

  /** Rows of boxes by height, the usual simple way, `room` apart. */
  function shelves(list: Piece[], room = 0): number {
    const boxes = list
      .map((p) => upright(p.uv))
      .map((b) => ({ width: b.width + room, height: b.height + room }))
      .sort((a, b) => b.height - a.height);
    const total = boxes.reduce((s, b) => s + b.width * b.height, 0);
    let best = Infinity;
    for (let w = Math.sqrt(total); w < Math.sqrt(total) * 1.6; w *= 1.02) {
      let [x, y, row] = [0, 0, 0];
      for (const b of boxes) {
        if (x + b.width > w) {
          y += row;
          x = 0;
          row = 0;
        }
        x += b.width;
        row = Math.max(row, b.height);
      }
      best = Math.min(best, Math.max(w, y + row));
    }
    return best;
  }

  it("covers more of the picture than rows of boxes do", () => {
    const { uv, filled } = pack(mixed);
    const area = mixed.reduce((s, p) => s + areaOfPiece(p), 0);
    const simple = area / shelves(mixed, shelves(mixed) / 256) ** 2;
    expect(filled).toBeGreaterThan(simple * 1.15);
    const all: Piece = { uv: Float64Array.from(uv.flatMap((u) => [...u])), triangles: [] };
    const triangles: number[] = [];
    let base = 0;
    mixed.forEach((p, i) => {
      for (const t of Array.from(p.triangles)) triangles.push(t + base);
      base += uv[i]!.length / 2;
    });
    expect(overlaps({ ...all, triangles }, 1024)).toBe(false);
  });
  const areaOfPiece = ({ uv, triangles }: Piece) => {
    let sum = 0;
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [triangles[t]! * 2, triangles[t + 1]! * 2, triangles[t + 2]! * 2];
      sum += Math.abs(
        (uv[b]! - uv[a]!) * (uv[c + 1]! - uv[a + 1]!) -
          (uv[b + 1]! - uv[a + 1]!) * (uv[c]! - uv[a]!),
      );
    }
    return sum / 2;
  };

  it("is the same every time, and moving pieces and packing again keeps their shapes", () => {
    const { mesh } = unwrap(box);
    expect(unwrap(box).mesh.uv).toEqual(mesh.uv);
    const { faces } = layoutPieces(mesh);
    const moved = movePieces(mesh, faces[0]!, { by: [0.4, 0.2], turn: 30 });
    expect(layoutPieces(moved).faces).toHaveLength(faces.length);
    const again = repack(moved);
    expect(twice(again.mesh)).toBe(false);
    expect(again.filled).toBeGreaterThan(0.5);
  });
});
