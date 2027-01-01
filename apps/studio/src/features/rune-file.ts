/**
 * The `.rune` package: a zip with the document and the files it refers to. Pictures and fonts are
 * handled in memory up to a limit; the rest of them, footage and sound are only ever streamed.
 */
import { assetFiles, type LoadResult, parseDocumentJson, type RuneDocument } from "@rune/document";
import { strFromU8, strToU8 } from "fflate";
import { sha256File, sha256Hex } from "../platform/hash.ts";
import {
  openZip,
  writeZip,
  type ZipEntry,
  ZipError,
  type ZipInput,
  type ZipReader,
} from "./zip.ts";

export const RUNE_FORMAT_VERSION = 1;
export const MAX_PACKAGE_BYTES = 200 * 1024 * 1024;
/** The most the apps store of one design, see MAX_RECORD_BYTES in store.rs. */
export const MAX_DOCUMENT_BYTES = 64 * 1024 * 1024;
export const MAX_ASSET_BYTES = 50 * 1024 * 1024;
/** Pictures and fonts held in memory at once when a file is opened. */
export const MAX_HELD_BYTES = 180 * 1024 * 1024;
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
  | (Extract<LoadResult, { ok: true }> & {
      /** Pictures and fonts, as many as may be held in memory. */
      blobs: Map<string, Uint8Array>;
      /** All other files, as parts of the package file: read on demand. */
      media: Map<string, Blob>;
    })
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
  for (const file of Object.values(doc.assets).flatMap(assetFiles)) {
    out.set(file.sha256, file.mime);
  }
  return out;
}

/** Files used only as footage, sound, picture layers or a camera's RAW, with the size the document declares. */
export function documentMedia(doc: RuneDocument): Map<string, number> {
  const out = new Map<string, number>();
  const other = new Set<string>();
  for (const file of Object.values(doc.assets).flatMap(assetFiles)) {
    if (file.large) out.set(file.sha256, file.bytes);
    else other.add(file.sha256);
  }
  for (const sha of other) out.delete(sha);
  return out;
}

const sizeOf = (data: Uint8Array | Blob) => (data instanceof Blob ? data.size : data.byteLength);

/** The result is assembled from the files themselves, so large media is not copied into memory. */
export async function packRune(
  doc: RuneDocument,
  files: ReadonlyMap<string, Uint8Array | Blob> = new Map(),
): Promise<Blob> {
  const document = strToU8(JSON.stringify(doc));
  // A file that could not be opened again would pass for a copy of the work.
  if (document.byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error("The project is too large to save as a file");
  }
  const inputs: ZipInput[] = [
    {
      name: "manifest.json",
      data: strToU8(JSON.stringify({ format: "rune-package", version: RUNE_FORMAT_VERSION })),
      compress: true,
    },
    { name: "document.json", data: document, compress: true },
  ];
  const media = documentMedia(doc);
  for (const sha of documentBlobs(doc).keys()) {
    const data = files.get(sha);
    if (!data) continue;
    if (!media.has(sha) && sizeOf(data) > MAX_ASSET_BYTES) {
      throw new Error("An image or font of the project is too large to export");
    }
    // Images, fonts and media are already compressed.
    inputs.push({ name: `assets/${sha}`, data });
  }
  if (inputs.length > MAX_ENTRIES) throw new Error("The project has too many files to export");
  return writeZip(inputs);
}

const NOT_A_PACKAGE = "This is not a Rune project file";
const DAMAGED = "An image, font or media file in this file is damaged";

