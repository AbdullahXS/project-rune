import { Draft, type FaceDraft, type Mesh, MeshError, SHARP } from "../mesh.ts";
import { edgesOf, type Picked } from "../select.ts";
import { faceNormal } from "../surface.ts";
import { add, cross, distance, dot, length, mix, scale, sub, unit, type V3 } from "../vec.ts";
import { type Edited, slideUv } from "./extrude.ts";

export interface BevelOptions {
  /** How far the new edges lie from the old one, measured on the faces beside it. */
  width: number;
  /** Faces across: 1 is a flat cut. */
  segments?: number;
  /** 0.5 is round; towards 0 hollow, towards 1 full. */
  profile?: number;
  /** Material of the new faces; that of the neighbour when left out. */
  material?: number;
  /** Shading of the new faces. Default: smooth when there are several across. */
  smooth?: boolean;
}

/** Where a corner of a face goes: along one edge that stays, or into the face between two cut ones. */
interface Spot {
  id: number;
  /** The way it moves per unit of width. */
  step: V3;
}

/**
 * Cuts off edges. Every cut edge becomes a strip of faces, and every point with cut edges a patch.
 *
 * Around a point, the cut edges divide the fan of faces into sectors. An edge that stays gets a new
 * point on it; a face between two cut edges gets one inside. So neighbours always share points and
 * the result is closed by construction, whatever the number of edges at a point.
 */
