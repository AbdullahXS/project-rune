/** Which assets are the same file. */
import type { Asset, VectorAsset } from "@rune/document";

/** What people wrote about a drawing does not make it another one. */
function artwork({ id: _, name, tags, addedAt, from, credit, ...art }: VectorAsset): string {
  return JSON.stringify(art);
}

const known = new WeakMap<Asset, string>();
/** Equal for two assets of the same content, whatever they are called. */
export function canonical(asset: Asset): string {
  let text = known.get(asset);
  if (text === undefined) {
    text = asset.kind === "vector" ? `vector ${artwork(asset)}` : asset.storage.sha256;
    known.set(asset, text);
  }
  return text;
}

/**
 * The name of its content: the hash of the file, or for a drawing, which has no file, the first
 * 40 digits of the hash of what is drawn. The other length keeps it from passing for a file.
 */
export async function identityOf(asset: Asset): Promise<string> {
  if (asset.kind !== "vector") return asset.storage.sha256;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical(asset)));
  const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `v${hex.slice(0, 40)}`;
}
