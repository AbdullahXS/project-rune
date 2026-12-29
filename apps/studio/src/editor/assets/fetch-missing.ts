/** Ways to get a missing file of a project back. */
import { type Asset, assetFiles } from "@rune/document";
import { thumbFromFile } from "../../assets/thumbs.ts";
import { sha256File, sha256Hex } from "../../platform/hash.ts";
import { getPlatform } from "../../platform/index.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { run } from "../commands.ts";
import { ACCEPT, readFile } from "./asset-commands.ts";

/**
 * Files are read when the list of assets is a new one. A file that came back changes nothing in the
 * design, so the same list is handed out anew: no step of undo, and the page shows the picture.
 */
export const showAgain = (store: EditorStore) =>
  store.setState(({ doc }) => ({ doc: { ...doc, assets: { ...doc.assets } } }));

/** The copy on the server, for a project that has one. Returns how many came. */
export async function fromServer(
  projectId: string,
  assets: readonly Asset[],
  missing: ReadonlySet<string>,
): Promise<{ got: number; message: string | null }> {
  const { api } = await import("../../api/client.ts");
  const { blobs, projects } = getPlatform();
  const cloud = (await projects.getSummary(projectId))?.cloud;
  if (!cloud) return { got: 0, message: "This project has no copy on a server." };
  if (!api.isSignedIn()) return { got: 0, message: "Sign in to get the files from the server." };
  let got = 0;
  let lost = 0;
  for (const file of assets.flatMap(assetFiles)) {
    if (!missing.has(file.sha256) || (await blobs.has(file.sha256))) continue;
    const answer = await api.projects.getAsset(cloud.remoteId, file.sha256);
    if (!answer.ok && answer.error.kind !== "not_found") {
      return { got, message: "The server cannot be reached now." };
    }
    if (!answer.ok) {
      lost++;
      continue;
    }
    const bytes = new Uint8Array(answer.data);
    // Never another file under this name.
    if ((await sha256Hex(bytes)) !== file.sha256) {
      lost++;
      continue;
    }
    if (file.large) {
      await blobs.putFile(new Blob([bytes]), file.mime, { sha256: file.sha256 });
    } else await blobs.put(bytes, file.mime);
    got++;
  }
  const message =
    lost === 0
      ? null
      : `The server does not have ${lost === 1 ? "one of them" : `${lost} of them`}.`;
  return { got, message };
}

/**
 * A file chosen for a missing one. The very same file is only put back; another one takes its place
 * wherever it is used, which is one step of undo.
 */
export async function chooseFor(
  store: EditorStore,
  asset: Asset,
): Promise<{ done: boolean; message: string | null }> {
  const file = await getPlatform().files.open(ACCEPT[asset.kind]);
  if (!file) return { done: false, message: null };
  const sha = await sha256File(file);
  const same = assetFiles(asset).find((f) => f.sha256 === sha);
  if (same) {
    await getPlatform().blobs.putFile(file, same.mime, { sha256: sha });
    showAgain(store);
    return { done: true, message: null };
  }
  const result = await readFile(file);
  if (!result.ok) return { done: false, message: result.message };
  if (result.asset.kind !== asset.kind) {
    return { done: false, message: `${file.name} is another kind of file.` };
  }
  thumbFromFile(result.asset, file);
  // Its name, tags and licence are about what it shows, which is meant to be the same.
  const { name, tags, credit, addedAt } = asset;
  const next = {
    ...result.asset,
    id: asset.id,
    name,
    ...(tags && { tags }),
    ...(credit && { credit }),
    ...(addedAt && { addedAt }),
  };
  const done = run(store, [{ type: "asset.replace", params: { asset: next } }], "Replace asset");
  return { done, message: done ? null : "It could not be replaced." };
}
