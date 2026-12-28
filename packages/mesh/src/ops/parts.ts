import { buildMesh, type FaceDraft, faceOf, type Mesh } from "../mesh.ts";
import type { Picked } from "../select.ts";
import { determinant, type M4, place } from "../vec.ts";
import { reversed } from "./edit.ts";

export interface Part {
  mesh: Mesh;
  /** Where it goes. A mirroring one turns the faces over, so that the outside stays outside. */
  matrix?: M4;
  /** The number each of its materials gets. */
  materials?: readonly number[];
}

/** Several meshes in one, side by side: nothing is welded. */
export function gather(parts: readonly Part[]): Mesh {
  const points: number[] = [];
  const faces: FaceDraft[] = [];
  for (const { mesh, matrix, materials } of parts) {
    const base = points.length / 3;
    for (let p = 0; p < mesh.pointCount; p++) {
      const at = mesh.point(p);
      const [x, y, z] = matrix ? place(matrix, at) : at;
      points.push(x, y, z);
    }
    const turned = matrix !== undefined && determinant(matrix) < 0;
    for (let f = 0; f < mesh.faceCount; f++) {
      const own = faceOf(mesh, f);
      const face = turned ? reversed(own) : own;
      faces.push({
        ...face,
        points: face.points.map((p) => p + base),
        material: materials?.[face.material] ?? face.material,
      });
    }
  }
  return buildMesh(points, faces).mesh;
}

/** The chosen faces as a mesh of their own, and what is left. */
export function separate(mesh: Mesh, picked: Picked): { taken: Mesh; rest: Mesh } | null {
  const chosen = new Set(picked.mode === "face" ? picked.ids : []);
  if (!chosen.size || chosen.size === mesh.faceCount) return null;
  const all = Array.from({ length: mesh.faceCount }, (_, f) => faceOf(mesh, f));
  const only = (keep: (f: number) => boolean) =>
    buildMesh(
      mesh.points,
      all.map((face, f) => (keep(f) ? face : null)),
    ).mesh;
  return { taken: only((f) => chosen.has(f)), rest: only((f) => !chosen.has(f)) };
}
