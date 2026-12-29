import type { RuneDocument } from "./schema/document.ts";
import { type CameraPath, OldStabiliseSchema, packCameraPath } from "./schema/stabilise.ts";

/** Camera paths belong to the footage they were measured on; clips name the one they go by. */

type Paths = Record<string, CameraPath>;

/** The same path always gets the same name, so it is kept once, whoever measured or copied it. */
export function cameraPathId(path: CameraPath): string {
  const { from, step, x, y, angle, scale } = path;
  const text = [from, step, x, y, angle, scale].join(" ");
  let [a, b] = [0x811c9dc5, 0x9e3779b9];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
  }
  return `f_${[a, b].map((v) => (v >>> 0).toString(16).padStart(8, "0")).join("")}`;
}

/**
 * What a change leaves of the camera paths: each stays exactly as long as a clip goes by it. That
 * also holds when the file's entry was written anew without it, but not when the file is another.
 * Gives the assets whose paths have to differ from what `after` holds.
 */
export function cameraPathsToKeep(
  before: RuneDocument,
  after: RuneDocument,
): [assetId: string, paths: Paths | undefined][] {
  if (before.assets === after.assets && before.compositions === after.compositions) return [];
  const files = Object.values(after.assets).flatMap((asset) => {
    if (asset.kind !== "video") return [];
    const old = before.assets[asset.id];
    const known = (old?.kind === "video" && old.cameraPaths) || {};
    const own = asset.cameraPaths ?? {};
    if (old?.kind === "video" && old.storage.sha256 !== asset.storage.sha256) {
      // Measured on the old file.
      const fresh = Object.entries(own).filter(([id]) => !Object.hasOwn(known, id));
      return [{ id: asset.id, own, all: Object.fromEntries(fresh) }];
    }
    return [{ id: asset.id, own, all: { ...known, ...own } }];
  });
  if (files.every((f) => !Object.keys(f.own).length && !Object.keys(f.all).length)) return [];
  const used = new Set<string>();
  for (const comp of Object.values(after.compositions ?? {})) {
    for (const { type, props } of Object.values(comp.layers)) {
      if (type === "video" && props.stabilise) used.add(`${props.assetId} ${props.stabilise.path}`);
    }
  }
  return files.flatMap(({ id, own, all }): [string, Paths | undefined][] => {
    const kept = Object.entries(all).filter(([path]) => used.has(`${id} ${path}`));
    const same =
      kept.length === Object.keys(own).length && kept.every(([path]) => Object.hasOwn(own, path));
    return same ? [] : [[id, kept.length ? Object.fromEntries(kept) : undefined]];
  });
}

type Entries = Record<string, unknown>;
const entriesOf = (value: unknown): Entries =>
  typeof value === "object" && value !== null ? (value as Entries) : {};

/**
 * Release candidates of 0.4.0 kept the whole path in every clip. Moves it to the footage. Changes
 * `doc`, which nothing has checked yet; what is not such a path is left for the check to find.
 */
export function liftCameraPaths(doc: Entries): void {
  const assets = entriesOf(doc.assets);
  for (const comp of Object.values(entriesOf(doc.compositions))) {
    for (const layer of Object.values(entriesOf(entriesOf(comp).layers))) {
      const { type, props } = entriesOf(layer);
      const { assetId, stabilise } = entriesOf(props);
      if (type !== "video" || typeof assetId !== "string" || !entriesOf(stabilise).x) continue;
      const asset = Object.hasOwn(assets, assetId) ? entriesOf(assets[assetId]) : {};
      const old = OldStabiliseSchema.safeParse(stabilise);
      if (asset.kind !== "video" || !old.success) continue;
      const { strength, smoothness, zoom, ...movement } = old.data;
      const path = packCameraPath(movement);
      const id = cameraPathId(path);
      asset.cameraPaths = { ...entriesOf(asset.cameraPaths), [id]: path };
      entriesOf(props).stabilise = { strength, smoothness, zoom, path: id };
    }
  }
}
