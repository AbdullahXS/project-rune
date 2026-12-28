/** What a scene shows at one moment as triangles, a tree of boxes and tables of surfaces. */
import type { Bvh } from "@rune/mesh";
import {
  type BufferGeometry,
  type Material,
  Matrix3,
  Matrix4,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type Texture,
} from "three";
import type { Look } from "../scene/materials.ts";
import type { Drawn } from "../scene/objects.ts";

/** Triangles after copies. More would not fit into the memory of common graphics chips. */
export const MAX_TRIANGLES = 3_000_000;
export const MAX_MAPS = 48;
/** Texels of one material: values, then one texture transform per map in two texels each. */
export const MATERIAL_TEXELS = 17;
export const FLAGS = { casts: 1, receives: 2, thin: 4 } as const;

export interface TraceMesh {
  /** Nine numbers per triangle, in scene space. */
  corners: Float32Array;
  /** Twelve per triangle: for each corner its normal on an octahedron, and its texture place. */
  shade: Float32Array;
  material: Uint16Array;
  flags: Uint8Array;
}
export interface TraceSurfaces {
  data: Float32Array;
  count: number;
  maps: Texture[];
}

/** A unit vector as two numbers. */
export function octahedral(x: number, y: number, z: number): [number, number] {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  const [u, v] = [x / s, y / s];
  if (z >= 0) return [u, v];
  return [(1 - Math.abs(v)) * (u >= 0 ? 1 : -1), (1 - Math.abs(u)) * (v >= 0 ? 1 : -1)];
}

const triangles = (g: BufferGeometry) =>
  Math.floor((g.getIndex()?.count ?? g.getAttribute("position").count) / 3);

export function countTriangles(drawn: readonly Drawn[]): number {
  return drawn.reduce((sum, d) => sum + triangles(d.mesh.geometry) * d.mesh.count, 0);
}

export function traceMesh(drawn: readonly Drawn[], surfaceOf: (look: Look) => number): TraceMesh {
  const total = countTriangles(drawn);
  const corners = new Float32Array(total * 9);
  const shade = new Float32Array(total * 12);
  const material = new Uint16Array(total);
  const flags = new Uint8Array(total);
  let next = 0;
  for (const { mesh, looks, casts } of drawn) {
    const { geometry } = mesh;
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    const uv = geometry.getAttribute("uv");
    const index = geometry.getIndex();
    const count = triangles(geometry);
    const ids = looks.map(surfaceOf);
    const slots = new Uint16Array(count).fill(ids[0] ?? 0);
    if (looks.length > 1) {
      // A triangle of no group is not drawn.
      slots.fill(0xffff);
      for (const g of geometry.groups) {
        slots.fill(ids[g.materialIndex ?? 0] ?? 0, g.start / 3, (g.start + g.count) / 3);
      }
    }
    const thin = looks.map((l) => l.material.side !== 0);
    const flag =
      (casts ? FLAGS.casts : 0) |
      (mesh.receiveShadow ? FLAGS.receives : 0) |
      (thin.some(Boolean) ? FLAGS.thin : 0);
    const places = mesh.instanceMatrix.array;
    const mirrored = (mesh.matrix.elements[0] as number) < 0 ? -1 : 1;
    for (let copy = 0; copy < mesh.count; copy++) {
      const m = Array.from(places.subarray(copy * 16, copy * 16 + 16)) as number[];
      for (let c = 0; c < 4; c++) m[c * 4]! *= mirrored;
      const at = (i: number) => m[i] as number;
      const turned = new Matrix3().setFromMatrix4(new Matrix4().fromArray(m));
      const flipped = turned.determinant() < 0;
      const n = turned.invert().transpose().elements;
      for (let t = 0; t < count; t++) {
        if (slots[t] === 0xffff) continue;
        for (let k = 0; k < 3; k++) {
          // A mirrored copy is run around the other way, so that its outside stays outside.
          const from = t * 3 + (flipped ? 2 - k : k);
          const i = index ? index.getX(from) : from;
          const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
          const p = next * 9 + k * 3;
          corners[p] = at(0) * x + at(4) * y + at(8) * z + at(12);
          corners[p + 1] = at(1) * x + at(5) * y + at(9) * z + at(13);
          corners[p + 2] = at(2) * x + at(6) * y + at(10) * z + at(14);
          const s = next * 12 + k * 4;
          if (normal) {
            const [a, b, c] = [normal.getX(i), normal.getY(i), normal.getZ(i)];
            const [u, v] = octahedral(
              n[0]! * a + n[3]! * b + n[6]! * c,
              n[1]! * a + n[4]! * b + n[7]! * c,
              n[2]! * a + n[5]! * b + n[8]! * c,
            );
            shade[s] = u;
            shade[s + 1] = v;
          }
          if (uv) {
            shade[s + 2] = uv.getX(i);
            shade[s + 3] = uv.getY(i);
          }
        }
        material[next] = slots[t]!;
        flags[next] = flag;
        next++;
      }
    }
  }
  return {
    corners: corners.subarray(0, next * 9),
    shade: shade.subarray(0, next * 12),
    material: material.subarray(0, next),
    flags: flags.subarray(0, next),
  };
}

