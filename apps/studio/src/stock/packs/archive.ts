/**
 * Opens a pack. An archive holds `manifest.json` and files named by their SHA-256, all stored
 * uncompressed: so no name can point anywhere, and nothing can grow while it is read. Only the
 * parts asked for are read, one file at a time.
 */

import type { PartialFile } from "../../downloads/store.ts";
import { looksLikeMedia, sniffFont } from "../../features/assets/sniff.ts";
import { openZip, ZipError } from "../../features/zip.ts";
import { sha256Hex } from "../../platform/hash.ts";
import { checkPicture, checkSvg } from "../online/check.ts";
import {
  PACK_LIMITS,
  type PackItem,
  type PackManifest,
  PackManifestSchema,
  type PackRef,
  refsOf,
} from "./manifest.ts";

/** Why a pack was refused, in words for the person. */
export class PackError extends Error {
  constructor(message = "The pack is damaged.") {
    super(message);
    this.name = "PackError";
  }
}

export interface OpenPack {
  manifest: PackManifest;
  /** The content, checked against its hash. */
  read(ref: PackRef): Promise<Uint8Array<ArrayBuffer>>;
}

const FILE = /^files\/([0-9a-f]{64})$/;
/** Head of an entry in a zip file, before its name. */
const HEAD = 30;

export async function openPack(file: PartialFile): Promise<OpenPack> {
  if (file.size > PACK_LIMITS.archive) throw new PackError("The pack is too large.");
  try {
    return await open(file);
  } catch (error) {
    if (error instanceof ZipError) throw new PackError();
    throw error;
  }
}

async function open(file: PartialFile): Promise<OpenPack> {
  const zip = await openZip(file, 1 + PACK_LIMITS.items * 3);
  const entries = new Map(zip.entries.map((entry) => [entry.name, entry]));
  if (entries.size !== zip.entries.length) throw new PackError();
  if (zip.entries.some((e) => !e.stored)) throw new PackError();
  // Two entries over the same bytes would be more than the archive's size says.
  let end = 0;
  for (const entry of [...zip.entries].sort((a, b) => a.offset - b.offset)) {
    if (entry.offset < end) throw new PackError();
    end = entry.offset + HEAD + entry.size;
  }

  const head = entries.get("manifest.json");
  if (!head || head.size > PACK_LIMITS.manifest) throw new PackError();
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await zip.bytes(head)));
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw new PackError();
  }
  const parsed = PackManifestSchema.safeParse(json);
  if (!parsed.success) throw new PackError();
  const manifest = parsed.data;

  // Exactly the files the manifest speaks of, in the sizes it says.
  const sizes = new Map<string, number>();
  for (const { sha256, bytes } of manifest.items.flatMap(refsOf)) {
    if ((sizes.get(sha256) ?? bytes) !== bytes) throw new PackError();
    sizes.set(sha256, bytes);
  }
  if (entries.size !== sizes.size + 1) throw new PackError();
  let total = 0;
  for (const [name, entry] of entries) {
    if (name === "manifest.json") continue;
    const sha256 = FILE.exec(name)?.[1];
    if (!sha256 || sizes.get(sha256) !== entry.size) throw new PackError();
    total += entry.size;
  }
  if (total !== manifest.bytes) throw new PackError();

  return {
    manifest,
    async read({ sha256 }) {
      const entry = entries.get(`files/${sha256}`);
      if (!entry) throw new PackError();
      const bytes = (await zip.bytes(entry)) as Uint8Array<ArrayBuffer>;
      if ((await sha256Hex(bytes)) !== sha256) throw new PackError();
      return bytes;
    },
  };
}

const ascii = (bytes: Uint8Array, length: number) =>
  String.fromCharCode(...bytes.subarray(0, length));

/** Whether an item is what it says, before anything decodes it. Throws when it is not. */
export function checkItem(item: Pick<PackItem, "kind">, bytes: Uint8Array): void {
  const wrong = () => new PackError("The pack holds a file that is not what it says.");
  const drawing = () => bytes.length <= PACK_LIMITS.drawing && checkSvg(bytes);
  switch (item.kind) {
    case "picture":
    case "texture":
      checkPicture(bytes);
      return;
    case "illustration":
      if (isDrawing(bytes)) {
        if (!drawing()) throw wrong();
      } else checkPicture(bytes);
      return;
    case "sound":
      if (!looksLikeMedia(bytes)) throw wrong();
      return;
    case "model": {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (
        bytes.length < 20 ||
        ascii(bytes, 4) !== "glTF" ||
        view.getUint32(8, true) !== bytes.length
      )
        throw wrong();
      return;
    }
    case "light":
      if (!/^#\?(RADIANCE|RGBE)/.test(ascii(bytes, 10)) && ascii(bytes, 4) !== "v/1\x01")
        throw wrong();
      return;
    case "font":
      if (!sniffFont(bytes)) throw wrong();
  }
}

/** Drawings start with `<`, which no picture file does. */
export const isDrawing = (bytes: Uint8Array): boolean => bytes[0] === 0x3c;

/** Small pictures shown in lists. */
export function previewType(bytes: Uint8Array): string {
  if (!isDrawing(bytes)) return checkPicture(bytes);
  checkSvg(bytes);
  return "image/svg+xml";
}

/** Reads the whole pack once, file by file, before it is installed. */
export async function verifyPack(
  pack: OpenPack,
  options: { signal?: AbortSignal; onProgress?(share: number): void } = {},
): Promise<void> {
  const checked = new Set<string>();
  let done = 0;
  for (const item of pack.manifest.items) {
    for (const ref of refsOf(item)) {
      if (checked.has(ref.sha256) && ref !== item.file) continue;
      options.signal?.throwIfAborted();
      const bytes = await pack.read(ref);
      try {
        if (ref === item.file) checkItem(item, bytes);
        else if (ref === item.preview) previewType(bytes);
        else new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch (error) {
        if (error instanceof PackError) throw error;
        throw new PackError(`${item.name}: ${(error as Error).message}`);
      }
      if (!checked.has(ref.sha256)) done += ref.bytes;
      checked.add(ref.sha256);
      options.onProgress?.(done / pack.manifest.bytes);
    }
  }
}
