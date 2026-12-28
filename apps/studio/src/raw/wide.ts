/** Pictures with more colours than sRGB, and where they can stay as they are. */
import type { RuneDocument } from "@rune/document";

/** Developed photos are stored in Display P3, and so are corrected copies of them. */
export function isWideAsset(
  assets: RuneDocument["assets"],
  assetId: string | null | undefined,
): boolean {
  const asset = assetId ? assets[assetId] : undefined;
  if (asset?.kind !== "image") return false;
  if (asset.raw) return true;
  const source = asset.edit && assets[asset.edit.source];
  return source?.kind === "image" && source.raw !== undefined;
}

export const canvasSpace = (doc: RuneDocument): PredefinedColorSpace =>
  Object.keys(doc.assets).some((id) => isWideAsset(doc.assets, id)) ? "display-p3" : "srgb";

const NAMES = ["Display P3", "Adobe RGB", "ProPhoto", "Rec2020", "BT.2020"];

/** Whether the file's colour profile says it is wider than sRGB. Looks at its beginning only. */
export async function isWideFile(file: Blob): Promise<boolean> {
  const bytes = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  // Profiles store their name with one or two bytes a letter; without the zeros both are the same.
  const text = new TextDecoder("latin1").decode(bytes.filter((b) => b !== 0));
  return NAMES.some((name) => text.includes(name));
}
