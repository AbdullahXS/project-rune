import type { V3 } from "./vec.ts";

/**
 * A surface of polygons, stored as half-edges in flat arrays.
 *
 * Half-edge `h` is one side of an edge as one face sees it: it starts at point `corners[h]` and runs
 * around its face, `faceOf[h]`, anticlockwise seen from outside. `twin[h]` is the same edge seen
 * from the face next to it, or -1 at a border. A mesh never changes: every edit gives a new one,
 * made by `buildMesh`, which is the only place where the links are laid. So no edit can leave a
 * link that points nowhere, and undo is keeping the old mesh.
 *
 * What always holds, whatever is built (`meshIssues` checks it):
 * - every face has three or more different points;
 * - an edge has one or two faces, which run along it in opposite directions;
 * - the faces around a point form one fan, open or closed. Parts that touch in a point only have a
 *   point each.
 */
export class Mesh {
  readonly points: Float64Array;
  /** Half-edges of face `f` are `starts[f]` to `starts[f + 1]`. */
  readonly starts: Uint32Array;
  readonly corners: Uint32Array;
  readonly twin: Int32Array;
  readonly faceOf: Uint32Array;
  /** A half-edge that starts at each point: the first of the fan where the fan is open. */
  readonly fan: Uint32Array;
  /** Two numbers per half-edge, or null while the mesh is not laid out for textures. */
  readonly uv: Float32Array | null;
  /** Marks of each half-edge, the same on both sides of an edge. */
  readonly marks: Uint8Array;
  /** Which of the object's materials each face has. */
  readonly material: Uint16Array;
  readonly smooth: Uint8Array;

  constructor(data: MeshArrays) {
    this.points = data.points;
    this.starts = data.starts;
    this.corners = data.corners;
    this.twin = data.twin;
    this.faceOf = data.faceOf;
    this.fan = data.fan;
    this.uv = data.uv;
    this.marks = data.marks;
    this.material = data.material;
    this.smooth = data.smooth;
  }

  get pointCount() {
    return this.points.length / 3;
  }
  get faceCount() {
    return this.starts.length - 1;
  }
  get cornerCount() {
    return this.corners.length;
  }

  point(i: number): V3 {
    const { points } = this;
    return [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!];
  }
  next(h: number): number {
    const f = this.faceOf[h]!;
    return h + 1 === this.starts[f + 1] ? this.starts[f]! : h + 1;
  }
  prev(h: number): number {
    const f = this.faceOf[h]!;
    return h === this.starts[f] ? this.starts[f + 1]! - 1 : h - 1;
  }
  from(h: number): number {
    return this.corners[h]!;
  }
  to(h: number): number {
    return this.corners[this.next(h)]!;
  }
  sides(face: number): number {
    return this.starts[face + 1]! - this.starts[face]!;
  }
  /** The points of a face in order. */
  loop(face: number): number[] {
    return Array.from(this.corners.subarray(this.starts[face]!, this.starts[face + 1]!));
  }
  /** Both sides of an edge have one number: the smaller half-edge. */
  edge(h: number): number {
    const t = this.twin[h]!;
    return t >= 0 && t < h ? t : h;
  }
  /** Half-edges that start at a point, in the order of the fan. */
  around(point: number): number[] {
    const first = this.fan[point]!;
    const out: number[] = [];
    let h = first;
    do {
      out.push(h);
      h = this.twin[this.prev(h)]!;
    } while (h >= 0 && h !== first);
    return out;
  }
  /** Whether a point lies on a border. */
  open(point: number): boolean {
    return this.twin[this.fan[point]!]! < 0;
  }
  /** The half-edge from one point to another, or -1. */
  find(from: number, to: number): number {
    for (const h of this.around(from)) if (this.to(h) === to) return h;
    return -1;
  }
  /** Every edge once. */
  edges(): number[] {
    const out: number[] = [];
    for (let h = 0; h < this.twin.length; h++) if (this.twin[h]! < h) out.push(this.edge(h));
    return out.sort((a, b) => a - b);
  }
  /** Closed all around, so that it has an inside. */
  get closed(): boolean {
    return this.faceCount > 0 && this.twin.every((t) => t >= 0);
  }