async function read(zip: ZipReader, fileSize: number): Promise<UnpackResult> {
  const named = new Map(zip.entries.map((entry) => [entry.name, entry]));
  const manifestEntry = named.get("manifest.json");
  if (!manifestEntry) return fail("bad-manifest", NOT_A_PACKAGE);
  const documentEntry = named.get("document.json");
  if (
    manifestEntry.size > 64 * 1024 ||
    (documentEntry && documentEntry.size > MAX_DOCUMENT_BYTES)
  ) {
    return fail("document-too-large", "The project file is too large");
  }
  let manifest: unknown;
  try {
    manifest = JSON.parse(strFromU8(await zip.bytes(manifestEntry)));
  } catch {
    return fail("bad-manifest", NOT_A_PACKAGE);
  }
  const m = manifest as { format?: unknown; version?: unknown } | null;
  if (!m || typeof m !== "object" || m.format !== "rune-package" || typeof m.version !== "number") {
    return fail("bad-manifest", NOT_A_PACKAGE);
  }
  if (m.version > RUNE_FORMAT_VERSION) {
    return fail("too-new", "Made with a newer version of Rune. Update Rune to open it.");
  }
  if (!documentEntry) return fail("missing-document", "The project file has no document");
  const loaded = parseDocumentJson(strFromU8(await zip.bytes(documentEntry)), MAX_DOCUMENT_BYTES);
  if (!loaded.ok) return loaded;

  // Sizes first, all of them, before any asset is read.
  const declared = documentMedia(loaded.doc);
  const assets: [string, ZipEntry][] = [];
  const streamed = new Set<string>();
  let held = 0;
  let streamedBytes = 0;
  for (const entry of zip.entries) {
    const sha = ASSET_PATH.exec(entry.name)?.[1];
    if (!sha) continue;
    const limit = declared.get(sha);
    if (limit === undefined) {
      const fits = held + entry.size <= MAX_HELD_BYTES;
      // What was compressed has to be unpacked in memory; the rest can be read where it lies.
      if (entry.size > MAX_ASSET_BYTES || (!fits && !entry.stored)) {
        return fail("asset-too-large", "The images or fonts in this file are too large");
      }
      if (fits) held += entry.size;
      else streamed.add(sha);
    } else {
      // Media is streamed out of the package as it is, so it cannot have been compressed.
      if (entry.size > limit || !entry.stored) return fail("bad-asset", DAMAGED);
      streamed.add(sha);
    }
    if (streamed.has(sha)) streamedBytes += entry.size;
    assets.push([sha, entry]);
  }
  if (fileSize - streamedBytes > MAX_PACKAGE_BYTES) {
    return fail("too-large", "This file is too large to be a Rune project");
  }

  const wanted = documentBlobs(loaded.doc);
  const blobs = new Map<string, Uint8Array>();
  const media = new Map<string, Blob>();
  for (const [sha, entry] of assets) {
    if (streamed.has(sha)) {
      const file = await zip.raw(entry);
      if ((await sha256File(file)) !== sha) return fail("bad-asset", DAMAGED);
      if (wanted.has(sha)) media.set(sha, file);
    } else {
      const data = await zip.bytes(entry);
      if ((await sha256Hex(data)) !== sha) return fail("bad-asset", DAMAGED);
      if (wanted.has(sha)) blobs.set(sha, data);
    }
  }
  return { ...loaded, blobs, media };
}

/**
 * Never throws. Declared sizes are checked before anything is unpacked, and every asset is checked
 * against the hash in its name. Only files the document refers to are returned; a missing asset is
 * allowed (older packages have none).
 */
export async function readRunePackage(input: Blob | Uint8Array): Promise<UnpackResult> {
  const file = input instanceof Blob ? input : new Blob([input as BlobPart]);
  try {
    return await read(await openZip(file, MAX_ENTRIES), file.size);
  } catch (error) {
    if (error instanceof ZipError && error.reason === "too-many-entries") {
      return fail("too-many-entries", "This file has too many entries");
    }
    return fail("not-a-package", NOT_A_PACKAGE);
  }
}

export const runeFileName = (name: string) =>
  `${
    name
      .replace(/[^\w\- ]+/g, "")
      .trim()
      .replace(/\s+/g, "-") || "project"
  }.rune`;
