import { Draft, type FaceDraft, type Mesh, MeshError } from "../mesh.ts";
import { borders, edgesOf, facesOf, link, type Picked, pointsOf } from "../select.ts";
import { add, cross, distance, dot, length, scale, sub, unit, type V3 } from "../vec.ts";
import type { Edited } from "./extrude.ts";

/** Removes what is picked. `dissolve` keeps the surface and only takes the lines or points out. */
export function remove(mesh: Mesh, picked: Picked, dissolve = false): Edited {
  if (!picked.ids.length) throw new MeshError("Nothing is picked.");
  if (dissolve) return dissolved(mesh, picked);
  const gone = new Set<number>();
  if (picked.mode === "face") for (const f of picked.ids) gone.add(f);
  if (picked.mode === "edge") {
    for (const h of picked.ids) {
      gone.add(mesh.faceOf[h]!);
      if (mesh.twin[h]! >= 0) gone.add(mesh.faceOf[mesh.twin[h]!]!);
    }
  }
  if (picked.mode === "point") {
    for (const p of picked.ids) for (const h of mesh.around(p)) gone.add(mesh.faceOf[h]!);
  }
  if (gone.size === mesh.faceCount) throw new MeshError("This would leave nothing.");
  const draft = new Draft(mesh);
  for (const f of gone) draft.faces[f] = null;
  return { mesh: draft.build().mesh, picked: { mode: picked.mode, ids: [] } };
}

/** Joins the faces on both sides of the given edges, where the result has one outline. */
function dissolved(mesh: Mesh, picked: Picked): Edited {
  const inner = new Set<number>();
  if (picked.mode === "edge") for (const e of picked.ids) inner.add(e);
  else if (picked.mode === "face") {
    const part = new Set(picked.ids);
    for (const f of part) {
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
        const t = mesh.twin[h]!;
        if (t >= 0 && part.has(mesh.faceOf[t]!)) inner.add(mesh.edge(h));
      }
    }
  } else for (const p of picked.ids) for (const h of mesh.around(p)) inner.add(mesh.edge(h));
  const { mesh: next, faces } = dissolveEdges(
    mesh,
    inner,
    new Set(picked.mode === "point" ? picked.ids : []),
  );
  return {
    mesh: next,
    picked: picked.mode === "face" ? { mode: "face", ids: faces } : { mode: picked.mode, ids: [] },
  };
}

/**
 * Takes edges out. Groups of faces that would get a hole or meet themselves keep their edges.
 * Points left between two edges go when they were on a removed edge.
 */