  /** The same surface with its points elsewhere. */
  withPoints(points: Float64Array): Mesh {
    return new Mesh({ ...this.arrays(), points });
  }
  with(set: Partial<Pick<MeshArrays, "uv" | "marks" | "material" | "smooth">>): Mesh {
    return new Mesh({ ...this.arrays(), ...set });
  }
  private arrays(): MeshArrays {
    const { points, starts, corners, twin, faceOf, fan, uv, marks, material, smooth } = this;
    return { points, starts, corners, twin, faceOf, fan, uv, marks, material, smooth };
  }
}

interface MeshArrays {
  points: Float64Array;
  starts: Uint32Array;
  corners: Uint32Array;
  twin: Int32Array;
  faceOf: Uint32Array;
  fan: Uint32Array;
  uv: Float32Array | null;
  marks: Uint8Array;
  material: Uint16Array;
  smooth: Uint8Array;
}

/** A texture is cut open here. */
export const SEAM = 1;
/** The edge stays an edge: shading breaks and subdivision keeps it. */
export const SHARP = 2;

/** A face on its way into a mesh. */
export interface FaceDraft {
  points: number[];
  /** Two numbers per corner. */
  uv?: number[] | undefined;
  /** Marks of the edge that starts at each corner. */
  marks?: number[] | undefined;
  material: number;
  smooth: boolean;
}

export interface Built {
  mesh: Mesh;
  /** Where each given point went, or -1 when no face uses it. */
  point: Int32Array;
  /** Where each given face went, or -1. */
  face: Int32Array;
}

/** Fixed bound against runaway edits and hostile files. */
export const MESH_LIMITS = { points: 4_000_000, corners: 16_000_000, sides: 20_000 } as const;

export class MeshError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MeshError";
  }
}

/** Takes repeated points out of a loop; a loop that meets itself becomes several. */
function simpleLoops(face: FaceDraft): FaceDraft[] {
  const { points } = face;
  const n = points.length;
  let clean = n >= 3;
  if (n <= 8) {
    for (let i = 0; clean && i < n; i++) {
      for (let j = i + 1; j < n; j++) if (points[i] === points[j]) clean = false;
    }
  } else if (clean) clean = new Set(points).size === n;
  if (clean) return [face];
  const out: FaceDraft[] = [];
  const stack: number[] = [];
  const at = new Map<number, number>();
  const close = (ids: number[]) => {
    if (ids.length < 3) return;
    out.push({
      ...face,
      points: ids.map((i) => points[i]!),
      uv: face.uv && ids.flatMap((i) => [face.uv![i * 2]!, face.uv![i * 2 + 1]!]),
      marks: face.marks && ids.map((i) => face.marks![i]!),
    });
  };
  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const seen = at.get(p);
    if (seen !== undefined) {
      const loop = stack.splice(seen);
      for (const k of loop) at.delete(points[k]!);
      close(loop);
    }
    at.set(p, stack.length);
    stack.push(i);
  }
  close(stack);
  return out;
}

/**
 * Lays the links between faces. Whatever it is given, the result is sound: faces without area in
 * their list of points go, and where faces cannot be neighbours (three at an edge, or two running
 * the same way) the later one gets points of its own.
 */
