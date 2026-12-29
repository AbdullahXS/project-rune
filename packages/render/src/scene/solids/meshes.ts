/** Edited meshes, and shapes after their modifiers, as triangles for the graphics chip. */
import type { RuneDocument, Scene } from "@rune/document";
import {
  drawable,
  fromTriangles,
  gather,
  type Mesh,
  type Modifier,
  modify,
  readMesh,
  touching,
} from "@rune/mesh";
import { type FrameModifier, type FrameShape3D, placeMatrix } from "@rune/motion";
import { BufferAttribute, BufferGeometry } from "three";
import type { PieceSurface, SolidPiece } from "../solids.ts";

/** A shape as a mesh to work on. Each face names one of the surfaces. */
export interface Body {
  mesh: Mesh;
  surfaces: PieceSurface[];
  opacity: number;
  edgeAngle: number;
}

const sameSurface = (a: PieceSurface, b: PieceSurface) =>
  a.type === "scene" && b.type === "scene"
    ? a.material === b.material && String(a.color) === String(b.color) && a.wash === b.wash
    : a.type === "own" && b.type === "own" && a.material === b.material;

/** The number of a surface in the list, added when it is new. */
function slot(list: PieceSurface[], surface: PieceSurface): number {
  const at = list.findIndex((s) => sameSurface(s, surface));
  return at >= 0 ? at : list.push(surface) - 1;
}

/** Drawn pieces back to one mesh: letters, logos, basic shapes and models alike. */
export function bodyOf(pieces: readonly SolidPiece[], edgeAngle = 40): Body | null {
  const surfaces: PieceSurface[] = [];
  let opacity = 0;
  const parts = pieces.flatMap((piece) => {
    if (piece.opacity <= 0) return [];
    opacity = Math.max(opacity, piece.opacity);
    const { geometry } = piece;
    const own = piece.surfaces.map((s) => slot(surfaces, s));
    const material = new Uint16Array(
      Math.floor((geometry.getIndex()?.count ?? geometry.getAttribute("position").count) / 3),
    ).fill(own[0] ?? 0);
    if (own.length > 1) {
      for (const g of geometry.groups) {
        const to = own[g.materialIndex ?? 0] ?? own[0] ?? 0;
        material.fill(to, g.start / 3, (g.start + g.count) / 3);
      }
    }
    // Files count texture places from above.
    const down = piece.surfaces.some((s) => s.type === "own");
    const uv = plain(geometry, "uv", 2);
    if (uv && down) for (let i = 1; i < uv.length; i += 2) uv[i] = 1 - uv[i]!;
    const mesh = fromTriangles({
      positions: plain(geometry, "position", 3)!,
      normals: plain(geometry, "normal", 3),
      uvs: uv,
      index: geometry.getIndex()?.array ?? null,
      material: (t) => material[t]!,
    });
    return mesh.faceCount ? [{ mesh, matrix: piece.matrix }] : [];
  });
  if (!parts.length) return null;
  return { mesh: gather(parts), surfaces, opacity, edgeAngle };
}

/** An attribute as plain numbers: files may pack and interleave them. */
function plain(geometry: BufferGeometry, name: string, size: number): Float32Array | null {
  const attribute = geometry.getAttribute(name);
  if (!attribute) return null;
  const out = new Float32Array(attribute.count * size);
  for (let i = 0; i < attribute.count; i++) {
    for (let k = 0; k < size; k++) out[i * size + k] = attribute.getComponent(i, k);
  }
  return out;
}

export interface Shown {
  geometry: BufferGeometry;
  surfaces: PieceSurface[];
  opacity: number;
  /** Open surfaces are seen from behind too. */
  bothSides: boolean;
  /** Why a modifier did nothing or less, by its place among those that are on. */
  problems: ReadonlyMap<number, string>;
  mesh: Mesh;
}

export function show(body: Body, problems: ReadonlyMap<number, string> = new Map()): Shown {
  const { positions, normals, uvs, index, groups } = drawable(body.mesh, body.edgeAngle);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setIndex(new BufferAttribute(index, 1));
  const last = body.surfaces.length - 1;
  if (last > 0) {
    for (const g of groups) geometry.addGroup(g.start, g.count, Math.min(g.material, last));
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const { mesh, surfaces, opacity } = body;
  return { geometry, surfaces, opacity, bothSides: !mesh.closed, problems, mesh };
}

/** `other` gives the body a boolean needs. */
export function modified(
  base: Body,
  steps: readonly FrameModifier[],
  other: (shape: FrameShape3D) => Body | null,
): { body: Body; problems: Map<number, string> } {
  const surfaces = [...base.surfaces];
  const list = steps.map((step): Modifier => {
    switch (step.kind) {
      case "mirror":
        return { ...step, weld: touching(base.mesh) };
      case "array":
        return {
          kind: step.kind,
          count: step.count,
          step: placeMatrix(step.offset, step.turn, [1, 1, 1]),
          weld: step.join ? touching(base.mesh) : 0,
        };
      case "boolean": {
        const body = step.other && other(step.other.shape);
        if (!body || !step.other) return { kind: step.kind, how: step.how, with: null };
        const materials = body.surfaces.map((s) => slot(surfaces, s));
        const mesh = gather([{ mesh: body.mesh, matrix: step.other.matrix, materials }]);
        return { kind: step.kind, how: step.how, with: mesh };
      }
      case "smooth":
        return { ...step, keepSize: true };
      case "bend":
      case "twist": {
        const { from, to, ...rest } = step;
        return { ...rest, range: [from, to] } as Modifier;
      }
      default:
        return step;
    }
  });
  const { mesh, problems } = modify(base.mesh, list);
  return { body: { ...base, mesh, surfaces }, problems };
}

/** Meshes from stored files by their hash, and those of a gesture that is not stored yet. */
export class MeshFiles {
  private readonly files = new Map<string, Mesh>();
  private live: ((sha256: string) => Mesh | undefined) | undefined;

  get(sha256: string): Mesh | undefined {
    return this.live?.(sha256) ?? this.files.get(sha256);
  }

  async prepare(
    doc: RuneDocument,
    scenes: readonly Scene[],
    assets: {
      file?(id: string): Promise<Blob | null>;
      mesh?(sha256: string): Mesh | undefined;
    },
  ): Promise<string[]> {
    this.live = assets.mesh?.bind(assets);
    const missing: string[] = [];
    const wanted = new Set(
      scenes.flatMap((s) =>
        Object.values(s.objects).flatMap((o) => (o.type === "mesh" ? [o.assetId] : [])),
      ),
    );
    const kept = new Set(
      Object.values(doc.assets).flatMap((a) => (a.kind === "mesh" ? [a.storage.sha256] : [])),
    );
    for (const hash of this.files.keys()) if (!kept.has(hash)) this.files.delete(hash);
    await Promise.all(
      [...wanted].map(async (id) => {
        const asset = doc.assets[id];
        if (asset?.kind !== "mesh") {
          missing.push(id);
          return;
        }
        const { sha256 } = asset.storage;
        if (this.get(sha256)) return;
        try {
          const blob = await assets.file?.(id);
          if (!blob) throw new Error("not on this device");
          this.files.set(sha256, readMesh(new Uint8Array(await blob.arrayBuffer())));
        } catch {
          missing.push(asset.name);
        }
      }),
    );
    return missing;
  }

  clear() {
    this.files.clear();
  }
}
