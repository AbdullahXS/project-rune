import { buildMesh, type FaceDraft, MESH_LIMITS, type Mesh, MeshError } from "../mesh.ts";

/**
 * Rune's own file of a mesh: flat lists of numbers behind a header of 32 bytes, little-endian.
 * About 40 bytes a face; a cube is under a kilobyte.
 */
const MAGIC = 0x48534d52;
const VERSION = 1;
const HEADER = 32;

export function writeMesh(mesh: Mesh): Uint8Array<ArrayBuffer> {
  const { pointCount: p, faceCount: f, cornerCount: c, uv } = mesh;
  const size = HEADER + p * 12 + (uv ? c * 8 : 0) + c * 4 + f * 4 + c + f;
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  [MAGIC, VERSION, p, f, c, uv ? 1 : 0].forEach((v, i) => {
    view.setUint32(i * 4, v, true);
  });
  let at = HEADER;
  for (const v of mesh.points) {
    view.setFloat32(at, v, true);
    at += 4;
  }
  if (uv) {
    for (const v of uv) {
      view.setFloat32(at, v, true);
      at += 4;
    }
  }
  for (const v of mesh.corners) {
    view.setUint32(at, v, true);
    at += 4;
  }
  for (let i = 0; i < f; i++) {
    view.setUint16(at, mesh.sides(i), true);
    view.setUint16(at + 2, mesh.material[i]!, true);
    at += 4;
  }
  bytes.set(mesh.marks, at);
  bytes.set(mesh.smooth, at + c);
  return bytes;
}

const damaged = () => new MeshError("The mesh file is damaged.");

/** Reads a stored mesh. The file may come from anywhere, so every number in it is checked. */
export function readMesh(bytes: Uint8Array): Mesh {
  if (bytes.byteLength < HEADER) throw damaged();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const [magic, version, p, f, c, textured] = [0, 1, 2, 3, 4, 5].map((i) =>
    view.getUint32(i * 4, true),
  ) as [number, number, number, number, number, number];
  if (magic !== MAGIC) throw new MeshError("This is not a mesh.");
  if (version !== VERSION) throw new MeshError("This mesh was made by a newer version of Rune.");
  if (p > MESH_LIMITS.points || c > MESH_LIMITS.corners || f > c || textured > 1) throw damaged();
  if (bytes.byteLength !== HEADER + p * 12 + textured * c * 8 + c * 4 + f * 4 + c + f)
    throw damaged();
  const points = new Float64Array(p * 3);
  let at = HEADER;
  const number = () => {
    const v = view.getFloat32(at, true);
    at += 4;
    if (!(Math.abs(v) <= 1e9)) throw damaged();
    return v;
  };
  for (let i = 0; i < points.length; i++) points[i] = number();
  const uvAt = at;
  if (textured) for (let i = 0; i < c * 2; i++) number();
  const cornersAt = at;
  const facesAt = cornersAt + c * 4;
  const marksAt = facesAt + f * 4;
  const faces: FaceDraft[] = [];
  let h = 0;
  for (let i = 0; i < f; i++) {
    const n = view.getUint16(facesAt + i * 4, true);
    if (n < 3 || n > MESH_LIMITS.sides || h + n > c) throw damaged();
    const own: number[] = [];
    const uv: number[] = [];
    const marks: number[] = [];
    for (let k = h; k < h + n; k++) {
      const v = view.getUint32(cornersAt + k * 4, true);
      if (v >= p) throw damaged();
      own.push(v);
      marks.push(bytes[marksAt + k]! & 3);
      if (textured) {
        uv.push(view.getFloat32(uvAt + k * 8, true), view.getFloat32(uvAt + k * 8 + 4, true));
      }
    }
    faces.push({
      points: own,
      marks,
      uv: textured ? uv : undefined,
      material: view.getUint16(facesAt + i * 4 + 2, true),
      smooth: bytes[marksAt + c + i] === 1,
    });
    h += n;
  }
  if (h !== c) throw damaged();
  return buildMesh(points, faces).mesh;
}
