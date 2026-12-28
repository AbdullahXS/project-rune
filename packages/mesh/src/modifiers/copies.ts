import { buildMesh, Draft, type FaceDraft, faceOf, type Mesh } from "../mesh.ts";
import { reversed } from "../ops/edit.ts";
import { evenOffset } from "../ops/extrude.ts";
import { nearPoints } from "../ops/join.ts";
import { borders } from "../select.ts";
import { faceNormals } from "../surface.ts";
import { add, type M4, place, type V3 } from "../vec.ts";
import type { Axis } from "./deform.ts";
import { slice } from "./slice.ts";

/** Modifiers that add a second surface: mirror, array and thickness. */

const facesOf = (mesh: Mesh) => Array.from({ length: mesh.faceCount }, (_, f) => faceOf(mesh, f));

/**
 * The other half of a body, joined in the middle. With `cut` what already lies on the far side goes
 * first; points nearer to the middle than `weld` are drawn onto it, so that no gap is left.
 */
export function mirror(
  source: Mesh,
  { axis, at = 0, cut = true, weld }: { axis: Axis; at?: number; cut?: boolean; weld: number },
): Mesh {
  const k = "xyz".indexOf(axis);
  let mesh = source;
  if (cut) {
    const way: V3 = [0, 0, 0];
    way[k] = 1;
    mesh = slice(source, way, [at]);
  }
  const draft = new Draft(mesh);
  const on = (p: number) => Math.abs(draft.points[p * 3 + k]! - at) <= weld;
  const count = mesh.pointCount;
  const other = new Int32Array(count);
  for (let p = 0; p < count; p++) {
    if (on(p)) {
      draft.points[p * 3 + k] = at;
      other[p] = p;
      continue;
    }
    const q = draft.point(p);
    q[k] = 2 * at - q[k]!;
    other[p] = draft.add(q);
  }
  facesOf(mesh).forEach((face, f) => {
    // A face in the middle would be a wall inside the body.
    const flat = face.points.every(on);
    const beyond = cut && face.points.some((p) => mesh.points[p * 3 + k]! < at - weld);
    if (flat || beyond) {
      draft.faces[f] = null;
      return;
    }
    const twin = reversed(face);
    draft.face({ ...twin, points: twin.points.map((p) => other[p]!) });
  });
  const { mesh: made } = draft.build();
  return made.faceCount ? made : source;
}

/** Copies one after another, each moved from the one before by the same step. */
export function array(
  mesh: Mesh,
  { count, step, weld = 0 }: { count: number; step: M4; weld?: number },
): Mesh {
  const copies = Math.max(1, Math.round(count));
  const points: number[] = Array.from(mesh.points);
  const faces: FaceDraft[] = facesOf(mesh);
  const own = faces.slice();
  let last = Array.from({ length: mesh.pointCount }, (_, p) => mesh.point(p));
  for (let c = 1; c < copies; c++) {
    const base = points.length / 3;
    last = last.map((p) => place(step, p));
    for (const p of last) points.push(...p);
    for (const face of own) faces.push({ ...face, points: face.points.map((p) => p + base) });
  }
  if (weld > 0) {
    const places = Array.from(
      { length: points.length / 3 },
      (_, i): V3 => [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!],
    );
    const into = nearPoints(places, weld);
    // Two faces on one another, one from each copy, are a wall inside.
    const seen = new Map<string, number>();
    const inner = new Set<number>();
    faces.forEach((face, f) => {
      face.points = face.points.map((p) => into[p]!);
      const key = [...face.points].sort((a, b) => a - b).join();
      const twin = seen.get(key);
      if (twin === undefined) seen.set(key, f);
      else inner.add(f).add(twin);
    });
    return buildMesh(
      points,
      faces.map((face, f) => (inner.has(f) ? null : face)),
    ).mesh;
  }
  return buildMesh(points, faces).mesh;
}

/**
 * Gives a skin thickness. Each point moves so that all its faces move by the same amount: walls
 * stay even around corners. `side` is -1 for inwards, 1 for outwards, 0 for half and half.
 */
export function thicken(
  mesh: Mesh,
  { amount, side = -1 }: { amount: number; side?: number },
): Mesh {
  if (!(Math.abs(amount) > 0)) return mesh;
  const normals = faceNormals(mesh);
  const draft = new Draft(mesh);
  const count = mesh.pointCount;
  const [out, back] = [(amount * (side + 1)) / 2, (amount * (side - 1)) / 2];
  for (let p = 0; p < count; p++) {
    const step = evenOffset(
      mesh.around(p).map((h): V3 => {
        const f = mesh.faceOf[h]! * 3;
        return [normals[f]!, normals[f + 1]!, normals[f + 2]!];
      }),
    );
    const at = mesh.point(p);
    draft.move(p, add(at, step, out));
    draft.add(add(at, step, back));
  }
  for (const face of facesOf(mesh)) {
    const inner = reversed(face);
    draft.face({ ...inner, points: inner.points.map((p) => p + count) });
  }
  for (const loop of borders(mesh)) {
    for (const h of loop) {
      const [a, b] = [mesh.from(h), mesh.to(h)];
      const f = mesh.faceOf[h]!;
      const uv = mesh.uv && [h, mesh.next(h)].map((e) => [mesh.uv![e * 2]!, mesh.uv![e * 2 + 1]!]);
      draft.face({
        points: [b, a, a + count, b + count],
        uv: uv ? [...uv[1]!, ...uv[0]!, ...uv[0]!, ...uv[1]!] : undefined,
        marks: [2, 0, 2, 0],
        material: mesh.material[f]!,
        smooth: mesh.smooth[f] === 1,
      });
    }
  }
  return draft.build().mesh;
}