export function dissolveEdges(
  mesh: Mesh,
  edges: ReadonlySet<number>,
  also: ReadonlySet<number> = new Set(),
): { mesh: Mesh; faces: number[] } {
  const parent = Int32Array.from({ length: mesh.faceCount }, (_, i) => i);
  const root = (f: number): number => {
    let r = f;
    while (parent[r] !== r) r = parent[r]!;
    for (let at = f; parent[at] !== r; ) {
      const up = parent[at]!;
      parent[at] = r;
      at = up;
    }
    return r;
  };
  for (const e of edges) {
    const t = mesh.twin[e]!;
    if (t >= 0) parent[root(mesh.faceOf[e]!)] = root(mesh.faceOf[t]!);
  }
  const groups = new Map<number, number[]>();
  for (let f = 0; f < mesh.faceCount; f++) {
    const r = root(f);
    const list = groups.get(r);
    if (list) list.push(f);
    else groups.set(r, [f]);
  }
  const draft = new Draft(mesh);
  const spare = new Set(also);
  const made: number[] = [];
  for (const [r, group] of groups) {
    if (group.length < 2) continue;
    const part = new Set(group);
    const within = (h: number) => {
      const t = mesh.twin[h]!;
      return t >= 0 && part.has(mesh.faceOf[t]!) && edges.has(mesh.edge(h));
    };
    const rim: number[] = [];
    for (const f of group) {
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) if (!within(h)) rim.push(h);
    }
    if (rim.length < 3) continue;
    // Around the outline: past removed edges to the next one that stays.
    const loop: number[] = [];
    let at = rim[0]!;
    do {
      loop.push(at);
      at = mesh.next(at);
      while (within(at)) at = mesh.next(mesh.twin[at]!);
    } while (at !== rim[0] && loop.length <= rim.length);
    const points = loop.map((h) => mesh.from(h));
    if (loop.length !== rim.length || new Set(points).size !== points.length) continue;
    for (const f of group) {
      draft.faces[f] = null;
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
        if (within(h)) spare.add(mesh.from(h)).add(mesh.to(h));
      }
    }
    draft.faces[r] = {
      points,
      marks: loop.map((h) => mesh.marks[h]!),
      uv: mesh.uv ? loop.flatMap((h) => [mesh.uv![h * 2]!, mesh.uv![h * 2 + 1]!]) : undefined,
      material: mesh.material[r]!,
      smooth: mesh.smooth[r] === 1,
    };
    made.push(r);
  }
  // A point with only two edges left is a point in the middle of a line.
  const uses = new Map<number, Set<number>>();
  const touching = new Map<number, number[]>();
  draft.faces.forEach((face, f) => {
    if (!face) return;
    face.points.forEach((p, i) => {
      if (!spare.has(p)) return;
      const n = face.points.length;
      const set = uses.get(p) ?? new Set();
      set.add(face.points[(i + 1) % n]!).add(face.points[(i + n - 1) % n]!);
      uses.set(p, set);
      touching.set(p, [...(touching.get(p) ?? []), f]);
    });
  });
  for (const [p, others] of uses) {
    if (others.size !== 2) continue;
    const faces = touching.get(p)!;
    if (faces.some((f) => draft.faces[f]!.points.length <= 3)) continue;
    // Kept where the two neighbours have an edge of their own already.
    const [a, b] = [...others] as [number, number];
    const joined = draftHasEdge(draft, faces, a, b) || link(mesh, a, b) >= 0;
    if (joined) continue;
    for (const f of faces) dropPoint(draft, f, p);
  }
  const built = draft.build();
  return { mesh: built.mesh, faces: made.map((f) => built.face[f]!).filter((f) => f >= 0) };
}
const draftHasEdge = (draft: Draft, faces: readonly number[], a: number, b: number) =>
  faces.some((f) => {
    const p = draft.faces[f]!.points;
    return p.some((x, i) => {
      const y = p[(i + 1) % p.length];
      return (x === a && y === b) || (x === b && y === a);
    });
  });
function dropPoint(draft: Draft, f: number, p: number) {
  const face = draft.faces[f]!;
  const i = face.points.indexOf(p);
  draft.faces[f] = {
    ...face,
    points: face.points.toSpliced(i, 1),
    marks: face.marks?.toSpliced(i, 1),
    uv: face.uv?.toSpliced(i * 2, 2),
  };
}

export type MergeAt = "centre" | "first" | "last";
/** Makes one point of the picked ones. */
export function merge(mesh: Mesh, picked: Picked, at: MergeAt = "centre"): Edited {
  const points = pointsOf(mesh, picked);
  if (points.length < 2) throw new MeshError("Pick two or more points.");
  let place: V3 = [0, 0, 0];
  if (at === "centre" || picked.mode !== "point") {
    for (const p of points) place = add(place, mesh.point(p), 1 / points.length);
  } else place = mesh.point(at === "first" ? picked.ids[0]! : picked.ids.at(-1)!);
  const into = points[0]!;
  const map = new Map(points.map((p) => [p, into]));
  return joinPoints(mesh, map, new Map([[into, place]]));
}

/** Joins picked points that are nearer to each other than `within`. */
export function mergeNear(mesh: Mesh, picked: Picked, within: number): Edited & { joined: number } {
  const points = pointsOf(mesh, picked);
  const map = nearPoints(
    points.map((p) => mesh.point(p)),
    within,
  );
  const joined = new Map<number, number>();
  map.forEach((to, i) => {
    if (to !== i) joined.set(points[i]!, points[to]!);
  });
  if (!joined.size) return { mesh, picked, joined: 0 };
  return { ...joinPoints(mesh, joined, new Map()), joined: joined.size };
}

