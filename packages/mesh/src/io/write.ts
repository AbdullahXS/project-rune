import { type Mesh, MeshError } from "../mesh.ts";
import { drawable, textureOf, trianglesOf } from "../surface.ts";
import { cross, determinant, type M4, place, sub, unit, type V3 } from "../vec.ts";

/** Files other programs read: glTF, OBJ and STL. */
export interface OutMaterial {
  name: string;
  /** Red, green, blue and opacity as shown on screen, 0 to 1. */
  color: readonly [number, number, number, number];
  metal: number;
  rough: number;
}
export interface OutObject {
  name: string;
  mesh: Mesh;
  /** Where it stands in the scene. */
  matrix: M4;
  materials: readonly OutMaterial[];
  edgeAngle?: number;
}

const MOST = 1024 * 1024 * 1024;
/** glTF counts in metres. A unit in Rune is a millimetre, as in the STL. */
const METRES = 0.001;
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const PLAIN: OutMaterial = { name: "Material", color: [0.8, 0.8, 0.8, 1], metal: 0, rough: 0.5 };

export function writeGlb(objects: readonly OutObject[]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  const store = (
    data: Float32Array | Uint32Array,
    type: "VEC3" | "VEC2" | "SCALAR",
    more: object = {},
  ) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const index = type === "SCALAR";
    bufferViews.push({
      buffer: 0,
      byteOffset: size,
      byteLength: bytes.length,
      target: index ? 34963 : 34962,
    });
    parts.push(bytes);
    size += bytes.length;
    if (size > MOST) throw new MeshError("The objects are too large for one file.");
    const wide = { VEC3: 3, VEC2: 2, SCALAR: 1 }[type];
    accessors.push({
      bufferView: bufferViews.length - 1,
      componentType: index ? 5125 : 5126,
      count: data.length / wide,
      type,
      ...more,
    });
    return accessors.length - 1;
  };
  const materials: OutMaterial[] = [];
  const materialId = (m: OutMaterial) => {
    const at = materials.indexOf(m);
    return at >= 0 ? at : materials.push(m) - 1;
  };
  const meshes = objects.map(({ name, mesh, materials: own, edgeAngle }) => {
    const { positions, normals, uvs, index, groups } = drawable(mesh, edgeAngle);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    positions.forEach((v, i) => {
      min[i % 3] = Math.min(min[i % 3]!, v);
      max[i % 3] = Math.max(max[i % 3]!, v);
    });
    const attributes = {
      POSITION: store(positions, "VEC3", { min, max }),
      NORMAL: store(normals, "VEC3"),
      // glTF counts from the top of the picture, Rune from below.
      TEXCOORD_0: store(
        uvs.map((v, i) => (i % 2 ? 1 - v : v)),
        "VEC2",
      ),
    };
    return {
      name,
      primitives: groups.map((g) => ({
        attributes,
        indices: store(index.slice(g.start, g.start + g.count), "SCALAR"),
        material: materialId(own[g.material] ?? own[0] ?? PLAIN),
      })),
    };
  });
  const root = objects.length;
  const json = {
    asset: { version: "2.0", generator: "Rune" },
    scene: 0,
    scenes: [{ nodes: [root] }],
    nodes: [
      ...objects.map(({ name, matrix }, i) => ({ name, mesh: i, matrix: Array.from(matrix) })),
      { name: "Scene", scale: [METRES, METRES, METRES], children: objects.map((_, i) => i) },
    ],
    meshes,
    materials: materials.map(({ name, color: [r, g, b, a], metal, rough }) => ({
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [linear(r), linear(g), linear(b), a],
        metallicFactor: metal,
        roughnessFactor: rough,
      },
      ...(a < 1 && { alphaMode: "BLEND" }),
    })),
    accessors,
    bufferViews,
    buffers: [{ byteLength: size }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const padded = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(28 + padded + size);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, padded, 0x4e4f534a].forEach((v, i) => {
    view.setUint32(i * 4, v, true);
  });
  out.fill(0x20, 20, 20 + padded);
  out.set(text, 20);
  view.setUint32(20 + padded, size, true);
  view.setUint32(24 + padded, 0x004e4942, true);
  let at = 28 + padded;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const clean = (name: string) => name.replace(/[\r\n\\]+/g, " ").trim() || "Object";
const short = (v: number) => String(Math.round(v * 1e6) / 1e6);

/** Keeps faces with four and more sides, which the other two cannot. */
export function writeObj(objects: readonly OutObject[]): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let lines: string[] = ["# Rune"];
  let size = 0;
  const flush = () => {
    const bytes = encoder.encode(`${lines.join("\n")}\n`);
    size += bytes.length;
    if (size > MOST) throw new MeshError("The objects are too large for one file.");
    chunks.push(bytes);
    lines = [];
  };
  const say = (line: string) => {
    if (lines.push(line) > 50_000) flush();
  };
  let [base, uvBase] = [1, 1];
  for (const { name, mesh, matrix, materials } of objects) {
    const turned = determinant(matrix) < 0;
    const uv = textureOf(mesh);
    say(`o ${clean(name)}`);
    for (let p = 0; p < mesh.pointCount; p++) {
      say(`v ${place(matrix, mesh.point(p)).map(short).join(" ")}`);
    }
    for (let h = 0; h < mesh.cornerCount; h++) {
      say(`vt ${short(uv[h * 2]!)} ${short(uv[h * 2 + 1]!)}`);
    }
    let [material, smooth] = [-1, -1];
    for (let f = 0; f < mesh.faceCount; f++) {
      if (mesh.material[f] !== material) {
        material = mesh.material[f]!;
        say(`usemtl ${clean((materials[material] ?? materials[0] ?? PLAIN).name)}`);
      }
      if (mesh.smooth[f] !== smooth) {
        smooth = mesh.smooth[f]!;
        say(smooth ? "s 1" : "s off");
      }
      const corners: string[] = [];
      for (let h = mesh.starts[f]!; h < mesh.starts[f + 1]!; h++) {
        corners.push(`${mesh.from(h) + base}/${h + uvBase}`);
      }
      say(`f ${(turned ? corners.reverse() : corners).join(" ")}`);
    }
    base += mesh.pointCount;
    uvBase += mesh.cornerCount;
  }
  flush();
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** Binary STL in millimetres, standing upright: printers take z as up. */
export function writeStl(objects: readonly OutObject[]): Uint8Array<ArrayBuffer> {
  const lists = objects.map((o) => trianglesOf(o.mesh).corners);
  const count = lists.reduce((sum, l) => sum + l.length / 3, 0);
  if (84 + count * 50 > MOST) throw new MeshError("The objects are too large for one file.");
  const out = new Uint8Array(84 + count * 50);
  out.set(new TextEncoder().encode("Rune"));
  const view = new DataView(out.buffer);
  view.setUint32(80, count, true);
  let at = 84;
  objects.forEach(({ mesh, matrix }, i) => {
    const turned = determinant(matrix) < 0;
    const list = lists[i]!;
    for (let t = 0; t < list.length; t += 3) {
      const p = [0, 1, 2].map((k): V3 => {
        const [x, y, z] = place(matrix, mesh.point(mesh.from(list[t + (turned ? 2 - k : k)]!)));
        return [x, -z, y];
      }) as [V3, V3, V3];
      const n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
      for (const v of [n, ...p]) {
        for (const c of v) {
          view.setFloat32(at, c, true);
          at += 4;
        }
      }
      at += 2;
    }
  });
  return out;
}