export function bevel(mesh: Mesh, picked: Picked, options: BevelOptions): Edited {
  const cut = new Set(edgesOf(mesh, picked).filter((e) => mesh.twin[e]! >= 0));
  if (!cut.size) throw new MeshError("Pick an edge between two faces first.");
  const segments = Math.max(1, Math.min(64, Math.round(options.segments ?? 1)));
  const profile = Math.min(1, Math.max(0, options.profile ?? 0.5));
  const smooth = options.smooth ?? segments > 1;
  const isCut = (h: number) => cut.has(mesh.edge(h));
  const draft = new Draft(mesh);
  const normal = (h: number) => faceNormal(mesh, mesh.faceOf[h]!);
  const along = (h: number) =>
    unit(sub(mesh.point(mesh.to(h)), mesh.point(mesh.from(h))), [0, 0, 0]);

  /** New places of each corner in the order of its face: one, or two where a point is cut off. */
  const corner = new Map<number, Spot[]>();
  const slides = new Map<string, Spot>();
  /** Cut edges at each point that has any. */
  const turns = new Map<number, number>();
  for (const e of cut) {
    for (const p of [mesh.from(e), mesh.to(e)]) turns.set(p, (turns.get(p) ?? 0) + 1);
  }

  for (const p of turns.keys()) {
    const fan = mesh.around(p);
    const fresh = (step: V3): Spot => ({ id: draft.add(mesh.point(p)), step });
    /** The point on an edge that stays, shared by both its faces. `h` leaves `p`, or -1 - h enters. */
    const onEdge = (h: number): Spot => {
      const out = h >= 0;
      const e = out ? h : -1 - h;
      const key = `${p}|${mesh.edge(e)}`;
      let spot = slides.get(key);
      if (!spot) {
        const way = out ? along(e) : scale(along(e), -1);
        // As far as makes the cut `width` wide on each face with a cut edge beside this one.
        const need: number[] = [];
        for (const side of [e, mesh.twin[e]!]) {
          if (side < 0) continue;
          const other = mesh.from(side) === p ? mesh.prev(side) : mesh.next(side);
          if (!isCut(other)) continue;
          const line = along(other);
          need.push(1 / Math.max(0.1, length(cross(way, line))));
        }
        const far = need.length ? need.reduce((s, v) => s + v, 0) / need.length : 1;
        spot = fresh(scale(way, far));
        slides.set(key, spot);
      }
      return spot;
    };
    for (const h of fan) {
      const before = mesh.prev(h);
      const [cutIn, cutOut] = [isCut(before), isCut(h)];
      if (cutIn && cutOut) {
        // Same distance from both edges, on the face.
        const n = normal(h);
        const [a, b] = [cross(n, along(before)), cross(n, along(h))];
        const sum = add(unit(a), unit(b));
        const size = dot(sum, sum);
        const step: V3 = size > 0.02 ? scale(sum, 2 / size) : scale(along(h), 1);
        corner.set(h, [fresh(step)]);
      } else if (cutIn) corner.set(h, [onEdge(h)]);
      else if (cutOut) corner.set(h, [onEdge(-1 - before)]);
      else corner.set(h, [onEdge(-1 - before), onEdge(h)]);
    }
  }

  // The widest cut that leaves every edge some length and its direction.
  let widest = Infinity;
  const faces = new Set<number>();
  for (const h of corner.keys()) faces.add(mesh.faceOf[h]!);
  for (const f of faces) {
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      const line = sub(mesh.point(mesh.to(h)), mesh.point(mesh.from(h)));
      const size = length(line);
      if (size < 1e-12) continue;
      const from = corner.get(h)?.at(-1)?.step ?? [0, 0, 0];
      const to = corner.get(mesh.next(h))?.[0]?.step ?? [0, 0, 0];
      const shrinks = dot(sub(from as V3, to as V3), line) / size;
      if (shrinks > 1e-9) widest = Math.min(widest, size / shrinks);
    }
  }
  const width = Math.min(Math.max(0, options.width), widest * 0.999);
  // The start of a drag: strips without any width would be faces without a shape.
  if (width < 1e-9) return { mesh, picked };
  for (const [h, spots] of corner) {
    for (const s of spots) draft.move(s.id, add(mesh.point(mesh.from(h)), s.step, width));
  }

  // The old faces, drawn in.
  for (const f of faces) {
    const face = draft.faces[f]!;
    const [ids, marks, uv]: [number[], number[], number[]] = [[], [], []];
    for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
      const spots = corner.get(h);
      const mark = isCut(h) ? 0 : mesh.marks[h]!;
      if (!spots) {
        ids.push(mesh.from(h));
        marks.push(mark);
        if (mesh.uv) uv.push(mesh.uv[h * 2]!, mesh.uv[h * 2 + 1]!);
        continue;
      }
      spots.forEach((s, i) => {
        ids.push(s.id);
        marks.push(i === spots.length - 1 ? mark : 0);
        if (mesh.uv) uv.push(...slideUv(mesh, h, scale(s.step, width)));
      });
    }
    draft.faces[f] = { ...face, points: ids, marks, uv: mesh.uv ? uv : undefined };
  }

  const uvAt = (h: number, i: number): [number, number] => {
    const uv = draft.faces[mesh.faceOf[h]!]!.uv!;
    let at = 0;
    for (let e = mesh.starts[mesh.faceOf[h]!]!; e < h; e++) at += corner.get(e)?.length ?? 1;
    return [uv[(at + i) * 2]!, uv[(at + i) * 2 + 1]!];
  };

  /**
   * The points across a cut edge at the end where `h` starts, from the face of `h` to the other.
   * Both ends of an edge between two sectors use the same points when nothing lies between them.
   */
  const arcs = new Map<string, number[]>();
  const arcOf = (h: number): number[] => {
    const p = mesh.from(h);
    const t = mesh.twin[h]!;
    // The far face's corner at `p` is the one after its half-edge.
    const [one, two] = [corner.get(h)!.at(-1)!, corner.get(mesh.next(t))![0]!];
    if (one.id === two.id) return [one.id];
    const key = one.id < two.id ? `${one.id}|${two.id}` : `${two.id}|${one.id}`;
    let arc = arcs.get(key);
    if (!arc) {
      const [a, b] = [draft.point(one.id), draft.point(two.id)];
      let tip = mesh.point(p);
      if ((turns.get(p) ?? 0) > 2) {
        // Where three strips meet, each ends before the point: straight across from its two sides.
        const way = along(h);
        tip = add(tip, way, dot(sub(mix(a, b, 0.5), tip), way));
      }
      const ids = [one.id];
      for (let k = 1; k < segments; k++) {
        ids.push(draft.add(across(a, b, tip, k / segments, profile)));
      }
      ids.push(two.id);
      arc = one.id < two.id ? ids : [...ids].reverse();
      arcs.set(key, arc);
    }
    return arc[0] === one.id ? arc : [...arc].reverse();
  };

  const made: number[] = [];
  const look = (h: number): Pick<FaceDraft, "material" | "smooth"> => ({
    material: options.material ?? mesh.material[mesh.faceOf[h]!]!,
    smooth,
  });
  for (const h of cut) {
    const t = mesh.twin[h]!;
    // From the face of `h` over to its neighbour, at both ends.
    const near = arcOf(h);
    const far = [...arcOf(t)].reverse();
    const [n, m] = [near.length - 1, far.length - 1];
    const seam = mesh.marks[h]! & ~SHARP;
    const uv = mesh.uv && {
      a: uvAt(h, corner.get(h)!.length - 1),
      b: uvAt(mesh.next(h), 0),
      c: uvAt(t, corner.get(t)!.length - 1),
      d: uvAt(mesh.next(t), 0),
    };
    for (let k = 0; k < segments; k++) {
      const [i0, i1] = [Math.min(k, n), Math.min(k + 1, n)];
      const [j0, j1] = [Math.min(k, m), Math.min(k + 1, m)];
      const face: FaceDraft = {
        points: [far[j0]!, near[i0]!, near[i1]!, far[j1]!],
        // A seam stays a seam, along the first side of the strip.
        marks: [k === 0 ? seam : 0, 0, 0, 0],
        ...look(h),
      };
      if (uv) {
        // The strip belongs to the face of `h` and goes on from its edge.
        const [dx, dy] = [uv.b[0] - uv.a[0], uv.b[1] - uv.a[1]];
        const base = distance(draft.point(near[0]!), draft.point(far[0]!)) || 1;
        const wide = distance(draft.point(near[0]!), draft.point(near.at(-1)!)) / base;
        const joined = near[0] !== near.at(-1) && !seam;
        const [s0, s1] = [k / segments, (k + 1) / segments];
        const out = (o: [number, number], c: [number, number], s: number): [number, number] =>
          joined && Math.hypot(c[0] - o[0], c[1] - o[1]) < 3 * wide * Math.hypot(dx, dy)
            ? [o[0] + (c[0] - o[0]) * s, o[1] + (c[1] - o[1]) * s]
            : [o[0] + dy * wide * s, o[1] - dx * wide * s];
        face.uv = [
          ...out(uv.b, uv.c, s0),
          ...out(uv.a, uv.d, s0),
          ...out(uv.a, uv.d, s1),
          ...out(uv.b, uv.c, s1),
        ];
      }
      made.push(draft.face(face));
    }
  }

  // What is left open around each point.
  for (const [p, count] of turns) {
    const fan = mesh.around(p);
    const loop: number[] = [];
    let straight = false;
    for (const h of fan) {
      // Against the faces around: `around` goes from one edge to the one before it.
      const spots = corner.get(h)!;
      if (isCut(h)) loop.push(...[...arcOf(h)].reverse());
      if (spots.length === 2) {
        loop.push(spots[1]!.id, spots[0]!.id);
        straight = true;
      }
    }
    // The strips meet, or the curve is the new border.
    if ((count === 2 && !straight && !mesh.open(p)) || (count === 1 && mesh.open(p))) continue;
    const ring = loop.filter((id, i) => id !== loop[(i + 1) % loop.length]);
    if (new Set(ring).size < 3) continue;
    const first = fan.find(isCut)!;
    if (count === 1 && absorb(mesh, draft, fan, corner, ring, arcOf(first))) continue;
    const round = segments > 1 && count > 2 && !straight && !mesh.open(p);
    for (const ids of round ? patch(draft, ring, segments, count) : [ring]) {
      made.push(
        draft.face({
          points: ids,
          ...look(first),
          smooth: smooth && count > 1,
          uv: mesh.uv ? spread(draft, ids, mesh, fan[0]!) : undefined,
        }),
      );
    }
  }
  const { mesh: next, face } = draft.build();
  const ids = [...new Set(made.map((f) => face[f]!).filter((f) => f >= 0))];
  return { mesh: next, picked: { mode: "face", ids: ids.sort((a, b) => a - b) } };
}

