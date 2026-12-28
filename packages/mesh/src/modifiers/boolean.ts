import type { ManifoldToplevel, Manifold as Solid } from "manifold-3d";
import { buildMesh, type FaceDraft, type Mesh } from "../mesh.ts";
import { dissolveEdges, fillAll } from "../ops/join.ts";
import { trianglesOf } from "../surface.ts";

/**
 * Joins, cuts and overlaps of bodies, worked out by Manifold (Apache-2.0). It is the one free
 * library whose result is guaranteed to be closed, also where faces touch or lie on one another:
 * such ties are decided the same way everywhere by a symbolic shift, never by rounding. It is
 * WebAssembly, so it has to be loaded before the first use.
 */
let kernel: ManifoldToplevel | null = null;
let loading: Promise<void> | null = null;

/** `file` is the address of `manifold.wasm` where the library cannot find it by itself. */
export function loadSolids(file?: string): Promise<void> {
  loading ??= (async () => {
    const { default: open } = await import("manifold-3d");
    const made = await open(file ? ({ locateFile: () => file } as never) : undefined);
    made.setup();
    kernel = made;
  })().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}
export const solidsReady = () => kernel !== null;

export type BooleanKind = "union" | "subtract" | "intersect";
export type BooleanResult = { mesh: Mesh; problem?: undefined } | { mesh: null; problem: string };

export function combine(a: Mesh, b: Mesh, kind: BooleanKind): BooleanResult {
  if (!kernel) return { mesh: null, problem: "Cutting and joining bodies is not available here." };
  const made: { delete(): void }[] = [];
  const keep = <T extends { delete(): void }>(value: T): T => {
    made.push(value);
    return value;
  };
  try {
    const parts = [fillAll(a), fillAll(b)];
    const first = kernel.Manifold.reserveIDs(2);
    const [one, two] = parts.map((mesh, i) => keep(solidOf(kernel!, mesh, first + i))) as [
      Solid,
      Solid,
    ];
    if (one.isEmpty() || two.isEmpty()) return { mesh: null, problem: "The body has no inside." };
    const how = { union: "add", subtract: "subtract", intersect: "intersect" } as const;
    const result = keep(one[how[kind]](two));
    if (result.isEmpty()) return { mesh: null, problem: "Nothing is left of the body." };
    return {
      mesh: meshOf(
        result,
        new Map([
          [first, parts[0]!],
          [first + 1, parts[1]!],
        ]),
      ),
    };
  } catch {
    return { mesh: null, problem: "The body is not closed, or passes through itself." };
  } finally {
    for (const value of made) value.delete();
  }
}

function solidOf(library: ManifoldToplevel, mesh: Mesh, id: number): Solid {
  const { corners, face } = trianglesOf(mesh);
  // A vertex per point and texture place; those of one point are named as one.
  const textured = mesh.uv !== null;
  const numProp = textured ? 5 : 3;
  const ids = new Map<string, number>();
  const list: number[] = [];
  const firstOf = new Int32Array(mesh.pointCount).fill(-1);
  const [from, to]: [number[], number[]] = [[], []];
  const triVerts = new Uint32Array(corners.length);
  corners.forEach((h, i) => {
    const p = mesh.from(h);
    const [u, v] = textured ? [mesh.uv![h * 2]!, mesh.uv![h * 2 + 1]!] : [0, 0];
    const key = textured ? `${p},${u},${v}` : `${p}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = list.length / numProp;
      ids.set(key, id);
      list.push(...mesh.point(p));
      if (textured) list.push(u, v);
      if (firstOf[p]! < 0) firstOf[p] = id;
      else {
        from.push(id);
        to.push(firstOf[p]!);
      }
    }
    triVerts[i] = id;
  });
  const input = new library.Mesh64({
    numProp,
    vertProperties: Float64Array.from(list),
    triVerts,
    mergeFromVert: Uint32Array.from(from),
    mergeToVert: Uint32Array.from(to),
    faceID: face,
    // A number of its own, by which the result tells where each face came from.
    runIndex: Uint32Array.from([0, triVerts.length]),
    runOriginalID: Uint32Array.from([id]),
  });
  return new library.Manifold(input);
}

/** Triangles back to faces: what came from one flat face is one face again. */
function meshOf(solid: Solid, sources: ReadonlyMap<number, Mesh>): Mesh {
  const out = solid.getMesh64();
  const { numProp, vertProperties, triVerts, runIndex, runOriginalID, faceID } = out;
  const n = vertProperties.length / numProp;
  const same = Int32Array.from({ length: n }, (_, i) => i);
  out.mergeFromVert?.forEach((v, i) => {
    same[v] = out.mergeToVert[i]!;
  });
  const points = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) points[i * 3 + k] = vertProperties[i * numProp + k]!;
  }
  const textured = [...sources.values()].some((m) => m.uv);
  const faces: FaceDraft[] = [];
  const origin: number[] = [];
  let run = 0;
  const shift = [...sources.values()][0]!.faceCount;
  const firstSource = [...sources.keys()][0]!;
  for (let t = 0; t < triVerts.length / 3; t++) {
    while (run + 1 < runIndex.length - 1 && t * 3 >= runIndex[run + 1]!) run++;
    const id = runOriginalID[run]!;
    const source = sources.get(id)!;
    const f = faceID[t]!;
    const vs = [0, 1, 2].map((k) => triVerts[t * 3 + k]!);
    faces.push({
      points: vs.map((v) => same[v]!),
      uv: textured
        ? vs.flatMap((v) =>
            source.uv
              ? [vertProperties[v * numProp + 3]!, vertProperties[v * numProp + 4]!]
              : [0, 0],
          )
        : undefined,
      material: source.material[f]!,
      smooth: source.smooth[f] === 1,
    });
    origin.push(f + (id === firstSource ? 0 : shift));
  }
  const built = buildMesh(points, faces);
  const inner = new Set<number>();
  const face = new Int32Array(built.mesh.faceCount).fill(-1);
  built.face.forEach((g, t) => {
    if (g >= 0) face[g] = origin[t]!;
  });
  for (const h of built.mesh.edges()) {
    const t = built.mesh.twin[h]!;
    if (t >= 0 && face[built.mesh.faceOf[h]!] === face[built.mesh.faceOf[t]!]) inner.add(h);
  }
  return dissolveEdges(built.mesh, inner).mesh;
}
