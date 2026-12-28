import { Draft, type FaceDraft, type Mesh, MeshError } from "../mesh.ts";
import { edgeRing, link, type Picked, rungEdge, rungEnds } from "../select.ts";
import { mix, type V3 } from "../vec.ts";
import type { Edited } from "./extrude.ts";

const mixUv = (uv: readonly number[], a: number, b: number, t: number): [number, number] => [
  uv[a * 2]! + (uv[b * 2]! - uv[a * 2]!) * t,
  uv[a * 2 + 1]! + (uv[b * 2 + 1]! - uv[a * 2 + 1]!) * t,
];

/** New points on edges, in the order from the edge's smaller half-edge. */
type Splits = Map<number, { ids: number[]; at: number[] }>;

/** Puts the new points of its edges into a face, with the texture between the old corners. */
function withSplits(
  face: FaceDraft,
  edges: readonly (number | null)[],
  mesh: Mesh,
  splits: Splits,
): FaceDraft {
  const points: number[] = [];
  const uv: number[] = [];
  const marks: number[] = [];
  const n = face.points.length;
  face.points.forEach((p, i) => {
    const mark = face.marks?.[i] ?? 0;
    points.push(p);
    marks.push(mark);
    if (face.uv) uv.push(face.uv[i * 2]!, face.uv[i * 2 + 1]!);
    const e = edges[i];
    const split = e === null || e === undefined ? undefined : splits.get(e);
    if (!split) return;
    const forward = mesh.from(e!) === p;
    const order = split.ids.map((_, k) => (forward ? k : split.ids.length - 1 - k));
    for (const k of order) {
      points.push(split.ids[k]!);
      marks.push(mark);
      if (face.uv) {
        const t = forward ? split.at[k]! : 1 - split.at[k]!;
        uv.push(...mixUv(face.uv, i, (i + 1) % n, t));
      }
    }
  });
  return { ...face, points, marks, uv: face.uv && uv };
}

export interface LoopCutOptions {
  count?: number;
  /** -1 to 1: towards one side or the other. */
  slide?: number;
}

/** Cuts the ring of four-sided faces that an edge lies across. */
export function loopCut(mesh: Mesh, edge: number, options: LoopCutOptions = {}): Edited {
  const count = Math.max(1, Math.min(200, Math.round(options.count ?? 1)));
  const slide = Math.max(-1, Math.min(1, options.slide ?? 0)) * 0.999;
  if (!(edge >= 0 && edge < mesh.cornerCount)) throw new MeshError("Pick an edge to cut across.");
  const ring = edgeRing(mesh, edge);
  if (!ring.faces.length) throw new MeshError("A loop cut needs faces with four sides.");
  const draft = new Draft(mesh);
  const splits: Splits = new Map();
  /** New points of each rung from its start to its end. */
  const cuts = ring.rungs.map((rung) => {
    const [a, b] = rungEnds(mesh, rung);
    const at = Array.from({ length: count }, (_, i) => (i + 1 + slide) / (count + 1));
    const ids = at.map((t) => draft.add(mix(mesh.point(a), mesh.point(b), t)));
    const e = rungEdge(mesh, rung);
    const forward = mesh.from(e) === a;
    splits.set(e, {
      ids: forward ? ids : [...ids].reverse(),
      at: forward ? at : at.map((t) => 1 - t).reverse(),
    });
    return ids;
  });
  const lines: [number, number][] = [];
  const crossed = new Set(ring.faces);
  ring.faces.forEach((f, i) => {
    const one = ring.rungs[i]!;
    const [a] = rungEnds(mesh, one);
    const face = draft.faces[f]!;
    // Which side of the face the first rung is, and whether the face runs along it.
    const start = mesh.starts[f]!;
    let s = 0;
    while (mesh.edge(start + s) !== rungEdge(mesh, one)) s++;
    const along = mesh.from(start + s) === a;
    const q = [0, 1, 2, 3].map((k) => (s + k) % 4) as [number, number, number, number];
    // Corners of the face at the start and end of the first rung, then of the second.
    const [ka, kb, kd, kc] = along ? [q[0], q[1], q[2], q[3]] : [q[1], q[0], q[3], q[2]];
    const [near, far] = [cuts[i]!, cuts[(i + 1) % cuts.length]!];
    const p = face.points;
    const m = face.marks!;
    const oneLine = [p[ka]!, ...near, p[kb]!];
    const twoLine = [p[kc]!, ...far, p[kd]!];
    const t = [0, ...near.map((_, k) => (k + 1 + slide) / (count + 1)), 1];
    draft.faces[f] = null;
    for (let k = 0; k <= count; k++) {
      const loop = [oneLine[k]!, oneLine[k + 1]!, twoLine[k + 1]!, twoLine[k]!];
      const sideMark = (corner: number) => m[corner]!;
      // Marks of: the first rung, the side at `b`, the second rung, the side at `a`.
      const [mOne, mB, mTwo, mA] = along
        ? [sideMark(q[0]), sideMark(q[1]), sideMark(q[2]), sideMark(q[3])]
        : [sideMark(q[0]), sideMark(q[3]), sideMark(q[2]), sideMark(q[1])];
      let marks = [mOne, k === count ? mB : 0, mTwo, k === 0 ? mA : 0];
      let points = loop;
      let uv = face.uv && [
        ...mixUv(face.uv, ka, kb, t[k]!),
        ...mixUv(face.uv, ka, kb, t[k + 1]!),
        ...mixUv(face.uv, kc, kd, t[k + 1]!),
        ...mixUv(face.uv, kc, kd, t[k]!),
      ];
      if (!along) {
        // The face runs the other way, and so do its parts.
        points = [loop[1]!, loop[0]!, loop[3]!, loop[2]!];
        marks = [marks[0]!, marks[3]!, marks[2]!, marks[1]!];
        uv = uv && [uv[2]!, uv[3]!, uv[0]!, uv[1]!, uv[6]!, uv[7]!, uv[4]!, uv[5]!];
      }
      const part: FaceDraft = { ...face, points, marks, uv };
      // The two outer sides of the face may be cut too, where the ring crosses itself.
      const outer = points.map((x, j) => {
        const e = link(mesh, x, points[(j + 1) % 4]!);
        return x < mesh.pointCount && points[(j + 1) % 4]! < mesh.pointCount && e >= 0 ? e : null;
      });
      draft.face(withSplits(part, outer, mesh, splits));
    }
    for (let k = 0; k < count; k++) lines.push([near[k]!, far[k]!]);
  });
  // Where the ring ends at a face with other than four sides, that face takes the points in.
  const touched = new Set<number>();
  for (const e of splits.keys()) {
    for (const h of [e, mesh.twin[e]!]) if (h >= 0) touched.add(mesh.faceOf[h]!);
  }
  for (const f of touched) {
    if (crossed.has(f)) continue;
    const from = mesh.starts[f]!;
    const edges = Array.from({ length: mesh.sides(f) }, (_, i) => mesh.edge(from + i));
    draft.faces[f] = withSplits(draft.faces[f]!, edges, mesh, splits);
  }
  const { mesh: next, point } = draft.build();
  const ids = lines.flatMap(([a, b]) => {
    const e = link(next, point[a]!, point[b]!);
    return e < 0 ? [] : [e];
  });
  return { mesh: next, picked: { mode: "edge", ids: [...new Set(ids)].sort((a, b) => a - b) } };
}

