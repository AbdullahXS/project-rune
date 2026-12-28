import type { Mesh } from "./mesh.ts";

/** What is picked in a mesh. Edges are named by `mesh.edge(h)`. */
export type Mode = "point" | "edge" | "face";
export interface Picked {
  mode: Mode;
  ids: number[];
}
export const nothing = (mode: Mode): Picked => ({ mode, ids: [] });

const sorted = (ids: Iterable<number>) => [...new Set(ids)].sort((a, b) => a - b);

/** Whichever half-edge joins two points, or -1. */
export function link(mesh: Mesh, a: number, b: number): number {
  const h = mesh.find(a, b);
  const e = h >= 0 ? h : mesh.find(b, a);
  return e < 0 ? -1 : mesh.edge(e);
}

/** Every point touched. */
export function pointsOf(mesh: Mesh, { mode, ids }: Picked): number[] {
  if (mode === "point") return ids;
  if (mode === "edge") return sorted(ids.flatMap((h) => [mesh.from(h), mesh.to(h)]));
  return sorted(ids.flatMap((f) => mesh.loop(f)));
}
/** Edges picked themselves, around picked faces, or between two picked points. */
export function edgesOf(mesh: Mesh, { mode, ids }: Picked): number[] {
  if (mode === "edge") return ids;
  const out = new Set<number>();
  if (mode === "face") {
    for (const f of ids) {
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) out.add(mesh.edge(h));
    }
  } else {
    const set = new Set(ids);
    for (const p of ids) {
      for (const h of mesh.around(p)) {
        if (set.has(mesh.to(h))) out.add(mesh.edge(h));
        const back = mesh.prev(h);
        if (set.has(mesh.from(back))) out.add(mesh.edge(back));
      }
    }
  }
  return sorted(out);
}
/** Faces picked themselves, or with all their points or edges picked. */
export function facesOf(mesh: Mesh, picked: Picked): number[] {
  if (picked.mode === "face") return picked.ids;
  const out: number[] = [];
  const set = new Set(picked.ids);
  const tried = new Set<number>();
  const touched =
    picked.mode === "point"
      ? picked.ids.flatMap((p) => mesh.around(p))
      : picked.ids.flatMap((h) => [h, mesh.twin[h]!]).filter((h) => h >= 0);
  for (const h of touched) {
    const f = mesh.faceOf[h]!;
    if (tried.has(f)) continue;
    tried.add(f);
    let all = true;
    for (let e = mesh.starts[f]!; e < mesh.starts[f + 1]!; e++) {
      all &&= set.has(picked.mode === "point" ? mesh.from(e) : mesh.edge(e));
    }
    if (all) out.push(f);
  }
  return sorted(out);
}

/** The same places picked in another way. */
export function convert(mesh: Mesh, picked: Picked, mode: Mode): Picked {
  if (mode === picked.mode) return picked;
  const ids = { point: pointsOf, edge: edgesOf, face: facesOf }[mode](mesh, picked);
  return { mode, ids };
}

export const everything = (mesh: Mesh, mode: Mode): Picked => ({
  mode,
  ids:
    mode === "edge"
      ? mesh.edges()
      : Array.from({ length: mode === "point" ? mesh.pointCount : mesh.faceCount }, (_, i) => i),
});
export function invert(mesh: Mesh, picked: Picked): Picked {
  const set = new Set(picked.ids);
  const all = everything(mesh, picked.mode);
  return { mode: picked.mode, ids: all.ids.filter((i) => !set.has(i)) };
}

/** One step further out. */
export function grow(mesh: Mesh, picked: Picked): Picked {
  const points = pointsOf(mesh, picked);
  const faces = sorted(points.flatMap((p) => mesh.around(p).map((h) => mesh.faceOf[h]!)));
  if (picked.mode === "face") return { mode: "face", ids: faces };
  if (picked.mode === "point")
    return { mode: "point", ids: pointsOf(mesh, { mode: "face", ids: faces }) };
  return {
    mode: "edge",
    ids: sorted([
      ...picked.ids,
      ...points.flatMap((p) =>
        mesh.around(p).flatMap((h) => [mesh.edge(h), mesh.edge(mesh.prev(h))]),
      ),
    ]),
  };
}
/** One step further in: what `grow` of the rest reaches goes. */
export function shrink(mesh: Mesh, picked: Picked): Picked {
  const rest = invert(mesh, picked);
  if (!rest.ids.length) return picked;
  const reached = new Set(grow(mesh, rest).ids);
  return { mode: picked.mode, ids: picked.ids.filter((i) => !reached.has(i)) };
}
/** Everything joined to what is picked. */
export function connected(mesh: Mesh, picked: Picked): Picked {
  const seen = new Uint8Array(mesh.pointCount);
  const queue = [...pointsOf(mesh, picked)];
  for (const p of queue) seen[p] = 1;
  while (queue.length) {
    for (const h of mesh.around(queue.pop()!)) {
      for (const q of mesh.loop(mesh.faceOf[h]!)) {
        if (seen[q]) continue;
        seen[q] = 1;
        queue.push(q);
      }
    }
  }
  const ids: number[] = [];
  seen.forEach((on, p) => {
    if (on) ids.push(p);
  });
  return convert(mesh, { mode: "point", ids }, picked.mode);
}