function joinPoints(
  mesh: Mesh,
  into: ReadonlyMap<number, number>,
  places: ReadonlyMap<number, V3>,
): Edited {
  const draft = new Draft(mesh);
  for (const [p, place] of places) draft.move(p, place);
  for (const face of draft.faces) if (face) face.points = face.points.map((p) => into.get(p) ?? p);
  const { mesh: next, point } = draft.build();
  if (!next.faceCount) throw new MeshError("This would leave nothing.");
  const ids = [...new Set(into.values())].map((p) => point[p]!).filter((p) => p >= 0);
  return { mesh: next, picked: { mode: "point", ids: ids.sort((a, b) => a - b) } };
}

/** For each place the number of the first one within reach, itself when there is none. */
export function nearPoints(places: readonly V3[], within: number): Int32Array {
  const out = Int32Array.from(places, (_, i) => i);
  const cell = Math.max(within, 1e-9);
  const grid = new Map<string, number[]>();
  places.forEach((p, i) => {
    const at = p.map((v) => Math.floor(v / cell)) as V3;
    for (let x = -1; x <= 1; x++) {
      for (let y = -1; y <= 1; y++) {
        for (let z = -1; z <= 1; z++) {
          for (const j of grid.get(`${at[0] + x},${at[1] + y},${at[2] + z}`) ?? []) {
            if (distance(places[j]!, p) > within) continue;
            out[i] = j;
            return;
          }
        }
      }
    }
    const key = at.join();
    const list = grid.get(key);
    if (list) list.push(i);
    else grid.set(key, [i]);
  });
  return out;
}

/** The material and shading of the face an edge belongs to. */
const lookOf = (mesh: Mesh, h: number): Pick<FaceDraft, "material" | "smooth"> => ({
  material: mesh.material[mesh.faceOf[h]!]!,
  smooth: mesh.smooth[mesh.faceOf[h]!] === 1,
});

/** Closes holes: every border that is picked whole, or a face across a picked part of one. */
export function fill(mesh: Mesh, picked: Picked): Edited {
  const points = new Set(pointsOf(mesh, picked));
  const draft = new Draft(mesh);
  const made: number[] = [];
  for (const loop of borders(mesh)) {
    const on = loop.map((h) => points.has(mesh.from(h)));
    if (on.filter(Boolean).length < 3) continue;
    // A new face runs against the border. Only the picked points make its corners.
    const corners = loop.filter((_, i) => on[i]).reverse();
    // Neighbours that are not next to each other on the border get an edge across the hole.
    draft.faces.push({ points: corners.map((h) => mesh.from(h)), ...lookOf(mesh, corners[0]!) });
    made.push(draft.faces.length - 1);
  }
  if (!made.length) throw new MeshError("Pick three or more points around a hole.");
  const { mesh: next, face } = draft.build();
  return { mesh: next, picked: { mode: "face", ids: made.map((f) => face[f]!) } };
}

/** Closes every hole. */
export function fillAll(mesh: Mesh): Mesh {
  const loops = borders(mesh);
  if (!loops.length) return mesh;
  const draft = new Draft(mesh);
  for (const loop of loops) {
    draft.face({ points: loop.map((h) => mesh.from(h)).reverse(), ...lookOf(mesh, loop[0]!) });
  }
  return draft.build().mesh;
}

export interface BridgeOptions {
  /** Faces along the way from one edge to the other. */
  segments?: number;
  /** Moves the start of the second outline on by this many points. */
  twist?: number;
  /** 0 is straight; 1 leaves each opening the way its faces point. */
  bulge?: number;
}