export function buildMesh(points: ArrayLike<number>, faces: readonly (FaceDraft | null)[]): Built {
  const given = points.length / 3;
  const faceMap = new Int32Array(faces.length).fill(-1);
  const kept: FaceDraft[] = [];
  let count = 0;
  let textured = false;
  faces.forEach((face, i) => {
    if (!face) return;
    for (const loop of simpleLoops(face)) {
      if (faceMap[i]! < 0) faceMap[i] = kept.length;
      kept.push(loop);
      count += loop.points.length;
      textured ||= loop.uv !== undefined;
    }
  });
  if (given > MESH_LIMITS.points || count > MESH_LIMITS.corners) {
    throw new MeshError("The mesh would get too large.");
  }

  const starts = new Uint32Array(kept.length + 1);
  const corners = new Uint32Array(count);
  const faceOf = new Uint32Array(count);
  const marks = new Uint8Array(count);
  const uv = textured ? new Float32Array(count * 2) : null;
  const material = new Uint16Array(kept.length);
  const smooth = new Uint8Array(kept.length);
  /** Which given point each point comes from; more are added where faces must part. */
  const source: number[] = [];
  let total = given;
  const copyOf = (p: number) => {
    source.push(p);
    return total++;
  };
  let h = 0;
  kept.forEach((face, f) => {
    starts[f] = h;
    material[f] = Math.min(65535, Math.max(0, face.material));
    smooth[f] = face.smooth ? 1 : 0;
    face.points.forEach((p, i) => {
      if (!(p >= 0 && p < given)) throw new RangeError(`Point ${p} does not exist`);
      corners[h] = p;
      faceOf[h] = f;
      marks[h] = face.marks?.[i] ?? 0;
      if (uv && face.uv) {
        uv[h * 2] = face.uv[i * 2]!;
        uv[h * 2 + 1] = face.uv[i * 2 + 1]!;
      }
      h++;
    });
  });
  starts[kept.length] = count;
  const nextOf = (e: number) => {
    const f = faceOf[e]!;
    return e + 1 === starts[f + 1] ? starts[f]! : e + 1;
  };
  const prevOf = (e: number) => {
    const f = faceOf[e]!;
    return e === starts[f] ? starts[f + 1]! - 1 : e - 1;
  };

  // Half-edges by the point they start at. Copies of points only ever get the edges of one face.
  const first = new Int32Array(given).fill(-1);
  const chain = new Int32Array(count).fill(-1);
  const find = (a: number, b: number) => {
    if (a >= given || b >= given) return -1;
    for (let e = first[a]!; e >= 0; e = chain[e]!) if (corners[nextOf(e)] === b) return e;
    return -1;
  };
  for (let f = 0; f < kept.length; f++) {
    const [from, to] = [starts[f]!, starts[f + 1]!];
    let parted: Map<number, number> | null = null;
    for (let e = from; e < to; e++) {
      const [a, b] = [corners[e]!, corners[nextOf(e)]!];
      if (find(a, b) < 0) continue;
      parted ??= new Map();
      for (const p of [a, b]) if (!parted.has(p)) parted.set(p, copyOf(source[p - given] ?? p));
    }
    if (parted) {
      for (let e = from; e < to; e++) corners[e] = parted.get(corners[e]!) ?? corners[e]!;
    }
    for (let e = from; e < to; e++) {
      const a = corners[e]!;
      if (a >= given) continue;
      chain[e] = first[a]!;
      first[a] = e;
    }
  }
  const twin = new Int32Array(count).fill(-1);
  for (let e = 0; e < count; e++) {
    if (twin[e]! >= 0) continue;
    const t = find(corners[nextOf(e)]!, corners[e]!);
    if (t < 0) continue;
    twin[e] = t;
    twin[t] = e;
    const both = marks[e]! | marks[t]!;
    marks[e] = both;
    marks[t] = both;
  }

  // One fan per point; further fans get a copy of it.
  const seen = new Uint8Array(count);
  const owner = new Uint8Array(given);
  const fanOf: number[] = [];
  for (let e = 0; e < count; e++) {
    if (seen[e]) continue;
    let head = e;
    // Back to the first of an open fan.
    for (let t = twin[head]!; t >= 0; t = twin[head]!) {
      head = nextOf(t);
      if (head === e) break;
    }
    const p = corners[e]!;
    let id = p;
    if (p < given && owner[p]) id = copyOf(p);
    else if (p < given) owner[p] = 1;
    let at = head;
    do {
      seen[at] = 1;
      corners[at] = id;
      at = twin[prevOf(at)]!;
    } while (at >= 0 && at !== head);
    fanOf[id] = head;
  }

  // Points no face uses go.
  const pointMap = new Int32Array(given).fill(-1);
  const final = new Int32Array(total).fill(-1);
  const place: number[] = [];
  const fan: number[] = [];
  for (let p = 0; p < total; p++) {
    const head = fanOf[p];
    if (head === undefined) continue;
    final[p] = fan.length;
    if (p < given) pointMap[p] = fan.length;
    const from = p < given ? p : source[p - given]!;
    place.push(points[from * 3]!, points[from * 3 + 1]!, points[from * 3 + 2]!);
    fan.push(head);
  }
  for (let e = 0; e < count; e++) corners[e] = final[corners[e]!]!;
  return {
    mesh: new Mesh({
      points: Float64Array.from(place),
      starts,
      corners,
      twin,
      faceOf,
      fan: Uint32Array.from(fan),
      uv,
      marks,
      material,
      smooth,
    }),
    point: pointMap,
    face: faceMap,
  };
}

