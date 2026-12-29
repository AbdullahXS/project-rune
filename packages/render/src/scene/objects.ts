/** The meshes of one frame: the maker's pieces, one instance per copy, moved from moment to moment. */
import {
  type FrameMaterial,
  type FrameSolid,
  IDENTITY4,
  type Matrix4,
  multiply4,
} from "@rune/motion";
import { type BufferGeometry, InstancedMesh, type Material, type Scene } from "three";
import type { LoadedMaps, Look, Materials } from "./materials.ts";
import type { PieceSurface, SolidMaker, SolidPiece } from "./solids.ts";
import { type Ball, placeBall } from "./volume.ts";

/** Shown where a scene names a material it does not have. */
const PLAIN: FrameMaterial = {
  color: [0.8, 0.8, 0.8, 1],
  metalness: 0,
  roughness: 0.6,
  clearcoat: 0,
  clearcoatRoughness: 0,
  transmission: 0,
  ior: 1.5,
  thickness: 0,
  emissive: [0, 0, 0, 1],
  emissiveIntensity: 0,
  opacity: 1,
  maps: {},
};

export interface Drawn {
  solid: string;
  mesh: InstancedMesh;
  looks: Look[];
  casts: boolean;
}

interface Batch {
  geometry: BufferGeometry;
  looks: Look[];
  mirrored: boolean;
  places: Matrix4[];
}

const determinant = (m: Matrix4) =>
  m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) -
  m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) +
  m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);

const MIRROR: Matrix4 = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export class Objects {
  /** Meshes of the frame last built, in the order of its solids. */
  drawn: Drawn[] = [];
  private meshes = new Map<string, InstancedMesh>();

  private readonly scene: Scene;
  private readonly materials: Materials;

  constructor(scene: Scene, materials: Materials) {
    this.scene = scene;
    this.materials = materials;
  }

  /** Puts the solids of one moment into the scene. */
  build(
    solids: readonly FrameSolid[],
    maker: SolidMaker,
    materials: Record<string, FrameMaterial>,
    maps: ReadonlyMap<string, LoadedMaps>,
  ) {
    const used = new Map<string, InstancedMesh>();
    this.drawn = [];
    for (const solid of solids) {
      if (!solid.matrices.length) continue;
      // Equal letters of one look share a draw.
      const batches = new Map<string, Batch>();
      for (const piece of maker.pieces(solid.shape, solid.matrices.length)) {
        if (piece.opacity <= 0) continue;
        const looks = this.looks(solid, piece, materials, maps);
        const places = solid.matrices.map((m) => multiply4(m, piece.matrix));
        for (const place of places) {
          const mirrored = determinant(place) < 0;
          const drawnWith = looks.map((l) => l.material.id).join();
          const key = `${solid.id}/${piece.geometry.id}/${drawnWith}/${mirrored}`;
          let batch = batches.get(key);
          if (!batch) {
            batch = { geometry: piece.geometry, looks, mirrored, places: [] };
            batches.set(key, batch);
          }
          // Mirrored copies go through a mirrored mesh, so three turns their faces the right way.
          batch.places.push(mirrored ? multiply4(MIRROR, place) : place);
        }
      }
      for (const [key, batch] of batches) {
        const mesh = this.mesh(key, batch);
        mesh.matrix.fromArray(batch.mirrored ? MIRROR : IDENTITY4);
        mesh.matrixWorld.copy(mesh.matrix);
        mesh.receiveShadow = solid.receiveShadow;
        used.set(key, mesh);
        const { looks } = batch;
        this.drawn.push({ solid: solid.id, mesh, looks, casts: solid.castShadow });
      }
    }
    for (const [key, mesh] of this.meshes) {
      if (used.get(key) === mesh) continue;
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this.meshes = used;
  }

  private mesh(key: string, { geometry, looks, places }: Batch): InstancedMesh {
    let mesh = this.meshes.get(key);
    if (mesh?.geometry !== geometry || mesh.count !== places.length) {
      if (mesh) {
        this.scene.remove(mesh);
        mesh.dispose();
      }
      mesh = new InstancedMesh(geometry, undefined, places.length);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      this.meshes.set(key, mesh);
      this.scene.add(mesh);
    }
    const array = mesh.instanceMatrix.array as Float32Array;
    places.forEach((m, i) => {
      array.set(m, i * 16);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.material = shown(looks, (l) => l.material);
    return mesh;
  }

  private looks(
    solid: FrameSolid,
    piece: SolidPiece,
    materials: Record<string, FrameMaterial>,
    maps: ReadonlyMap<string, LoadedMaps>,
  ): Look[] {
    const bothSides = piece.bothSides || (solid.shape.type === "plane" && solid.shape.bothSides);
    return piece.surfaces.map((surface: PieceSurface) => {
      if (surface.type === "own") return this.materials.own(surface.material, piece.opacity);
      const own = maps.get(surface.material) ?? {};
      const { wash } = surface;
      return this.materials.scene(
        materials[surface.material] ?? PLAIN,
        // A picture that was put on the material wins, and is tinted as by a single colour.
        wash && !own.color ? { ...own, color: this.materials.wash(wash) } : own,
        {
          color: wash && !own.color ? [1, 1, 1, wash.opacity] : surface.color,
          opacity: piece.opacity,
          bothSides,
        },
      );
    });
  }

  /** A sphere around every copy of every mesh. */
  balls(visit: (ball: Ball, drawn: Drawn) => void) {
    for (const drawn of this.drawn) {
      const { geometry, instanceMatrix, count, matrix } = drawn.mesh;
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      const sphere = geometry.boundingSphere!;
      const base: Ball = { center: sphere.center.toArray(), radius: sphere.radius };
      const mirrored = matrix.elements[0]! < 0;
      for (let i = 0; i < count; i++) {
        const ball = placeBall(base, instanceMatrix.array, i * 16);
        if (mirrored) ball.center[0] = -ball.center[0];
        visit(ball, drawn);
      }
    }
  }

  clear() {
    for (const mesh of this.meshes.values()) {
      this.scene.remove(mesh);
      mesh.dispose();
    }
    this.meshes.clear();
    this.drawn = [];
  }
}

/** One material, or one per geometry group. */
export function shown(looks: Look[], pick: (look: Look) => Material): Material | Material[] {
  return looks.length === 1 ? pick(looks[0]!) : looks.map(pick);
}
