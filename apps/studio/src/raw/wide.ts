/** Pictures with more colours than sRGB, and where they can stay as they are. */
import type { RuneDocument } from "@rune/document";

/**
 * Pictures say so themselves (`wide`). Photos developed before 0.5.0 are always in Display P3, and
 * corrected copies are in the colours of their source.
 */
export function isWideAsset(
  assets: RuneDocument["assets"],
  assetId: string | null | undefined,
): boolean {
  const asset = assetId ? assets[assetId] : undefined;
  if (asset?.kind !== "image") return false;
  if (asset.wide || asset.raw) return true;
  const source = asset.edit && assets[asset.edit.source];
  return source?.kind === "image" && Boolean(source.wide || source.raw);
}

export const canvasSpace = (doc: RuneDocument): PredefinedColorSpace =>
  Object.keys(doc.assets).some((id) => isWideAsset(doc.assets, id)) ? "display-p3" : "srgb";

const NAMES = ["Display P3", "Adobe RGB", "ProPhoto", "Rec2020", "BT.2020"];

/** The numbers PNG (`cICP`) and AVIF (`nclx`) write for primaries that are wider than sRGB: BT.2020, both kinds of P3. */
const WIDE_PRIMARIES = [9, 11, 12];
const PNG = [137, 80, 78, 71, 13, 10, 26, 10];

/** Up to `most` bytes of something packed; what is broken gives what came before the fault. */
async function unpacked(packed: Uint8Array<ArrayBuffer>, most: number): Promise<Uint8Array> {
  const out = new Uint8Array(most);
  let at = 0;
  const reader = new Blob([packed])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  try {
    while (at < most) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = value.subarray(0, most - at);
      out.set(part, at);
      at += part.length;
    }
  } catch {
    // The rest is unreadable.
  }
  await reader.cancel().catch(() => {});
  return out.subarray(0, at);
}

/** The profile of a PNG is packed, or it is only a number. */
async function profileOfPng(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array | boolean> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 8; at + 8 <= bytes.length; ) {
    const size = view.getUint32(at);
    const name = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + size);
    if (name === "cICP") return WIDE_PRIMARIES.includes(data[0] ?? 0);
    if (name === "iCCP") return unpacked(data.slice(data.indexOf(0) + 2), 64 * 1024);
    if (name === "IDAT") return false;
    at += 12 + size;
  }
  return false;
}

/** Whether the file's colour profile says it is wider than sRGB. Looks at its beginning only. */
export async function isWideFile(file: Blob): Promise<boolean> {
  let bytes: Uint8Array = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  if (PNG.every((b, i) => bytes[i] === b)) {
    const profile = await profileOfPng(bytes as Uint8Array<ArrayBuffer>);
    if (typeof profile === "boolean") return profile;
    bytes = profile;
  }
  if (String.fromCharCode(...bytes.subarray(4, 11)) === "ftypavi") {
    // An AVIF often has only a number. Beside a profile it may say "not said": then the name counts.
    const text = new TextDecoder("latin1").decode(bytes);
    const at = text.indexOf("colrnclx") + 8;
    if (at > 8 && WIDE_PRIMARIES.includes(text.charCodeAt(at) * 256 + text.charCodeAt(at + 1)))
      return true;
  }
  // Profiles store their name with one or two bytes a letter; without the zeros both are the same.
  const text = new TextDecoder("latin1").decode(bytes.filter((b) => b !== 0));
  return NAMES.some((name) => text.includes(name));
}
