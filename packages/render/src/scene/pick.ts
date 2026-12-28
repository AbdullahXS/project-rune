/** Which object a ray meets, and how large objects are. Works on the geometry, not on pixels. */

import type { Vec3 } from "@rune/document";
import { apply4, type FrameSolid, type Matrix4, multiply4, type SceneFrame } from "@rune/motion";
import {
  type BufferGeometry,
  DoubleSide,
  Matrix4 as M4,
  type Material,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
} from "three";
import type { SolidMaker } from "./solids.ts";

export interface SceneRay {
  from: Vec3;
  /** Any length. */
  direction: Vec3;
}
export interface SceneBox {
  min: Vec3;
  max: Vec3;
}

const flat = new MeshBasicMaterial({ side: DoubleSide });

/** The nearest object along the ray. */
export const pickSolid = (maker: SolidMaker, scene: SceneFrame, ray: SceneRay): string | null =>
  meetSolid(maker, scene, ray)?.id ?? null;

/** The same, with the place where the ray meets it. */
export function meetSolid(
  maker: SolidMaker,
  scene: SceneFrame,
  ray: SceneRay,
): { id: string; point: Vec3 } | null {
  const caster = new Raycaster(new Vector3(...ray.from), new Vector3(...ray.direction).normalize());
  const mesh = new Mesh<BufferGeometry, Material | Material[]>(undefined, flat);
  mesh.matrixAutoUpdate = false;
  let best: { id: string; distance: number; point: Vec3 } | null = null;
  for (const solid of scene.solids) {
    for (const piece of maker.pieces(solid.shape, solid.matrices.length)) {
      if (piece.opacity <= 0) continue;
      mesh.geometry = piece.geometry;
      // Geometry with groups is only met where a material covers it.
      mesh.material = piece.surfaces.length > 1 ? piece.surfaces.map(() => flat) : flat;
      for (const place of solid.matrices) {
        mesh.matrixWorld.fromArray(multiply4(place, piece.matrix) as number[]);
        const hit = caster.intersectObject(mesh, false)[0];
        if (hit && (!best || hit.distance < best.distance)) {
          best = { id: solid.id, distance: hit.distance, point: hit.point.toArray() };
        }
      }
    }
  }
  return best && { id: best.id, point: best.point };
}

/** The box around an object's geometry, in its own space: copies and groups left out. */
export function solidBox(maker: SolidMaker, solid: FrameSolid): SceneBox | null {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const place = new M4();
  for (const piece of maker.pieces(solid.shape, solid.matrices.length)) {
    if (!piece.geometry.boundingBox) piece.geometry.computeBoundingBox();
    const own = piece.geometry.boundingBox;
    if (!own || own.isEmpty()) continue;
    const box = own.clone().applyMatrix4(place.fromArray(piece.matrix as number[]));
    box.min.toArray().forEach((v, i) => {
      min[i] = Math.min(min[i] as number, v);
    });
    box.max.toArray().forEach((v, i) => {
      max[i] = Math.max(max[i] as number, v);
    });
  }
  return min[0] <= max[0] ? { min, max } : null;
}

/** Corners of a box after a matrix, for drawing it. */
export const boxCorners = ({ min, max }: SceneBox, m: Matrix4): Vec3[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    apply4(m, [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]),
  );