/**
 * A point of the cut's cross-section: on the superellipse that leaves `a` and `b` along the lines
 * to the old corner, which is a circle for 0.5 at a right angle, a straight cut for 0.25.
 */
function across(a: V3, b: V3, corner: V3, t: number, profile: number): V3 {
  if (profile >= 0.999) return t < 0.5 ? mix(a, corner, t * 2) : mix(corner, b, t * 2 - 1);
  const exponent = -Math.LN2 / Math.log(Math.sqrt(Math.max(0.01, profile)));
  const angle = (t * Math.PI) / 2;
  const [x, y] = [Math.sin(angle) ** (2 / exponent), Math.cos(angle) ** (2 / exponent)];
  return add(add(corner, sub(a, corner), 1 - x), sub(b, corner), 1 - y);
}

/** One cut edge ending at an edge pair: the end face takes the curve in and nothing is added. */
function absorb(
  mesh: Mesh,
  draft: Draft,
  fan: readonly number[],
  corner: ReadonlyMap<number, Spot[]>,
  ring: readonly number[],
  arc: readonly number[],
): boolean {
  if (ring.length !== arc.length) return false;
  const ends = fan.filter((h) => corner.get(h)!.length === 2);
  const h = ends[0];
  if (ends.length !== 1 || h === undefined) return false;
  const face = draft.faces[mesh.faceOf[h]!]!;
  const [first, second] = corner.get(h)!.map((s) => s.id) as [number, number];
  const i = face.points.indexOf(first);
  if (face.points[(i + 1) % face.points.length] !== second) return false;
  const inner = (arc[0] === first ? arc : [...arc].reverse()).slice(1, -1);
  const uv = face.uv;
  const j = (i + 1) % face.points.length;
  const chord = distance(draft.point(first), draft.point(second)) || 1;
  const steps = inner.map((id) => {
    const d = sub(draft.point(id), draft.point(first));
    const line = sub(draft.point(second), draft.point(first));
    const s = dot(d, line) / (chord * chord);
    return { s, off: length(sub(d, scale(line, s))) / chord };
  });
  face.points = face.points.toSpliced(i + 1, 0, ...inner);
  face.marks = face.marks?.toSpliced(i + 1, 0, ...inner.map(() => 0));
  if (uv) {
    const [u, v] = [uv[i * 2]!, uv[i * 2 + 1]!];
    const [dx, dy] = [uv[j * 2]! - u, uv[j * 2 + 1]! - v];
    face.uv = uv.toSpliced(
      i * 2 + 2,
      0,
      // Outwards is to the right of the way around a face.
      ...steps.flatMap(({ s, off }) => [u + dx * s + dy * off, v + dy * s - dx * off]),
    );
  }
  return true;
}

