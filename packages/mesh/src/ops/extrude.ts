import { Draft, type FaceDraft, faceOf, type Mesh, MeshError } from "../mesh.ts";
import { facesOf, type Picked } from "../select.ts";
import { faceArea, faceNormal } from "../surface.ts";
import {
  add,
  cross,
  distance,
  dot,
  length,
  scale,
  solveOffset,
  sub,
  unit,
  type V3,
} from "../vec.ts";

export interface Edited {
  mesh: Mesh;
  picked: Picked;
}

/** One new point of a detached part: the corners it now carries. */
interface Lifted {
  id: number;
  point: number;
  corners: number[];
}
interface Detached {
  draft: Draft;
  lifted: Lifted[];
  /** Half-edges along the edge of the part. */
  rim: number[];
  /** Point a half-edge of the part starts at now. */
  at(h: number): number;
}

/**
 * Takes picked faces off along their edge and gives the edge new points. The gap is not closed yet.
 * Around a point each run of joined picked faces gets a point of its own, so that faces which only
 * touch at a corner part cleanly.
 */
function detach(mesh: Mesh, faces: readonly number[], single: boolean): Detached {
  const draft = new Draft(mesh);
  const part = new Uint8Array(mesh.faceCount);
  for (const f of faces) part[f] = 1;
  const rimOf = (h: number) => {
    const t = mesh.twin[h]!;
    return single || t < 0 || !part[mesh.faceOf[t]!];
  };
  const now = new Map<number, number>();
  const lifted: Lifted[] = [];
  const rim: number[] = [];
  const done = new Set<number>();
  for (const f of faces) {
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      if (rimOf(h)) rim.push(h);
      if (done.has(h)) continue;
      // The run of joined corners around this point.
      const run = [h];
      let whole = false;
      for (let at = h; !rimOf(mesh.prev(at)); ) {
        at = mesh.twin[mesh.prev(at)]!;
        if (at === h) {
          whole = true;
          break;
        }
        run.push(at);
      }
      if (!whole) {
        for (let at = h; !rimOf(at); ) {
          at = mesh.next(mesh.twin[at]!);
          run.unshift(at);
        }
      }
      const point = mesh.from(h);
      const id = whole ? point : draft.add(mesh.point(point));
      for (const c of run) {
        done.add(c);
        now.set(c, id);
      }
      lifted.push({ id, point, corners: run });
    }
  }
  const at = (h: number) => now.get(h)!;
  for (const f of faces) {
    const face = draft.faces[f]!;
    face.points = face.points.map((_, i) => at(mesh.starts[f]! + i));
  }
  return { draft, lifted, rim, at };
}

const uvOf = (mesh: Mesh, h: number): [number, number] => [mesh.uv![h * 2]!, mesh.uv![h * 2 + 1]!];

/** Height of a wall over its base; an edge of no length has no texture to go on with. */
const riseOf = (height: number, base: number) =>
  base > 1e-9 ? Math.max(-1000, Math.min(1000, height / base)) : 0;

/** Faces that close the gap. The texture of each goes on straight from the edge it stands on. */
function walls(mesh: Mesh, { draft, rim, at }: Detached): number[] {
  return rim.map((h) => {
    const e = mesh.next(h);
    const [a, b, c, d] = [mesh.from(h), mesh.to(h), at(e), at(h)];
    const f = mesh.faceOf[h]!;
    const wall: FaceDraft = {
      points: [a, b, c, d],
      marks: [mesh.marks[h]!, 0, mesh.marks[h]!, 0],
      material: mesh.material[f]!,
      smooth: mesh.smooth[f] === 1,
    };
    if (mesh.uv) {
      const [p, q] = [uvOf(mesh, h), uvOf(mesh, e)];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const rise = riseOf(
        distance(draft.point(d), mesh.point(a)),
        distance(mesh.point(a), mesh.point(b)),
      );
      wall.uv = [
        ...p,
        ...q,
        q[0] - dy * rise,
        q[1] + dx * rise,
        p[0] - dy * rise,
        p[1] + dx * rise,
      ];
    }
    return draft.face(wall);
  });
}

const mustHaveFaces = (mesh: Mesh, picked: Picked) => {
  const faces = facesOf(mesh, picked);
  if (!faces.length) throw new MeshError("Pick a face first.");
  return faces;
};
/** Faces that lie as picked before and after: the ids of the first `count` faces do not move. */
const finish = (draft: Draft, faces: readonly number[]): Edited => {
  const { mesh, face } = draft.build();
  return { mesh, picked: { mode: "face", ids: faces.map((f) => face[f]!).filter((f) => f >= 0) } };
};

