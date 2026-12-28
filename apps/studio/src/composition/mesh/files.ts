import { type Asset, createId, MESH_MIME, type MeshAsset } from "@rune/document";
import { type Mesh, readMesh, writeMesh } from "@rune/mesh";
import { getPlatform } from "../../platform/index.ts";
import { Sha256 } from "../../platform/sha256.ts";
import { forget, keep, liveMesh, waiting } from "./live.ts";

/** Stored meshes and those of gestures: from the editor to the device and back. */

type Storage = Pick<MeshAsset, "storage" | "stats">;
const stats = (mesh: Mesh) => ({ points: mesh.pointCount, faces: mesh.faceCount });

let held: { sha256: string; timer: ReturnType<typeof setTimeout>; put(): Promise<unknown> } | null =
  null;

let drafts = 0;
let lastDraft = "";
/** For a picture of the gesture only. */
export function draftStorage(mesh: Mesh): Storage {
  forget(lastDraft);
  lastDraft = `d0${(++drafts).toString(16).padStart(62, "0")}`;
  keep(lastDraft, mesh);
  return {
    storage: { key: `local/${lastDraft}`, sha256: lastDraft, bytes: 1, mime: MESH_MIME },
    stats: stats(mesh),
  };
}

/**
 * The real thing. The name is known at once, so that the edit can be one step; the file follows
 * within milliseconds, and until it is there the mesh stays in memory.
 */
export function meshStorage(
  mesh: Mesh,
  onFail: (error: unknown) => void,
  /** Holds the file back for a moment: the next value of a field being dragged replaces it. */
  passing = false,
): Storage {
  const bytes = writeMesh(mesh);
  const hash = new Sha256();
  hash.update(bytes);
  const sha256 = hash.hex();
  waiting.add(sha256);
  keep(sha256, mesh);
  const put = () =>
    getPlatform()
      .blobs.put(bytes, MESH_MIME)
      .then(() => waiting.delete(sha256), onFail);
  if (held) {
    clearTimeout(held.timer);
    if (passing) waiting.delete(held.sha256);
    else void held.put();
    held = null;
  }
  if (passing) {
    const timer = setTimeout(() => {
      held = null;
      void put();
    }, 300);
    held = { sha256, timer, put };
  } else void put();
  return {
    storage: { key: `local/${sha256}`, sha256, bytes: bytes.length, mime: MESH_MIME },
    stats: stats(mesh),
  };
}

export const meshAsset = (
  name: string,
  mesh: Mesh,
  origin: MeshAsset["origin"],
  onFail: (error: unknown) => void,
): MeshAsset => ({
  id: createId("a"),
  kind: "mesh",
  name: name.slice(0, 120) || "Mesh",
  origin,
  ...meshStorage(mesh, onFail),
});

/** From memory or from this device. Null when it is on neither. */
export async function loadMesh(asset: Asset | undefined): Promise<Mesh | null> {
  if (asset?.kind !== "mesh") return null;
  const { sha256 } = asset.storage;
  const known = liveMesh(sha256);
  if (known) return known;
  const file = await getPlatform().blobs.getFile(sha256);
  if (!file) return null;
  const mesh = readMesh(new Uint8Array(await file.arrayBuffer()));
  keep(sha256, mesh);
  return mesh;
}