/** Patches are small: their texture is their own shape, set beside the face they replace. */
function spread(draft: Draft, ids: readonly number[], mesh: Mesh, h: number): number[] {
  const p = mesh.from(h);
  const base = mesh.point(p);
  return ids.flatMap((id) => slideUv(mesh, h, sub(draft.point(id), base)));
}

/**
 * Fills the corner between three or more round cuts with four-sided faces that run on from the
 * strips. The points lie on the ball that fits the rim best; for equal cuts at a corner of a box
 * that is the exact ball. An odd number of segments leaves one face in the middle.
 */
function patch(draft: Draft, ring: readonly number[], segments: number, sides: number): number[][] {
  const count = ring.length;
  if (count !== sides * segments) return [[...ring]];
  // `ring[0]` need not be a corner: corners are where two arcs meet, every `segments` points.
  const half = Math.floor(segments / 2);
  const odd = segments % 2 === 1;
  const rim = ring.map((id) => draft.point(id));
  const ball = fitBall(rim);
  /** Every place as a direction from the ball's middle and a distance, both blended. */
  const blend = (parts: readonly [V3, number][]): V3 => {
    let flat: V3 = [0, 0, 0];
    for (const [p, w] of parts) flat = add(flat, p, w);
    if (!ball) return flat;
    let way: V3 = [0, 0, 0];
    let far = 0;
    for (const [p, w] of parts) {
      const d = sub(p, ball);
      const size = length(d);
      way = add(way, unit(d), w);
      far += size * w;
    }
    return length(way) < 1e-6 ? flat : add(ball, unit(way), far);
  };
  const centre = blend(rim.map((p) => [p, 1 / count]));
  const at = (i: number) => ((i % count) + count) % count;
  const out: number[][] = [];
  /** grid[side][i][j]: `i` steps along the arc after the corner, `j` along the arc before it. */
  const grids: number[][][] = [];
  const halves = odd ? half + 0.5 : half;
  /** The middle of an arc lies between two points when their number is odd. */
  const rimAt = (i: number): V3 =>
    odd ? blend([-0.5, 0.5].map((d) => [rim[at(i + d)]!, 0.5])) : rim[at(i)]!;
  for (let s = 0; s < sides; s++) {
    const c = s * segments;
    const grid: number[][] = [];
    for (let i = 0; i <= half; i++) {
      const row: number[] = [];
      for (let j = 0; j <= half; j++) {
        if (j === 0) row.push(ring[at(c + i)]!);
        else if (i === 0) row.push(ring[at(c - j)]!);
        else if (!odd && i === half && j === half) row.push(-1);
        else {
          // Coons: from the two arcs towards the middle of the patch.
          const [u, v] = [i / halves, j / halves];
          const [pu, pv] = [draft.point(ring[at(c + i)]!), draft.point(ring[at(c - j)]!)];
          const corner = draft.point(ring[at(c)]!);
          // The far sides run from the middles of the arcs to the middle of the patch.
          const [mu, mv] = [rimAt(c + halves), rimAt(c - halves)];
          const toMiddle = (from: V3, t: number) =>
            blend([
              [from, 1 - t],
              [centre, t],
            ]);
          const [fu, fv] = [toMiddle(mv, u), toMiddle(mu, v)];
          row.push(
            draft.add(
              blend([
                [pu, 1 - v],
                [fu, v],
                [pv, 1 - u],
                [fv, u],
                [corner, -(1 - u) * (1 - v)],
                [mu, -u * (1 - v)],
                [mv, -(1 - u) * v],
                [centre, -u * v],
              ]),
            ),
          );
        }
      }
      grid.push(row);
    }
    grids.push(grid);
  }
  if (!odd) {
    // Neighbouring grids share the line from the middle of an arc to the centre.
    const hub = draft.add(centre);
    for (let s = 0; s < sides; s++) {
      const [mine, next] = [grids[s]!, grids[(s + 1) % sides]!];
      mine[half]![half] = hub;
      for (let j = 1; j < half; j++) {
        const id = mine[half]![j]!;
        const other = next[j]![half]!;
        draft.move(id, mix(draft.point(id), draft.point(other), 0.5));
        next[j]![half] = id;
      }
    }
    for (let s = 0; s < sides; s++) grids[s]![half]![half] = hub;
  }
  for (const [s, grid] of grids.entries()) {
    for (let i = 0; i < half; i++) {
      for (let j = 0; j < half; j++) {
        out.push([grid[i]![j]!, grid[i + 1]![j]!, grid[i + 1]![j + 1]!, grid[i]![j + 1]!]);
      }
    }
    if (!odd) continue;
    // The strip between this grid and the next.
    const next = grids[(s + 1) % sides]!;
    for (let j = 0; j < half; j++) {
      out.push([grid[half]![j]!, next[j]![half]!, next[j + 1]![half]!, grid[half]![j + 1]!]);
    }
  }
  if (odd) out.push(grids.map((g) => g[half]![half]!));
  return out;
}