/** A tunnel or a skin between two openings, or between two parts of picked faces. */
export function bridge(mesh: Mesh, picked: Picked, options: BridgeOptions = {}): Edited {
  const segments = Math.max(1, Math.min(200, Math.round(options.segments ?? 1)));
  const faces = facesOf(mesh, picked);
  const draft = new Draft(mesh);
  // Walks along the openings, each in the direction of the faces that stay.
  let walks: { points: number[]; closed: boolean; look: Pick<FaceDraft, "material" | "smooth"> }[];
  if (faces.length) {
    const part = new Set(faces);
    const onward = new Map<number, number>();
    const look = new Map<number, Pick<FaceDraft, "material" | "smooth">>();
    for (const f of faces) {
      draft.faces[f] = null;
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
        const t = mesh.twin[h]!;
        if (t >= 0 && part.has(mesh.faceOf[t]!)) continue;
        // The staying face runs the other way.
        onward.set(mesh.to(h), mesh.from(h));
        look.set(mesh.to(h), lookOf(mesh, h));
      }
    }
    walks = chains(onward).map((w) => ({ ...w, look: look.get(w.points[0]!)! }));
  } else {
    const onward = new Map<number, number>();
    const look = new Map<number, Pick<FaceDraft, "material" | "smooth">>();
    for (const h of edgesOf(mesh, picked)) {
      if (mesh.twin[h]! >= 0) continue;
      onward.set(mesh.from(h), mesh.to(h));
      look.set(mesh.from(h), lookOf(mesh, h));
    }
    walks = chains(onward).map((w) => ({ ...w, look: look.get(w.points[0]!)! }));
  }
  if (walks.length !== 2 || walks[0]!.closed !== walks[1]!.closed) {
    throw new MeshError("Pick two openings or two parts to join.");
  }
  const [one, two] = walks as [(typeof walks)[0], (typeof walks)[0]];
  const shared = new Set(one.points);
  if (two.points.some((p) => shared.has(p))) throw new MeshError("The two openings touch.");
  const { closed } = one;
  // Skins run along one opening forwards and along the other backwards.
  const a = one.points;
  let b = [...two.points].reverse();
  const at = (p: number) => mesh.point(p);
  if (closed) {
    b = turned(a.map(at), b.map(at), b);
    const n = b.length;
    const twist = ((Math.round(options.twist ?? 0) % n) + n) % n;
    b = [...b.slice(twist), ...b.slice(0, twist)];
  }
  const rungs = ladder(a.map(at), b.map(at), closed);
  // Two open lines have no direction of their own to leave in.
  const bulge = closed ? (options.bulge ?? 0) : 0;
  const [outA, outB] = [facing([...a].reverse().map(at)), facing(b.map(at))];
  const middle = new Map<string, number>();
  /** Point `k` of `segments` on the way from `a[i]` to `b[j]`. */
  const on = ([i, j]: readonly [number, number], k: number): number => {
    const [p, q] = [a[i % a.length]!, b[j % b.length]!];
    if (k === 0) return p;
    if (k === segments) return q;
    const key = `${p},${q},${k}`;
    let id = middle.get(key);
    if (id === undefined) {
      const t = k / segments;
      const [from, to] = [at(p), at(q)];
      const reach = distance(from, to) * bulge;
      const [ta, tb] = [
        add(scale(sub(to, from), 1 - bulge), outA, reach),
        add(scale(sub(to, from), 1 - bulge), outB, -reach),
      ];
      const [t2, t3] = [t * t, t * t * t];
      const place = [0, 1, 2].map(
        (c) =>
          (2 * t3 - 3 * t2 + 1) * from[c]! +
          (t3 - 2 * t2 + t) * ta[c]! +
          (3 * t2 - 2 * t3) * to[c]! +
          (t3 - t2) * tb[c]!,
      ) as V3;
      id = draft.add(place);
      middle.set(key, id);
    }
    return id;
  };
  const made: number[] = [];
  for (let r = 0; r + 1 < rungs.length; r++) {
    const [now, then] = [rungs[r]!, rungs[r + 1]!];
    for (let k = 0; k < segments; k++) {
      made.push(
        draft.face({
          points: [on(then, k), on(now, k), on(now, k + 1), on(then, k + 1)],
          ...one.look,
        }),
      );
    }
  }
  const { mesh: next, face } = draft.build();
  return {
    mesh: next,
    picked: { mode: "face", ids: made.map((f) => face[f]!).filter((f) => f >= 0) },
  };
}

