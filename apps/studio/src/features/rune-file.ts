import { type LoadResult, parseDocumentJson, type RuneDocument } from "@rune/document";
import { strFromU8, strToU8, unzipSync, type Zippable, zipSync } from "fflate";
import { sha256Hex } from "../platform/web-blobs.ts";

export const RUNE_FORMAT_VERSION = 1;
export const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const MAX_ASSET_BYTES = 50 * 1024 * 1024;
export const MAX_TOTAL_ASSET_BYTES = 180 * 1024 * 1024;
export const MAX_ENTRIES = 2000;

const ASSET_PATH = /^assets\/([0-9a-f]{64})$/;

export type PackageFailureReason =
  | "too-large"
  | "not-a-package"
  | "bad-manifest"
  | "too-new"
  | "too-many-entries"
  | "document-too-large"
  | "asset-too-large"
  | "bad-asset"
  | "missing-document";

type Failure = { ok: false; reason: PackageFailureReason; message: string };

export type UnpackResult =
  | (Extract<LoadResult, { ok: true }> & { blobs: Map<string, Uint8Array> })
  | Extract<LoadResult, { ok: false }>
  | Failure;

const fail = (reason: PackageFailureReason, message: string): Failure => ({
  ok: false,
  reason,
  message,
});

/** Every stored file the document refers to, with its declared type. */
export function documentBlobs(doc: RuneDocument): Map<string, string> {
  const out = new Map<string, string>();
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind !== "vector") out.set(asset.storage.sha256, asset.storage.mime);
  }
  return out;
}

export function packRune(
  doc: RuneDocument,
  blobs: ReadonlyMap<string, Uint8Array> = new Map(),
): Uint8Array {
  const files: Zippable = {
    "manifest.json": strToU8(
      JSON.stringify({ format: "rune-package", version: RUNE_FORMAT_VERSION }),
    ),
    "document.json": strToU8(JSON.stringify(doc)),
  };
  let total = 0;
  for (const sha of documentBlobs(doc).keys()) {
    const data = blobs.get(sha);
    if (!data) continue;
    total += data.byteLength;
    if (data.byteLength > MAX_ASSET_BYTES || total > MAX_TOTAL_ASSET_BYTES) {
      throw new Error("The project's images and fonts are too large to export");
    }
    // Images and fonts are already compressed.
    files[`assets/${sha}`] = [data, { level: 0 }];
  }
  return zipSync(files);
}

/**
 * Never throws. Declared sizes are checked (in the unzip filter) before anything is inflated.
 * Asset hashes are not verified here: use `readRunePackage`.
 */
export function unpackRune(bytes: Uint8Array): UnpackResult {
  if (bytes.byteLength > MAX_PACKAGE_BYTES) {
    return fail("too-large", "This file is too large to be a Rune project");
  }
  let entries = 0;
  let oversized = false;
  let assetOversized = false;
  let assetTotal = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter(file) {
        entries++;
        if (entries > MAX_ENTRIES) return false;
        if (file.name === "manifest.json") {
          if (file.originalSize > 64 * 1024) oversized = true;
          return file.originalSize <= 64 * 1024;
        }
        if (file.name === "document.json") {
          if (file.originalSize > MAX_DOCUMENT_BYTES) oversized = true;
          return file.originalSize <= MAX_DOCUMENT_BYTES;
        }
        if (ASSET_PATH.test(file.name)) {
          assetTotal += file.originalSize;
          if (file.originalSize > MAX_ASSET_BYTES || assetTotal > MAX_TOTAL_ASSET_BYTES) {
            assetOversized = true;
            return false;
          }
          return true;
        }
        return false;
      },
    });
  } catch {
    return fail("not-a-package", "This is not a Rune project file");
  }
  if (entries > MAX_ENTRIES) return fail("too-many-entries", "This file has too many entries");
  if (oversized) return fail("document-too-large", "The project file is too large");
  if (assetOversized)
    return fail("asset-too-large", "The images or fonts in this file are too large");

  const manifestBytes = files["manifest.json"];
  if (!manifestBytes) return fail("bad-manifest", "This is not a Rune project file");
  let manifest: unknown;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes));
  } catch {
    return fail("bad-manifest", "This is not a Rune project file");
  }
  const m = manifest as { format?: unknown; version?: unknown } | null;
  if (!m || typeof m !== "object" || m.format !== "rune-package" || typeof m.version !== "number") {
    return fail("bad-manifest", "This is not a Rune project file");
  }
  if (m.version > RUNE_FORMAT_VERSION) {
    return fail("too-new", "Made with a newer version of Rune. Update Rune to open it.");
  }
  const docBytes = files["document.json"];
  if (!docBytes) return fail("missing-document", "The project file has no document");
  if (docBytes.byteLength > MAX_DOCUMENT_BYTES) {
    return fail("document-too-large", "The project file is too large");
  }
  const loaded = parseDocumentJson(strFromU8(docBytes), MAX_DOCUMENT_BYTES);
  if (!loaded.ok) return loaded;

  const blobs = new Map<string, Uint8Array>();
  for (const [name, data] of Object.entries(files)) {
    const sha = ASSET_PATH.exec(name)?.[1];
    if (sha) blobs.set(sha, data);
  }
  return { ...loaded, blobs };
}

/**
 * Unpacks and checks every asset against the hash in its name. Only files the document refers
 * to are returned. A missing asset is allowed (older packages have none).
 */
export async function readRunePackage(bytes: Uint8Array): Promise<UnpackResult> {
  const result = unpackRune(bytes);
  if (!result.ok) return result;
  const wanted = documentBlobs(result.doc);
  const blobs = new Map<string, Uint8Array>();
  for (const [sha, data] of result.blobs) {
    if ((await sha256Hex(data)) !== sha) {
      return fail("bad-asset", "An image or font in this file is damaged");
    }
    if (wanted.has(sha)) blobs.set(sha, data);
  }
  return { ...result, blobs };
}

export const runeFileName = (name: string) =>
  `${
    name
      .replace(/[^\w\- ]+/g, "")
      .trim()
      .replace(/\s+/g, "-") || "project"
  }.rune`;
