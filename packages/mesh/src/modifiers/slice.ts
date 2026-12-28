import { Draft, type FaceDraft, type Mesh } from "../mesh.ts";
import { triangulate } from "../surface.ts";
import { cross, dot, type V3 } from "../vec.ts";

/**
 * Puts edges into a surface where flat cuts meet it, so that it can bend there. The surface itself
 * stays as it is. Cuts are given by their distance along `way`, a direction of length 1.
 */
export function slice(mesh: Mesh, way: V3, cuts: readonly number[]): Mesh {
  const draft = new Draft(mesh);
  const at: number[] = [];
  for (let p = 0; p < mesh.pointCount; p++) at.push(dot(mesh.point(p), way));
  let [low, high] = [Infinity, -Infinity];
  for (const v of at) [low, high] = [Math.min(low, v), Math.max(high, v)];
  const near = (high - low) * 1e-7;
  // Points almost on a cut belong to it, or there would be slivers.
  const side = (p: number, cut: number) =>
    Math.abs(at[p]! - cut) <= near ? 0 : at[p]! < cut ? -1 : 1;

  // Which cuts run through a face, by halving instead of trying all.
  const sorted = [...cuts].sort((a, b) => a - b);
  const firstAbove = (v: number) => {
    let [a, b] = [0, sorted.length];
    while (a < b) {
      const m = (a + b) >> 1;
      if (sorted[m]! > v) b = m;
      else a = m + 1;
    }
    return a;
  };
  const made = new Map<string, number>();
  const pointOn = (a: number, b: number, k: number): number => {
    const key = a < b ? `${a},${b},${k}` : `${b},${a},${k}`;
    let id = made.get(key);
    if (id === undefined) {
      // Always from the same end, so that both faces get the same place.
      const [from, to] = a < b ? [a, b] : [b, a];
      const t = (sorted[k]! - at[from]!) / (at[to]! - at[from]!);
      const [p, q] = [draft.point(from), draft.point(to)];
      id = draft.add([0, 1, 2].map((c) => p[c]! + (q[c]! - p[c]!) * t) as V3);
      at.push(sorted[k]!);
      made.set(key, id);
    }
    return id;
  };

  const count = draft.faces.length;
  for (let f = 0; f < count; f++) {
    const face = draft.faces[f]!;
    const reach = face.points.map((p) => at[p]!);
    const [min, max] = [Math.min(...reach), Math.max(...reach)];
    const [from, to] = [firstAbove(min + near), firstAbove(max - near)];
    if (from >= to) continue;
    draft.faces[f] = null;
    let parts = simple(draft, face, sorted.slice(from, to), side);
    for (let k = from; k < to; k++) {
      const cut = sorted[k]!;
      parts = parts.flatMap((part) =>
        split(
          part,
          (p) => side(p, cut),
          (a, b) => pointOn(a, b, k),
          at,
          cut,
        ),
      );
    }
    parts.forEach((part, i) => {
      if (i === 0) draft.faces[f] = part;
      else draft.face(part);
    });
  }
  return draft.build().mesh;
}

/** A hollow face that a cut would meet more than twice goes in as triangles. */
function simple(
  draft: Draft,
  face: FaceDraft,
  cuts: readonly number[],
  side: (p: number, cut: number) => number,
): FaceDraft[] {
  if (face.points.length === 3) return [face];
  const twice = cuts.every((cut) => {
    let changes = 0;
    let on = 0;
    let last = 0;
    let first = 0;
    for (const p of face.points) {
      const s = side(p, cut);
      if (s === 0) {
        on++;
        continue;
      }
      if (last && s !== last) changes++;
      last = s;
      first ||= s;
    }
    if (first !== last) changes++;
    return changes <= 2 && on <= 2;
  });
  if (twice) return [face];
  const loop = face.points.map((p) => draft.point(p));
  let n: V3 = [0, 0, 0];
  const o = loop[0]!;
  const from = (p: V3): V3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  loop.forEach((p, i) => {
    const c = cross(from(p), from(loop[(i + 1) % loop.length]!));
    n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
  });
  const size = Math.hypot(...n) || 1;
  const sides = new Map(
    face.points.map((p, i) => [`${p},${face.points[(i + 1) % loop.length]}`, i]),
  );
  return triangulate(loop, [n[0] / size, n[1] / size, n[2] / size]).map((t) => ({
    ...face,
    points: t.map((i) => face.points[i]!),
    uv: face.uv && t.flatMap((i) => [face.uv![i * 2]!, face.uv![i * 2 + 1]!]),
    marks: t.map((i, k) => {
      const edge = sides.get(`${face.points[i]},${face.points[t[(k + 1) % 3]!]}`);
      return edge === undefined ? 0 : (face.marks?.[edge] ?? 0);
    }),
  }));
}

/** Both halves of a face that a cut meets at two places. */
function split(
  face: FaceDraft,
  side: (p: number) => number,
  pointOn: (a: number, b: number) => number,
  at: readonly number[],
  cut: number,
): FaceDraft[] {
  const s = face.points.map(side);
  if (!s.includes(-1) || !s.includes(1)) return [face];
  const halves = [-1, 1].map((want) => {
    const [points, uv, marks]: [number[], number[], number[]] = [[], [], []];
    const n = s.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const [a, b] = [face.points[i]!, face.points[j]!];
      const mark = face.marks?.[i] ?? 0;
      const leaves = s[i] !== want && s[j] !== want;
      if (s[i] === want || s[i] === 0) {
        points.push(a);
        // Along the cut there is a new edge.
        marks.push(s[i] === 0 && leaves && s[j] !== 0 ? 0 : mark);
        if (face.uv) uv.push(face.uv[i * 2]!, face.uv[i * 2 + 1]!);
      }
      if (s[i]! * s[j]! < 0) {
        const id = pointOn(a, b);
        points.push(id);
        marks.push(s[j] === want ? mark : 0);
        if (face.uv) {
          const t = (cut - at[a]!) / (at[b]! - at[a]!);
          for (const c of [0, 1]) {
            uv.push(face.uv[i * 2 + c]! + (face.uv[j * 2 + c]! - face.uv[i * 2 + c]!) * t);
          }
        }
      }
    }
    return { ...face, points, marks, uv: face.uv && uv };
  });
  return halves.filter((h) => h.points.length >= 3);
}
