import { buildMesh, type FaceDraft, MESH_LIMITS, type Mesh, MeshError } from "../mesh.ts";
import { agree } from "./triangles.ts";

export interface Opened {
  mesh: Mesh;
  /** Names of the materials, in the order the faces count them. */
  materials: string[];
  /** What the file had that was left out, in words. */
  warnings: string[];
}

export const OBJ_LIMITS = { bytes: 200 * 1024 * 1024, line: 1_000_000, materials: 64 } as const;

/**
 * Reads a Wavefront .obj from anywhere. Only points, texture places, faces, smoothing and names of
 * materials are looked at; nothing the file names is ever opened.
 */
export function readObj(bytes: Uint8Array): Opened {
  if (bytes.byteLength > OBJ_LIMITS.bytes) throw new MeshError("The file is over 200 MB.");
  const places: number[] = [];
  const texture: number[] = [];
  const faces: FaceDraft[] = [];
  const names = new Map<string, number>();
  const missed = new Set<string>();
  let corners = 0;
  let material = 0;
  let smooth = false;
  let textured = 0;

  const number = (text: string | undefined) => {
    const v = Number(text);
    if (text === undefined || text === "" || !(Math.abs(v) <= 1e9)) {
      throw new MeshError("The file has a number that cannot be read.");
    }
    return v;
  };
  /** From 1, or backwards from the last with a minus. */
  const reference = (text: string, count: number) => {
    const v = Number(text);
    const at = v < 0 ? count + v : v - 1;
    if (!Number.isInteger(v) || at < 0 || at >= count) {
      throw new MeshError("A face uses a point that is not in the file.");
    }
    return at;
  };
  const read = (line: string) => {
    const words = line.trim().split(/\s+/);
    switch (words[0]) {
      case "v":
        for (let k = 1; k <= 3; k++) places.push(number(words[k]));
        if (places.length > MESH_LIMITS.points * 3) throw new MeshError("The mesh is too large.");
        break;
      case "vt":
        texture.push(number(words[1]), number(words[2] ?? "0"));
        if (texture.length > MESH_LIMITS.corners * 2) throw new MeshError("The mesh is too large.");
        break;
      case "f": {
        const n = words.length - 1;
        if (n < 3) break;
        corners += n;
        if (n > MESH_LIMITS.sides || corners > MESH_LIMITS.corners) {
          throw new MeshError("The mesh is too large.");
        }
        const points: number[] = [];
        const uv: number[] = [];
        for (let i = 1; i <= n; i++) {
          const parts = words[i]!.split("/");
          points.push(reference(parts[0]!, places.length / 3));
          if (parts[1]) {
            const t = reference(parts[1], texture.length / 2) * 2;
            uv.push(texture[t]!, texture[t + 1]!);
          }
        }
        const whole = uv.length === n * 2;
        if (whole) textured++;
        faces.push({ points, uv: whole ? uv : undefined, material, smooth });
        break;
      }
      case "s":
        smooth = words[1] !== "off" && words[1] !== "0";
        break;
      case "usemtl": {
        const name = words.slice(1).join(" ").slice(0, 120) || "Material";
        let at = names.get(name);
        if (at === undefined) {
          at = Math.min(names.size, OBJ_LIMITS.materials - 1);
          if (names.size < OBJ_LIMITS.materials) names.set(name, at);
          else missed.add(`Only ${OBJ_LIMITS.materials} materials are kept apart.`);
        }
        material = at;
        break;
      }
      case "l":
      case "p":
        missed.add("Loose lines and points are not used.");
        break;
      case "curv":
      case "surf":
      case "curv2":
        missed.add("Curved surfaces are not used, only faces.");
        break;
      case "mtllib":
        missed.add("Colours are in a second file and are not read.");
        break;
    }
  };

  // Piece by piece: a file of 200 MB is never one string.
  const decoder = new TextDecoder();
  let rest = "";
  const step = 1 << 20;
  for (let at = 0; at < bytes.byteLength || at === 0; at += step) {
    const last = at + step >= bytes.byteLength;
    rest += decoder.decode(bytes.subarray(at, at + step), { stream: !last });
    const lines = rest.split(/\r\n|\n|\r/);
    rest = last ? "" : lines.pop()!;
    if (rest.length > OBJ_LIMITS.line) throw new MeshError("This is not a readable .obj file.");
    let carried = "";
    for (const line of lines) {
      if (line.endsWith("\\")) {
        carried += `${line.slice(0, -1)} `;
        if (carried.length > OBJ_LIMITS.line)
          throw new MeshError("This is not a readable .obj file.");
        continue;
      }
      read(carried + line);
      carried = "";
    }
    // A line that goes on in the next piece is read again from its start.
    if (carried && !last) rest = `${carried}${rest}`;
    if (last) break;
  }
  if (!faces.length) throw new MeshError("The file has no faces.");
  if (textured && textured < faces.length) {
    missed.add("Some faces have no place on the texture.");
  }
  const { mesh } = buildMesh(places, agree(faces));
  if (!mesh.faceCount) throw new MeshError("The file has no faces.");
  return { mesh, materials: names.size ? [...names.keys()] : ["Material"], warnings: [...missed] };
}