/** The middle of the ball nearest to all places (least squares), or null when they lie flat. */
function fitBall(places: readonly V3[]): V3 | null {
  const n = places.length;
  const mean = places.reduce<V3>((s, p) => add(s, p, 1 / n), [0, 0, 0]);
  let size = 0;
  const m = [0, 0, 0, 0, 0, 0];
  const b: V3 = [0, 0, 0];
  const d = places.map((p) => sub(p, mean));
  const squares = d.map((p) => dot(p, p));
  const mid = squares.reduce((s, v) => s + v, 0) / n;
  d.forEach((p, i) => {
    size += squares[i]!;
    m[0]! += p[0] * p[0];
    m[1]! += p[0] * p[1];
    m[2]! += p[0] * p[2];
    m[3]! += p[1] * p[1];
    m[4]! += p[1] * p[2];
    m[5]! += p[2] * p[2];
    for (let k = 0; k < 3; k++) b[k]! += (p[k]! * (squares[i]! - mid)) / 2;
  });
  const [xx, xy, xz, yy, yz, zz] = m as [number, number, number, number, number, number];
  const c0 = yy * zz - yz * yz;
  const c1 = xz * yz - xy * zz;
  const c2 = xy * yz - xz * yy;
  const det = xx * c0 + xy * c1 + xz * c2;
  if (det < (size / 3) ** 3 * 1e-5) return null;
  return add(mean, [
    (b[0] * c0 + b[1] * c1 + b[2] * c2) / det,
    (b[0] * c1 + b[1] * (xx * zz - xz * xz) + b[2] * (xy * xz - xx * yz)) / det,
    (b[0] * c2 + b[1] * (xy * xz - xx * yz) + b[2] * (xx * yy - xy * xy)) / det,
  ]);
}