export interface ExtrudeOptions {
  /** Along the direction of the faces; negative goes inwards. */
  distance: number;
  /**
   * `together`: every joined part moves straight. `outwards`: each face moves along its own
   * direction and walls keep an even thickness. `single`: every face by itself.
   */
  way?: "together" | "outwards" | "single";
}

/** Pulls faces out of the surface, or open edges into new faces. */
export function extrude(mesh: Mesh, picked: Picked, options: ExtrudeOptions): Edited {
  if (picked.mode === "edge" && !facesOf(mesh, picked).length)
    return extrudeEdges(mesh, picked, options);
  const { distance: by, way = "together" } = options;
  const faces = mustHaveFaces(mesh, picked);
  const part = detach(mesh, faces, way === "single");
  const straight = way === "together" ? directions(mesh, faces) : null;
  for (const { id, point, corners } of part.lifted) {
    const move = straight
      ? straight.get(mesh.faceOf[corners[0]!]!)!
      : evenOffset(corners.map((h) => faceNormal(mesh, mesh.faceOf[h]!)));
    part.draft.move(id, add(mesh.point(point), move, by));
  }
  walls(mesh, part);
  return finish(part.draft, faces);
}

/** The mean direction of each joined part, by face. */
function directions(mesh: Mesh, faces: readonly number[]): Map<number, V3> {
  const part = new Set(faces);
  const out = new Map<number, V3>();
  for (const first of faces) {
    if (out.has(first)) continue;
    const group = [first];
    const seen = new Set(group);
    let sum: V3 = [0, 0, 0];
    for (const f of group) {
      sum = add(sum, faceNormal(mesh, f), faceArea(mesh, f) || 1e-12);
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
        const t = mesh.twin[h]!;
        const g = t < 0 ? -1 : mesh.faceOf[t]!;
        if (g < 0 || !part.has(g) || seen.has(g)) continue;
        seen.add(g);
        group.push(g);
      }
    }
    const way = unit(sum, faceNormal(mesh, first));
    for (const f of group) out.set(f, way);
  }
  return out;
}

/**
 * The step that moves every given plane by one: a wall keeps its thickness around corners. Very
 * sharp corners stop at four times the thickness.
 */
export function evenOffset(normals: readonly V3[]): V3 {
  const rows = normals.filter((n) => dot(n, n) > 0.5).map((n) => ({ n, value: 1 }));
  const step = solveOffset(rows);
  const size = length(step);
  return size > 4 ? scale(step, 4 / size) : step;
}

function extrudeEdges(mesh: Mesh, picked: Picked, { distance: by }: ExtrudeOptions): Edited {
  const open = picked.ids.filter((h) => mesh.twin[h]! < 0);
  if (!open.length) throw new MeshError("Only faces and open edges can be extruded.");
  const draft = new Draft(mesh);
  const steps = new Map<number, V3[]>();
  for (const h of open) {
    // Onwards, away from the face the edge belongs to.
    const along = unit(sub(mesh.point(mesh.to(h)), mesh.point(mesh.from(h))));
    const away = unit(cross(along, faceNormal(mesh, mesh.faceOf[h]!)));
    for (const p of [mesh.from(h), mesh.to(h)]) steps.set(p, [...(steps.get(p) ?? []), away]);
  }
  const moved = new Map<number, number>();
  for (const [p, ways] of steps) moved.set(p, draft.add(add(mesh.point(p), evenOffset(ways), by)));
  const pairs = open.map((h) => {
    const [a, b] = [mesh.from(h), mesh.to(h)];
    const f = mesh.faceOf[h]!;
    const [c, d] = [moved.get(a)!, moved.get(b)!];
    const wall: FaceDraft = {
      points: [b, a, c, d],
      material: mesh.material[f]!,
      smooth: mesh.smooth[f] === 1,
    };
    if (mesh.uv) {
      const [p, q] = [uvOf(mesh, h), uvOf(mesh, mesh.next(h))];
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const rise = riseOf(by, distance(mesh.point(a), mesh.point(b)));
      wall.uv = [
        ...q,
        ...p,
        p[0] + dy * rise,
        p[1] - dx * rise,
        q[0] + dy * rise,
        q[1] - dx * rise,
      ];
    }
    draft.face(wall);
    return [c, d] as const;
  });
  const { mesh: next, point } = draft.build();
  const ids = pairs.flatMap(([c, d]) => {
    const h = next.find(point[c]!, point[d]!);
    return h < 0 ? [] : [next.edge(h)];
  });
  return { mesh: next, picked: { mode: "edge", ids } };
}