/** What is wrong with a mesh. Empty for everything `buildMesh` gives; for tests and stored files. */
export function meshIssues(mesh: Mesh): string[] {
  const out: string[] = [];
  const say = (text: string) => out.length < 20 && out.push(text);
  const { pointCount, faceCount, cornerCount, twin, corners, points } = mesh;
  for (let i = 0; i < points.length; i++) {
    if (!Number.isFinite(points[i]!)) say(`point ${Math.floor(i / 3)} is nowhere`);
  }
  for (let f = 0; f < faceCount; f++) {
    const loop = mesh.loop(f);
    if (loop.length < 3) say(`face ${f} has ${loop.length} points`);
    if (new Set(loop).size !== loop.length) say(`face ${f} meets itself`);
    if (loop.some((p) => p >= pointCount)) say(`face ${f} has a point that does not exist`);
  }
  for (let h = 0; h < cornerCount; h++) {
    const t = twin[h]!;
    if (t < 0) continue;
    if (twin[t] !== h || t === h) say(`half-edge ${h} and its twin disagree`);
    if (mesh.from(h) !== mesh.to(t) || mesh.to(h) !== mesh.from(t)) say(`twins ${h}, ${t} part`);
    if (mesh.marks[h] !== mesh.marks[t]) say(`edge ${h} has two sets of marks`);
  }
  const perPoint = new Uint32Array(pointCount);
  for (const p of corners) perPoint[p]!++;
  const directed = new Set<number>();
  for (let h = 0; h < cornerCount; h++) {
    const key = mesh.from(h) * pointCount + mesh.to(h);
    if (directed.has(key)) say(`two faces run the same way along edge ${h}`);
    directed.add(key);
    if (twin[h]! < 0) {
      // A border must really be one.
      const back = mesh.around(mesh.to(h)).some((e) => mesh.to(e) === mesh.from(h));
      if (back) say(`edge ${h} is not joined to its neighbour`);
    }
  }
  for (let p = 0; p < pointCount; p++) {
    if (mesh.from(mesh.fan[p]!) !== p) say(`the fan of point ${p} starts elsewhere`);
    else if (mesh.around(p).length !== perPoint[p]) say(`point ${p} has more than one fan`);
  }
  if (mesh.uv?.some((v) => !Number.isFinite(v))) say("a texture position is nowhere");
  return out;
}

/** A mesh as lists that can be changed, for edits. */
export class Draft {
  readonly points: number[];
  readonly faces: (FaceDraft | null)[];
  constructor(mesh?: Mesh) {
    this.points = mesh ? Array.from(mesh.points) : [];
    this.faces = mesh ? Array.from({ length: mesh.faceCount }, (_, f) => faceOf(mesh, f)) : [];
  }
  get count() {
    return this.points.length / 3;
  }
  point(i: number): V3 {
    return [this.points[i * 3]!, this.points[i * 3 + 1]!, this.points[i * 3 + 2]!];
  }
  add(p: V3): number {
    this.points.push(p[0], p[1], p[2]);
    return this.count - 1;
  }
  move(i: number, p: V3) {
    this.points[i * 3] = p[0];
    this.points[i * 3 + 1] = p[1];
    this.points[i * 3 + 2] = p[2];
  }
  face(face: FaceDraft): number {
    this.faces.push(face);
    return this.faces.length - 1;
  }
  build(): Built {
    return buildMesh(this.points, this.faces);
  }
}

export function faceOf(mesh: Mesh, f: number): FaceDraft {
  const [from, to] = [mesh.starts[f]!, mesh.starts[f + 1]!];
  return {
    points: Array.from(mesh.corners.subarray(from, to)),
    uv: mesh.uv ? Array.from(mesh.uv.subarray(from * 2, to * 2)) : undefined,
    marks: Array.from(mesh.marks.subarray(from, to)),
    material: mesh.material[f]!,
    smooth: mesh.smooth[f] === 1,
  };
}
