import { type LoadResult, parseDocumentJson, type RuneDocument } from "@rune/document";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export const RUNE_FORMAT_VERSION = 1;
export const MAX_PACKAGE_BYTES = 50 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
export const MAX_ENTRIES = 2000;

export type PackageFailureReason =
  | "too-large"
  | "not-a-package"
  | "bad-manifest"
  | "too-new"
  | "too-many-entries"
  | "document-too-large"
  | "missing-document";

export type UnpackResult =
  LoadResult | { ok: false; reason: PackageFailureReason; message: string };

const fail = (reason: PackageFailureReason, message: string): UnpackResult => ({
  ok: false,
  reason,
  message,
});

export function packRune(doc: RuneDocument): Uint8Array {
  return zipSync({
    "manifest.json": strToU8(
      JSON.stringify({ format: "rune-package", version: RUNE_FORMAT_VERSION }),
    ),
    "document.json": strToU8(JSON.stringify(doc)),
  });
}

/** Never throws. Declared sizes are checked (in the unzip filter) before anything is inflated. */
export function unpackRune(bytes: Uint8Array): UnpackResult {
  if (bytes.byteLength > MAX_PACKAGE_BYTES) {
    return fail("too-large", "This file is too large to be a Rune project");
  }
  let entries = 0;
  let oversized = false;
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
        return false;
      },
    });
  } catch {
    return fail("not-a-package", "This is not a Rune project file");
  }
  if (entries > MAX_ENTRIES) return fail("too-many-entries", "This file has too many entries");
  if (oversized) return fail("document-too-large", "The project file is too large");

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
  return parseDocumentJson(strFromU8(docBytes), MAX_DOCUMENT_BYTES);
}

export const runeFileName = (name: string) =>
  `${
    name
      .replace(/[^\w\- ]+/g, "")
      .trim()
      .replace(/\s+/g, "-") || "project"
  }.rune`;