/** Numbers of the surfaces as they are asked for, and their table for the shader. */
export class Surfaces {
  private readonly ids = new Map<Look, number>();
  private readonly rows: number[][] = [];
  private readonly maps: Texture[] = [];

  readonly of = (look: Look): number => {
    let id = this.ids.get(look);
    if (id === undefined) {
      id = this.rows.length;
      this.ids.set(look, id);
      this.rows.push(this.row(look));
    }
    return id;
  };

  private map(texture: Texture | null | undefined): number {
    if (!texture) return -1;
    const at = this.maps.findIndex((m) => m.source === texture.source && m.uuid === texture.uuid);
    if (at >= 0) return at;
    return this.maps.length < MAX_MAPS ? this.maps.push(texture) - 1 : -1;
  }

  private row({ material, surface, glass, label }: Look): number[] {
    const m = material as Material & Partial<MeshPhysicalMaterial>;
    const lit = material instanceof MeshStandardMaterial;
    const physical = material instanceof MeshPhysicalMaterial;
    const [r, g, b] = (m.color?.toArray() ?? [1, 1, 1]) as [number, number, number];
    const [er, eg, eb] = (m.emissive?.toArray() ?? [0, 0, 0]) as [number, number, number];
    const gain = m.emissiveIntensity ?? 1;
    const maps = [
      m.map,
      m.normalMap,
      m.roughnessMap,
      m.metalnessMap,
      m.emissiveMap,
      m.alphaMap,
    ] as (Texture | null | undefined)[];
    const opacity = glass ? glass.coverage : surface === "blend" ? m.opacity : 1;
    // An unlit material glows in its own colour.
    const glow = lit ? [er * gain, eg * gain, eb * gain] : [r, g, b];
    const row = [
      ...(lit ? [r, g, b] : [0, 0, 0]),
      opacity,
      m.metalness ?? 0,
      m.roughness ?? 1,
      (physical && m.clearcoat) || 0,
      (physical && m.clearcoatRoughness) || 0,
      glass?.transmission ?? 0,
      glass?.ior ?? (physical ? m.ior! : 1.5),
      m.alphaTest ?? 0,
      m.normalScale?.x ?? 1,
      ...glow,
      // Rune's own maps show the material's colour where they are see-through.
      label ? 1 : 0,
      m.normalScale?.y ?? 1,
      lit ? 0 : 1,
      // Files may leave numbers in the opacity of a picture that is not to be used.
      surface === "blend" || m.alphaTest ? 1 : 0,
      0,
    ];
    for (const texture of maps) {
      if (texture?.matrixAutoUpdate) texture.updateMatrix();
      const e = texture?.matrix.elements ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];
      row.push(this.map(texture), e[0]!, e[3]!, e[6]!, e[1]!, e[4]!, e[7]!, 0);
    }
    return row;
  }

  get table(): TraceSurfaces {
    const count = Math.max(1, this.rows.length);
    const data = room(count * MATERIAL_TEXELS);
    this.rows.forEach((row, i) => {
      data.set(row, i * MATERIAL_TEXELS * 4);
    });
    return { data, count, maps: this.maps };
  }
}

const WIDTH = 4096;
/** Numbers for a table of so many texels, already as large as the texture they go into. */
const room = (texels: number) =>
  new Float32Array(WIDTH * Math.max(1, Math.ceil(texels / WIDTH)) * 4);

/** Triangles in the order of the tree, as the shader reads them: three texels each. */
export function packTriangles(mesh: TraceMesh, { order }: Pick<Bvh, "order">) {
  const places = room(order.length * 3);
  const shade = new Float32Array(places.length);
  order.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      places.set(mesh.corners.subarray(t * 9 + k * 3, t * 9 + k * 3 + 3), i * 12 + k * 4);
    }
    places[i * 12 + 3] = mesh.material[t]!;
    places[i * 12 + 7] = mesh.flags[t]!;
    shade.set(mesh.shade.subarray(t * 12, t * 12 + 12), i * 12);
  });
  return { places, shade };
}

export function packNodes({ boxes, links, nodes }: Pick<Bvh, "boxes" | "links" | "nodes">) {
  const out = room(nodes * 2);
  for (let i = 0; i < nodes; i++) {
    out.set(boxes.subarray(i * 6, i * 6 + 3), i * 8);
    out[i * 8 + 3] = links[i * 2]!;
    out.set(boxes.subarray(i * 6 + 3, i * 6 + 6), i * 8 + 4);
    out[i * 8 + 7] = links[i * 2 + 1]!;
  }
  return out;
}

/** How many nodes may wait while a ray goes down the tree. */
export function depthOf({ links, nodes }: Pick<Bvh, "links" | "nodes">): number {
  const depth = new Uint16Array(nodes);
  let most = 0;
  for (let i = 0; i < nodes; i++) {
    most = Math.max(most, depth[i]!);
    if (links[i * 2 + 1]) continue;
    // Children come after their parent.
    if (i + 1 < nodes) depth[i + 1] = depth[i]! + 1;
    if (links[i * 2]!) depth[links[i * 2]!] = depth[i]! + 1;
  }
  return most;
}
