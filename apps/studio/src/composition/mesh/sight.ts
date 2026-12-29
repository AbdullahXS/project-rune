import type { Vec2, Vec3 } from "@rune/document";
import {
  edgeLoop,
  faceAt,
  faceNormals,
  type Mesh,
  type Mode,
  type Picked,
  SEAM,
  SHARP,
} from "@rune/mesh";
import { apply, apply4, invert4, type Matrix4, multiply4, SENSOR_WIDTH } from "@rune/motion";
import type { Ray, SceneSight } from "../scene/view.ts";

/** A mesh as it lies on the screen: where its points are, and which faces look at the viewer. */
export interface Projected {
  mesh: Mesh;
  /** x and y per point; NaN behind the camera. */
  at: Float32Array;
  /** 1 for faces seen from their front. */
  front: Uint8Array;
  /** Where the viewer stands, in the mesh's own space. */
  eye: Vec3;
}

/** `screen` turns composition pixels into screen pixels. */
export function project(
  mesh: Mesh,
  world: Matrix4,
  { frame, matrix }: SceneSight,
  screen: (p: Vec2) => Vec2,
): Projected | null {
  const view = invert4(frame.camera.matrix);
  const back = invert4(world);
  if (!view || !back) return null;
  // Straight through the numbers: a call per point is too slow for large meshes.
  const m = multiply4(view, world) as number[];
  const k = (frame.width * frame.camera.lens) / SENSOR_WIDTH;
  const place = (p: Vec2) => screen(apply(matrix, p));
  const [o, x1, y1] = [place([0, 0]), place([1, 0]), place([0, 1])];
  const [ax, ay, bx, by] = [x1[0] - o[0], x1[1] - o[1], y1[0] - o[0], y1[1] - o[1]];
  const p = mesh.points;
  const at = new Float32Array(mesh.pointCount * 2).fill(Number.NaN);
  for (let i = 0; i < mesh.pointCount; i++) {
    const [x, y, z] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
    const depth = -(m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
    if (depth <= 1e-3) continue;
    const u = ((m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) * k) / depth;
    const v = (-(m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) * k) / depth;
    at[i * 2] = o[0] + ax * u + bx * v;
    at[i * 2 + 1] = o[1] + ay * u + by * v;
  }
  const c = frame.camera.matrix;
  const eye = apply4(back, [c[12]!, c[13]!, c[14]!]);
  const normals = faceNormals(mesh);
  const front = new Uint8Array(mesh.faceCount);
  for (let f = 0; f < mesh.faceCount; f++) {
    const q = mesh.from(mesh.starts[f]!) * 3;
    let d = 0;
    for (let j = 0; j < 3; j++) d += normals[f * 3 + j]! * (eye[j]! - p[q + j]!);
    front[f] = d > 0 ? 1 : 0;
  }
  return { mesh, at, front, eye };
}

/** A line of sight in the mesh's own space. */
export function intoMesh(world: Matrix4, ray: Ray): Ray | null {
  const back = invert4(world);
  if (!back) return null;
  const from = apply4(back, ray.from);
  const to = apply4(back, [0, 1, 2].map((i) => ray.from[i]! + ray.direction[i]!) as Vec3);
  return { from, direction: [0, 1, 2].map((i) => to[i]! - from[i]!) as Vec3 };
}

/** Whether nothing of the mesh lies between the viewer and a place on it. */
function seen({ mesh, eye }: Projected, place: Vec3): boolean {
  const way = [0, 1, 2].map((i) => place[i]! - eye[i]!) as Vec3;
  return !faceAt(mesh, eye, way, 1 - 1e-4);
}
const middle = (mesh: Mesh, h: number): Vec3 => {
  const [a, b] = [mesh.point(mesh.from(h)), mesh.point(mesh.to(h))];
  return [0, 1, 2].map((i) => (a[i]! + b[i]!) / 2) as Vec3;
};

const REACH = 12;
/** The point, edge or face under the pointer, or -1. */
export function under(
  view: Projected,
  mode: Mode,
  pointer: Vec2,
  ray: Ray | null,
  through: boolean,
  reach = REACH,
): number {
  const { mesh, at } = view;
  if (mode === "face") return (ray && faceAt(mesh, ray.from, ray.direction)?.face) ?? -1;
  const found: { id: number; far: number }[] = [];
  if (mode === "point") {
    for (let i = 0; i < mesh.pointCount; i++) {
      const far = Math.hypot(at[i * 2]! - pointer[0], at[i * 2 + 1]! - pointer[1]);
      if (far < reach) found.push({ id: i, far });
    }
  } else {
    for (const h of edgeList(mesh)) {
      const far = distanceTo(view, h, pointer);
      if (far < reach) found.push({ id: h, far });
    }
  }
  found.sort((a, b) => a.far - b.far);
  if (through) return found[0]?.id ?? -1;
  // Enough tries for a crowded spot; further ones would not be meant.
  const near = found.slice(0, 40).find(({ id }) => {
    if (mode === "point") return seen(view, mesh.point(id));
    return seen(view, middle(mesh, id)) || seen(view, nearestOn(view, id, pointer));
  });
  return near?.id ?? -1;
}

const lists = new WeakMap<Mesh, number[]>();
export function edgeList(mesh: Mesh): number[] {
  let list = lists.get(mesh);
  if (!list) {
    list = mesh.edges();
    lists.set(mesh, list);
  }
  return list;
}
function share({ mesh, at }: Projected, h: number, [x, y]: Vec2): number {
  const [a, b] = [mesh.from(h) * 2, mesh.to(h) * 2];
  const [dx, dy] = [at[b]! - at[a]!, at[b + 1]! - at[a + 1]!];
  const t = ((x - at[a]!) * dx + (y - at[a + 1]!) * dy) / (dx * dx + dy * dy || 1);
  return Math.min(1, Math.max(0, t));
}
function distanceTo(view: Projected, h: number, p: Vec2): number {
  const { mesh, at } = view;
  const t = share(view, h, p);
  const [a, b] = [mesh.from(h) * 2, mesh.to(h) * 2];
  return Math.hypot(
    at[a]! + (at[b]! - at[a]!) * t - p[0],
    at[a + 1]! + (at[b + 1]! - at[a + 1]!) * t - p[1],
  );
}
function nearestOn(view: Projected, h: number, p: Vec2): Vec3 {
  const t = share(view, h, p);
  const [a, b] = [view.mesh.point(view.mesh.from(h)), view.mesh.point(view.mesh.to(h))];
  return [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Vec3;
}

/** Everything inside a frame on the screen; only what can be seen, unless `through`. */
export function framed(view: Projected, mode: Mode, a: Vec2, b: Vec2, through: boolean): number[] {
  const { mesh, at, front } = view;
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
  const [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  const inside = new Uint8Array(mesh.pointCount);
  for (let i = 0; i < mesh.pointCount; i++) {
    const [x, y] = [at[i * 2]!, at[i * 2 + 1]!];
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1) inside[i] = 1;
  }
  if (mode === "point") {
    const out: number[] = [];
    inside.forEach((on, i) => {
      if (on && (through || seen(view, mesh.point(i)))) out.push(i);
    });
    return out;
  }
  if (mode === "edge") {
    return edgeList(mesh).filter(
      (h) => inside[mesh.from(h)] && inside[mesh.to(h)] && (through || seen(view, middle(mesh, h))),
    );
  }
  const out: number[] = [];
  for (let f = 0; f < mesh.faceCount; f++) {
    if (!through && !front[f]) continue;
    const loop = mesh.loop(f);
    if (!loop.every((p) => inside[p])) continue;
    const c = [0, 1, 2].map(
      (k) => loop.reduce((sum, p) => sum + mesh.points[p * 3 + k]!, 0) / loop.length,
    ) as Vec3;
    if (through || seen(view, c)) out.push(f);
  }
  return out;
}

/** A click with Shift adds or takes away; a double click takes the whole line or part. */
export function withPick(picked: Picked, id: number, more: boolean): Picked {
  if (!more) return { mode: picked.mode, ids: [id] };
  const on = picked.ids.includes(id);
  return {
    mode: picked.mode,
    ids: on ? picked.ids.filter((i) => i !== id) : [...picked.ids, id],
  };
}
export const lineOf = (mesh: Mesh, h: number) => edgeLoop(mesh, h);

export interface Paint {
  line: string;
  accent: string;
  seam: string;
  sharp: string;
}

/** Draws edges, points and what is picked. Lines behind the body are faint. */
export function drawMesh(
  ctx: CanvasRenderingContext2D,
  view: Projected,
  picked: Picked,
  paint: Paint,
  extra: { hover: number; ring: readonly [Vec2, Vec2][] },
) {
  const { mesh, at, front } = view;
  const edges = edgeList(mesh);
  const chosen = new Set(picked.ids);
  const path = (h: number) => {
    const [a, b] = [mesh.from(h) * 2, mesh.to(h) * 2];
    if (Number.isNaN(at[a]!) || Number.isNaN(at[b]!)) return;
    ctx.moveTo(at[a]!, at[a + 1]!);
    ctx.lineTo(at[b]!, at[b + 1]!);
  };
  const stroke = (list: Iterable<number>, style: string, width: number, alpha: number) => {
    ctx.beginPath();
    for (const h of list) path(h);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.globalAlpha = alpha;
    ctx.stroke();
  };
  const facing = (h: number) => {
    const t = mesh.twin[h]!;
    return front[mesh.faceOf[h]!] === 1 || (t >= 0 && front[mesh.faceOf[t]!] === 1);
  };
  const near: number[] = [];
  const far: number[] = [];
  const marked: { seam: number[]; sharp: number[] } = { seam: [], sharp: [] };
  for (const h of edges) {
    (facing(h) ? near : far).push(h);
    if (mesh.marks[h]! & SHARP) marked.sharp.push(h);
    if (mesh.marks[h]! & SEAM) marked.seam.push(h);
  }
  ctx.lineCap = "round";
  // A mesh finer than the screen would be one dark blot.
  const crowd = Math.min(1, 60_000 / Math.max(1, edges.length));
  if (far.length < 40_000) stroke(far, paint.line, 1, 0.14);
  stroke(near, paint.line, 1, 0.3 + 0.35 * crowd);
  if (marked.sharp.length < edges.length) stroke(marked.sharp, paint.sharp, 1.5, 0.9);
  if (marked.seam.length < edges.length) stroke(marked.seam, paint.seam, 2, 0.9);

  if (picked.mode === "face") {
    ctx.beginPath();
    for (const f of chosen) {
      if (f >= mesh.faceCount) continue;
      mesh.loop(f).forEach((p, i) => {
        if (i) ctx.lineTo(at[p * 2]!, at[p * 2 + 1]!);
        else ctx.moveTo(at[p * 2]!, at[p * 2 + 1]!);
      });
      ctx.closePath();
    }
    ctx.fillStyle = paint.accent;
    ctx.globalAlpha = 0.28;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = paint.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  if (picked.mode === "edge") stroke(chosen, paint.accent, 2.5, 1);
  const dot = (p: number, r: number, style: string, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = style;
    ctx.fillRect(at[p * 2]! - r, at[p * 2 + 1]! - r, r * 2, r * 2);
  };
  if (picked.mode === "point") {
    if (mesh.pointCount < 30_000) {
      const shown = new Uint8Array(mesh.pointCount);
      for (const h of near) {
        shown[mesh.from(h)] = 1;
        shown[mesh.to(h)] = 1;
      }
      for (let p = 0; p < mesh.pointCount; p++) dot(p, 1.75, paint.line, shown[p] ? 0.9 : 0.25);
    }
    for (const p of chosen) if (p < mesh.pointCount) dot(p, 3, paint.accent, 1);
  }
  const { hover, ring } = extra;
  if (hover >= 0) {
    if (picked.mode === "edge" && hover < mesh.cornerCount)
      stroke([hover], paint.accent, 2.5, 0.55);
    if (picked.mode === "point" && hover < mesh.pointCount) dot(hover, 3, paint.accent, 0.55);
    if (picked.mode === "face" && hover < mesh.faceCount) {
      ctx.beginPath();
      mesh.loop(hover).forEach((p) => {
        ctx.lineTo(at[p * 2]!, at[p * 2 + 1]!);
      });
      ctx.closePath();
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = paint.accent;
      ctx.fill();
    }
  }
  if (ring.length) {
    ctx.beginPath();
    for (const [a, b] of ring) {
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = paint.accent;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