/**
 * The line of edges that runs on through `h`: straight across points where four edges meet, and
 * along the border for a border edge.
 */
export function edgeLoop(mesh: Mesh, h: number): number[] {
  const border = mesh.twin[mesh.edge(h)]! < 0;
  const out = new Set([mesh.edge(h)]);
  const walk = (start: number) => {
    // `at` points towards where the line goes on.
    let at = start;
    for (;;) {
      const p = mesh.to(at);
      const inwards = mesh.next(at);
      const fan = mesh.around(p);
      let next = -1;
      if (border) {
        // On a border the next edge is the one that leaves without a neighbour.
        next = fan.find((e) => mesh.twin[e]! < 0) ?? -1;
      } else if (fan.length === 4 && !mesh.open(p)) {
        const across = mesh.twin[inwards]!;
        next = mesh.next(across);
      }
      if (next < 0 || out.has(mesh.edge(next))) return;
      out.add(mesh.edge(next));
      at = next;
    }
  };
  if (border) {
    walk(mesh.edge(h));
    return sorted(out);
  }
  walk(h);
  walk(mesh.twin[h]!);
  return sorted(out);
}

export interface Ring {
  /** Edges across the ring, all running to the same side of it: see `rungEnds`. */
  rungs: number[];
  /** Faces between one rung and the next; the last leads back to the first when `closed`. */
  faces: number[];
  closed: boolean;
}
/** The edges beside each other across four-sided faces: where a loop cut goes. */
export function edgeRing(mesh: Mesh, h: number): Ring {
  const seen = new Set<number>();
  const crossed = new Set<number>([mesh.edge(h)]);
  const walk = (start: number): { rungs: number[]; faces: number[]; closed: boolean } => {
    const rungs: number[] = [];
    const faces: number[] = [];
    // `at` lies in the face still to be crossed.
    let at = start;
    while (at >= 0) {
      const f = mesh.faceOf[at]!;
      if (mesh.sides(f) !== 4 || seen.has(f)) break;
      const over = mesh.next(mesh.next(at));
      const e = mesh.edge(over);
      if (e === mesh.edge(h)) {
        faces.push(f);
        seen.add(f);
        return { rungs, faces, closed: true };
      }
      if (crossed.has(e)) break;
      seen.add(f);
      crossed.add(e);
      faces.push(f);
      rungs.push(over);
      at = mesh.twin[over]!;
    }
    return { rungs, faces, closed: false };
  };
  const ahead = walk(h);
  // The far side of a face runs the other way: `-1 - e` stands for `e` backwards.
  const forward = [h, ...ahead.rungs.map((e) => -1 - e)];
  if (ahead.closed) return { rungs: forward, faces: ahead.faces, closed: true };
  const back = mesh.twin[h]! >= 0 ? walk(mesh.twin[h]!) : { rungs: [], faces: [] };
  return {
    rungs: [...back.rungs.reverse(), ...forward],
    faces: [...back.faces.reverse(), ...ahead.faces],
    closed: false,
  };
}
/** Start and end of a rung, however it is stored. */
export const rungEnds = (mesh: Mesh, rung: number): [number, number] =>
  rung >= 0 ? [mesh.from(rung), mesh.to(rung)] : [mesh.to(-1 - rung), mesh.from(-1 - rung)];
export const rungEdge = (mesh: Mesh, rung: number) => mesh.edge(rung >= 0 ? rung : -1 - rung);

/** Borders as closed walks of half-edges, in the direction of their faces. */
export function borders(mesh: Mesh): number[][] {
  const out: number[][] = [];
  const seen = new Set<number>();
  for (let h = 0; h < mesh.cornerCount; h++) {
    if (mesh.twin[h]! >= 0 || seen.has(h)) continue;
    const loop: number[] = [];
    let at = h;
    while (!seen.has(at)) {
      seen.add(at);
      loop.push(at);
      // The open fan of the next point starts with its border edge.
      at = mesh.fan[mesh.to(at)]!;
    }
    out.push(loop);
  }
  return out;
}