export interface InsetOptions {
  amount: number;
  /** Raises or sinks the inner faces. */
  depth?: number;
  /** Every face by itself instead of the outline of all. */
  single?: boolean;
}

/** A smaller copy of the faces inside themselves, with a rim of even width. */
export function inset(mesh: Mesh, picked: Picked, options: InsetOptions): Edited {
  const { amount, depth = 0, single = false } = options;
  const faces = mustHaveFaces(mesh, picked);
  const part = detach(mesh, faces, single);
  const rim = new Set(part.rim);
  const steps = new Map<number, V3>();
  const lifts = new Map<number, V3>();
  for (const { id, corners } of part.lifted) {
    const rows: { n: V3; value: number; weight?: number }[] = [];
    const normals: V3[] = [];
    for (const h of corners) {
      const n = faceNormal(mesh, mesh.faceOf[h]!);
      normals.push(n);
      // Stay on the surface; keep the same distance from every edge of the outline.
      rows.push({ n, value: 0 });
      for (const e of [h, mesh.prev(h)]) {
        if (!rim.has(e)) continue;
        const along = unit(sub(mesh.point(mesh.to(e)), mesh.point(mesh.from(e))));
        const inwards = unit(cross(n, along));
        if (dot(inwards, inwards) > 0.5) rows.push({ n: inwards, value: 1 });
      }
    }
    const onRim = rows.some((r) => r.value !== 0);
    const step = onRim ? solveOffset(rows) : ([0, 0, 0] as V3);
    const size = length(step);
    steps.set(id, size > 20 ? scale(step, 20 / size) : step);
    lifts.set(id, evenOffset(normals));
  }
  // No edge may turn over: the widest inset that still leaves every edge its direction.
  let widest = Infinity;
  for (const f of faces) {
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      const line = sub(mesh.point(mesh.to(h)), mesh.point(mesh.from(h)));
      const size = length(line);
      if (size < 1e-12) continue;
      const step = sub(steps.get(part.at(mesh.next(h)))!, steps.get(part.at(h))!);
      const shrinks = -dot(step, line) / size;
      if (shrinks > 1e-9) widest = Math.min(widest, size / shrinks);
    }
  }
  const by = Math.min(amount, widest * 0.999);
  for (const { id, point } of part.lifted) {
    part.draft.move(id, add(add(mesh.point(point), steps.get(id)!, by), lifts.get(id)!, depth));
  }
  if (mesh.uv) {
    for (const f of faces) {
      part.draft.faces[f]!.uv = faceOf(mesh, f).points.flatMap((_, i) =>
        slideUv(mesh, mesh.starts[f]! + i, scale(steps.get(part.at(mesh.starts[f]! + i))!, by)),
      );
    }
  }
  const made = walls(mesh, part);
  if (mesh.uv) {
    // The rim shows the part of the texture the inner face gave up.
    made.forEach((wall, i) => {
      const h = part.rim[i]!;
      const e = mesh.next(h);
      const inner = (c: number) => slideUv(mesh, c, scale(steps.get(part.at(c))!, by));
      part.draft.faces[wall]!.uv = [...uvOf(mesh, h), ...uvOf(mesh, e), ...inner(e), ...inner(h)];
    });
  }
  return finish(part.draft, faces);
}

/** Where the texture is after a corner has moved within its face. */
export function slideUv(mesh: Mesh, h: number, step: V3): [number, number] {
  const [e, d] = [mesh.next(h), mesh.prev(h)];
  const p = mesh.point(mesh.from(h));
  const a = sub(mesh.point(mesh.from(e)), p);
  const b = sub(mesh.point(mesh.from(d)), p);
  const uv = uvOf(mesh, h);
  const [aa, ab, bb] = [dot(a, a), dot(a, b), dot(b, b)];
  const det = aa * bb - ab * ab;
  if (det <= 1e-12 * aa * bb) return uv;
  const [sa, sb] = [dot(step, a), dot(step, b)];
  const [s, t] = [(sa * bb - sb * ab) / det, (sb * aa - sa * ab) / det];
  const [ua, ub] = [uvOf(mesh, e), uvOf(mesh, d)];
  return [
    uv[0] + (ua[0] - uv[0]) * s + (ub[0] - uv[0]) * t,
    uv[1] + (ua[1] - uv[1]) * s + (ub[1] - uv[1]) * t,
  ];
}