function chains(onward: ReadonlyMap<number, number>): { points: number[]; closed: boolean }[] {
  const left = new Map(onward);
  const reached = new Set(onward.values());
  const out: { points: number[]; closed: boolean }[] = [];
  const starts = [...[...onward.keys()].filter((p) => !reached.has(p)), ...onward.keys()];
  for (const start of starts) {
    if (!left.has(start)) continue;
    const points = [start];
    let at = start;
    while (left.has(at)) {
      const to = left.get(at)!;
      left.delete(at);
      if (to === start) {
        out.push({ points, closed: true });
        at = -1;
        break;
      }
      points.push(to);
      at = to;
    }
    if (at >= 0) out.push({ points, closed: false });
  }
  return out;
}

/** The direction an opening points to, for an outline that a face closing it would run along. */
function facing(outline: readonly V3[]): V3 {
  let sum: V3 = [0, 0, 0];
  const o = outline[0]!;
  outline.forEach((p, i) => {
    sum = add(sum, cross(sub(p, o), sub(outline[(i + 1) % outline.length]!, o)));
  });
  return unit(sum);
}

/** The second outline from the point where the two lie best beside each other. */
function turned(a: readonly V3[], b: readonly V3[], ids: readonly number[]): number[] {
  const samples = Math.min(64, Math.max(a.length, b.length));
  const [ca, cb] = [a, b].map((l) =>
    l.reduce<V3>((s, p) => add(s, p, 1 / l.length), [0, 0, 0]),
  ) as [V3, V3];
  let [best, least] = [0, Infinity];
  for (let turn = 0; turn < b.length; turn++) {
    let sum = 0;
    for (let s = 0; s < samples; s++) {
      const p = sub(a[Math.floor((s * a.length) / samples)]!, ca);
      const q = sub(b[(turn + Math.floor((s * b.length) / samples)) % b.length]!, cb);
      // By direction, so that openings of different size line up too.
      sum -= dot(p, q) / (length(p) * length(q) || 1);
    }
    if (sum < least - 1e-9) [best, least] = [turn, sum];
  }
  return [...ids.slice(best), ...ids.slice(0, best)];
}

/**
 * Rungs between two outlines: the way through the grid of all pairs with the least length of
 * diagonals (Fuchs, Kedem, Uselton 1977). A step along both at once gives a face with four sides.
 */
function ladder(a: readonly V3[], b: readonly V3[], closed: boolean): [number, number][] {
  const [n, m] = [closed ? a.length : a.length - 1, closed ? b.length : b.length - 1];
  const gap = (i: number, j: number) => distance(a[i % a.length]!, b[j % b.length]!);
  if (n === m) return Array.from({ length: n + 1 }, (_, i) => [i, i]);
  if ((n + 1) * (m + 1) > 4e6) throw new MeshError("These openings have too many points.");
  const w = m + 1;
  const cost = new Float64Array((n + 1) * w).fill(Infinity);
  const step = new Uint8Array((n + 1) * w);
  cost[0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (!i && !j) continue;
      const here = gap(i, j);
      const options = [
        i && j ? cost[(i - 1) * w + j - 1]! + here : Infinity,
        // A triangle counts more, so that they are used only where the numbers differ.
        i ? cost[(i - 1) * w + j]! + here * 1.001 : Infinity,
        j ? cost[i * w + j - 1]! + here * 1.001 : Infinity,
      ];
      const k = options.indexOf(Math.min(...options));
      cost[i * w + j] = options[k]!;
      step[i * w + j] = k;
    }
  }
  const out: [number, number][] = [[n, m]];
  for (let i = n, j = m; i || j; ) {
    const k = step[i * w + j]!;
    if (k !== 2) i--;
    if (k !== 1) j--;
    out.push([i, j]);
  }
  return out.reverse();
}
