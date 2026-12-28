/**
 * "Used before": the pictures of the other projects on this device, hashed here (ADR-0033). Only
 * project names the person's own list holds are ever said; no client is looked up.
 */
import { getPlatform } from "../../platform/index.ts";
import { samePicture } from "../fit/phash.ts";
import { read } from "../fit/read.ts";

export interface Earlier {
  hash: string;
  ratio: number;
  project: string;
}

/** Hashes by file, so that each stored picture is decoded once. An empty hash: it has none. */
const KEY = "rune.phash.v1";
type Cache = Record<string, [hash: string, ratio: number]>;

function stored(): Cache {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return typeof value === "object" && value !== null ? (value as Cache) : {};
  } catch {
    return {};
  }
}

/** The pictures of a stored project, read without trusting its shape. */
function picturesOf(doc: unknown): string[] {
  const assets = (doc as { assets?: unknown } | null | undefined)?.assets;
  if (typeof assets !== "object" || assets === null) return [];
  return Object.values(assets).flatMap((a) => {
    const asset = a as { kind?: unknown; storage?: { sha256?: unknown } } | null;
    const sha = asset?.storage?.sha256;
    return asset?.kind === "image" && typeof sha === "string" && /^[0-9a-f]{64}$/.test(sha)
      ? [sha]
      : [];
  });
}

export async function earlierWork(current: string, signal: AbortSignal): Promise<Earlier[]> {
  const { projects, blobs } = getPlatform();
  const cache = stored();
  const out: Earlier[] = [];
  // Newest first, so that the latest use is the one named.
  const list = (await projects.list()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  let added = false;
  for (const summary of list) {
    if (summary.id === current) continue;
    for (const sha of picturesOf(await projects.get(summary.id))) {
      signal.throwIfAborted();
      let known = cache[sha];
      if (!known) {
        const file = await blobs.get(sha);
        if (!file) continue;
        const got = await read(
          new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.mime }),
        );
        known = got?.hash ? [got.hash, got.width / got.height] : ["", 1];
        cache[sha] = known;
        added = true;
      }
      if (known[0]) out.push({ hash: known[0], ratio: known[1], project: summary.name });
    }
  }
  if (added) {
    try {
      localStorage.setItem(KEY, JSON.stringify(cache));
    } catch {
      // Full or refused storage: the hashes are worked out again next time.
    }
  }
  return out;
}

export const usedIn = (earlier: readonly Earlier[], picture: { hash: string; ratio: number }) =>
  earlier.find((e) => samePicture(e, picture))?.project;
