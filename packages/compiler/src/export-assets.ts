import { type RuneDocument, styleAssetIds } from "@rune/document";
import { composeDocument } from "./editorial/compose.ts";

export interface ExportAsset {
  bytes: Uint8Array;
  fileName: string;
  /** When it is another kind of file than the one in the project. */
  mime?: string;
}

export type ExportFiles = Map<string, string | Uint8Array>;

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "font/woff2": "woff2",
  "font/woff": "woff",
  "font/ttf": "ttf",
  "font/otf": "otf",
};

/** FNV-1a, 52 bits: a cache-busting name, not a security measure. */
export function hashBytes(bytes: Uint8Array): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 0x01000193) >>> 0;
    b = Math.imul(b ^ byte, 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, "0") + (b >>> 12).toString(16).padStart(5, "0");
}

/** Asset ids the given nodes (and font tokens and social images) actually use. */
export function referencedAssets(source: RuneDocument, nodeIds: readonly string[]): Set<string> {
  const doc = composeDocument(source);
  const out = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (id) out.add(id);
  };
  for (const nodeId of nodeIds) {
    const node = doc.nodes[nodeId];
    if (!node) continue;
    if (node.type === "image") {
      add(node.props.assetId);
      add(node.props.film?.assetId);
    }
    if (node.type === "instance") {
      for (const o of Object.values(node.props.overrides ?? {})) {
        add(o.assetId);
        for (const part of Object.values(o.parts ?? {})) add(part.assetId);
      }
    }
    for (const style of Object.values(node.style)) for (const id of styleAssetIds(style)) add(id);
  }
  for (const font of Object.values(doc.dna.font)) if (font.source === "asset") add(font.assetId);
  add(doc.meta.seo?.ogImage);
  for (const page of Object.values(doc.pages)) add(page.seo?.ogImage);
  return out;
}

export function slugify(name: string, fallback: string): string {
  const out = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return out || fallback;
}

/** Copy referenced binary assets under `dir` with safe, hashed names. */
export function collectAssets(
  doc: RuneDocument,
  nodeIds: readonly string[],
  assets: ReadonlyMap<string, ExportAsset> | undefined,
  dir: string,
  files: ExportFiles,
  warnings: string[],
): Map<string, string> {
  const paths = new Map<string, string>();
  for (const id of [...referencedAssets(doc, nodeIds)].sort()) {
    const asset = doc.assets[id];
    if (!asset || asset.kind === "vector") continue;
    const data = assets?.get(id);
    if (!data) {
      warnings.push(`Asset "${asset.name}" has no file data and was left out`);
      continue;
    }
    const base = slugify(data.fileName.replace(/\.[^.]*$/, ""), asset.kind);
    const path = `assets/${base}-${hashBytes(data.bytes)}.${EXTENSIONS[data.mime ?? asset.storage.mime] ?? "bin"}`;
    files.set(`${dir}${path}`, data.bytes);
    paths.set(id, path);
  }
  return paths;
}