/** Puts a point in the middle of every picked edge and divides the faces that have them. */
export function subdivide(mesh: Mesh, picked: Picked, faces: readonly number[]): Edited {
  const edges = new Set<number>();
  const whole = new Set(faces);
  if (whole.size) {
    for (const f of whole) {
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) edges.add(mesh.edge(h));
    }
  } else if (picked.mode === "edge") for (const e of picked.ids) edges.add(e);
  if (!edges.size) throw new MeshError("Pick a face or an edge first.");
  const draft = new Draft(mesh);
  const splits: Splits = new Map();
  for (const e of edges) {
    const middle = mix(mesh.point(mesh.from(e)), mesh.point(mesh.to(e)), 0.5);
    splits.set(e, { ids: [draft.add(middle)], at: [0.5] });
  }
  const made: number[] = [];
  for (let f = 0; f < mesh.faceCount; f++) {
    const from = mesh.starts[f]!;
    const n = mesh.sides(f);
    const own = Array.from({ length: n }, (_, i) => mesh.edge(from + i));
    if (!own.some((e) => splits.has(e))) continue;
    const face = draft.faces[f]!;
    const full = withSplits(face, own, mesh, splits);
    if (!whole.has(f)) {
      draft.faces[f] = full;
      continue;
    }
    let sum: V3 = [0, 0, 0];
    for (const p of face.points) sum = sum.map((v, k) => v + mesh.point(p)[k]! / n) as V3;
    const centre = draft.add(sum);
    const uvCentre: [number, number] = [0, 0];
    if (face.uv) {
      for (let i = 0; i < n; i++) {
        uvCentre[0] += face.uv[i * 2]! / n;
        uvCentre[1] += face.uv[i * 2 + 1]! / n;
      }
    }
    draft.faces[f] = null;
    for (let i = 0; i < n; i++) {
      const [c, after, before] = [i * 2, i * 2 + 1, (i * 2 + 2 * n - 1) % (2 * n)];
      made.push(
        draft.face({
          ...face,
          points: [full.points[c]!, full.points[after]!, centre, full.points[before]!],
          marks: [full.marks![c]!, 0, 0, full.marks![before]!],
          uv: full.uv && [
            ...full.uv.slice(c * 2, c * 2 + 2),
            ...full.uv.slice(after * 2, after * 2 + 2),
            ...uvCentre,
            ...full.uv.slice(before * 2, before * 2 + 2),
          ],
        }),
      );
    }
  }
  const built = draft.build();
  if (made.length) {
    return { mesh: built.mesh, picked: { mode: "face", ids: made.map((f) => built.face[f]!) } };
  }
  const ids = [...splits].flatMap(
    ([
      e,
      {
        ids: [m],
      },
    ]) =>
      [mesh.from(e), mesh.to(e)].map((p) => link(built.mesh, built.point[p]!, built.point[m!]!)),
  );
  return { mesh: built.mesh, picked: { mode: "edge", ids: ids.filter((e) => e >= 0) } };
}
