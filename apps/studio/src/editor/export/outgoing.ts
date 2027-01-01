/**
 * What of a project may leave in an exported file: pictures without their hidden parts, and
 * without the place, camera and editing notes in them; only a copyright line stays. A `.rune` file is the project itself and
 * keeps everything.
 */
import { composeDocument, keepComposition, type PictureCut, withCutPictures } from "@rune/compiler";
import { type Asset, outputPages, type RuneDocument } from "@rune/document";
import { copyrightOf, stripPicture } from "@rune/print";
import { fitWithin, MAX_DIMENSION } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { isWideAsset } from "../../raw/wide.ts";
import { settleMeasures } from "../editorial/measurer.ts";

type ImageAsset = Extract<Asset, { kind: "image" }>;
type Storage = ImageAsset["storage"];

/** The files made for a document on its way out, by hash. They are never stored. */
const made = new WeakMap<RuneDocument, Map<string, Uint8Array>>();

async function stored(sha256: string): Promise<Uint8Array | null> {
  return (await getPlatform().blobs.get(sha256))?.bytes ?? null;
}

const sha256 = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

/** The bytes to put into an export: from the document's own cuts, or from storage, cleaned. */
export async function outgoingFile(doc: RuneDocument, asset: Asset): Promise<Uint8Array | null> {
  if (!("storage" in asset) || !asset.storage) return null;
  const own = made.get(doc)?.get(asset.storage.sha256);
  if (own) return own;
  const bytes = await stored(asset.storage.sha256);
  if (!bytes || asset.kind !== "image") return bytes;
  // A file whose notes cannot be found for certain is drawn anew.
  return (
    stripPicture(bytes) ??
    (
      await cutPicture(
        bytes,
        asset.storage,
        whole(asset.storage),
        isWideAsset(doc.assets, asset.id),
      )
    )?.bytes ??
    null
  );
}

/** More than a page on the web can use, and slow to load there. */
const HEAVY = 8 * 1024 * 1024;

/** A picture for a website: a very large one goes there as a smaller copy. */
export async function webPicture(
  doc: RuneDocument,
  asset: ImageAsset,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const bytes = await outgoingFile(doc, asset);
  const { mime, width, height } = asset.storage;
  const large = Math.max(width, height) > MAX_DIMENSION || (bytes?.length ?? 0) > HEAVY;
  if (!bytes || !large || MOVING.has(mime)) return bytes && { bytes, mime };
  // JPEG stays JPEG; everything else becomes WebP, which keeps transparency.
  const type = mime === "image/jpeg" ? mime : "image/webp";
  const made = await cutPicture(
    bytes,
    { mime, width, height },
    whole(asset.storage),
    isWideAsset(doc.assets, asset.id),
    { ...fitWithin(width, height), mime: type, quality: 0.9 },
  ).catch(() => null);
  return made && made.bytes.length < bytes.length ? made : { bytes, mime };
}

/** For a changed copy of a document on its way out, so that its cut pictures are still found. */
export function keepFiles(copy: RuneDocument, from: RuneDocument): RuneDocument {
  const files = made.get(from);
  if (files) made.set(copy, files);
  return keepComposition(copy, from);
}

interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
  tilt?: number;
  grow?: number;
}
const whole = ({ width, height }: Storage): Region => ({ x: 0, y: 0, width, height });

/** Draws one part of a picture into a file of its own, in the same kind of file where it can. */
export async function cutPicture(
  bytes: Uint8Array,
  storage: Pick<Storage, "mime" | "width" | "height">,
  region: Region,
  wide = false,
  into: { width: number; height: number; mime?: string; quality?: number } = region,
): Promise<{ bytes: Uint8Array; mime: Storage["mime"] } | null> {
  const image = await createImageBitmap(
    new Blob([bytes as BlobPart], { type: storage.mime }),
  ).catch(() => null);
  if (!image) return null;
  const canvas = new OffscreenCanvas(into.width, into.height);
  const context = canvas.getContext("2d", { colorSpace: wide ? "display-p3" : "srgb" });
  if (!context) return null;
  // Stored sizes and decoded ones agree, except for files whose turn was read differently.
  const kx = image.width / storage.width;
  const ky = image.height / storage.height;
  context.imageSmoothingQuality = "high";
  if (region.tilt) {
    context.translate(region.width / 2, region.height / 2);
    context.rotate((region.tilt * Math.PI) / 180);
    context.scale(region.grow ?? 1, region.grow ?? 1);
    context.drawImage(
      image,
      -region.x - region.width / 2,
      -region.y - region.height / 2,
      storage.width,
      storage.height,
    );
  } else {
    context.drawImage(
      image,
      region.x * kx,
      region.y * ky,
      region.width * kx,
      region.height * ky,
      0,
      0,
      into.width,
      into.height,
    );
  }
  image.close();
  const wanted = into.mime ?? (storage.mime === "image/avif" ? "image/webp" : storage.mime);
  const type = ["image/jpeg", "image/webp"].includes(wanted) ? wanted : "image/png";
  const blob = await canvas.convertToBlob({ type, quality: into.quality ?? 0.95 });
  const drawn = new Uint8Array(await blob.arrayBuffer());
  // A browser that cannot write a kind of file gives a PNG instead.
  return {
    bytes: stripPicture(drawn, copyrightOf(bytes)) ?? drawn,
    mime: blob.type as Storage["mime"],
  };
}

const MOVING = new Set<string>(["image/gif"]);

/** The project as exports see it: nothing in it reaches further than what is shown. */
export async function outgoing(
  source: RuneDocument,
  warnings: string[],
  signal?: AbortSignal,
): Promise<RuneDocument> {
  const files = new Map<string, Uint8Array>();
  let seen = source;
  // A frame that crops the pictures of a table of data: which ones is known once it is filled in.
  const named = Object.values(source.nodes).some(
    (n) => n.type === "image" && n.props.field && (n.props.crop || n.props.straighten),
  );
  if (named) {
    await settleMeasures(source, outputPages(source));
    seen = composeDocument(source);
  }
  const make = async (cut: PictureCut): Promise<Storage | null> => {
    signal?.throwIfAborted();
    const asset = source.assets[cut.assetId];
    if (asset?.kind !== "image") return null;
    const bytes = await stored(asset.storage.sha256);
    const part =
      bytes && (await cutPicture(bytes, asset.storage, cut, isWideAsset(source.assets, asset.id)));
    if (!part) return null;
    if (MOVING.has(asset.storage.mime)) {
      warnings.push(`"${asset.name}" is cropped, so only its first picture was exported.`);
    }
    const hash = await sha256(part.bytes);
    files.set(hash, part.bytes);
    return {
      key: `export/${hash}`,
      mime: part.mime,
      bytes: part.bytes.length,
      width: cut.width,
      height: cut.height,
      sha256: hash,
    };
  };
  const { doc, failed } = await withCutPictures(seen, make);
  if (seen !== source) keepComposition(doc, seen);
  for (const name of failed) {
    warnings.push(`"${name}" is cropped but could not be cut, so it was left out.`);
  }
  if (files.size) made.set(doc, files);
  return doc;
}

/**
 * Embeds only what is seen of pictures that fill a frame. The parts are first asked for, then cut,
 * because a drawing is made in one go and a picture is not.
 */
export async function withParts<T>(
  doc: RuneDocument,
  draw: (cut: (assetId: string, part: Region) => string | null) => T,
  toUrl: (bytes: Uint8Array, mime: string) => string,
): Promise<T> {
  const wanted = new Map<string, { assetId: string; part: Region }>();
  const keyOf = (assetId: string, { x, y, width, height }: Region) =>
    [assetId, x, y, width, height].join(" ");
  const first = draw((assetId, part) => {
    wanted.set(keyOf(assetId, part), { assetId, part });
    return null;
  });
  if (!wanted.size) return first;
  const urls = new Map<string, string>();
  for (const [key, { assetId, part }] of wanted) {
    const asset = doc.assets[assetId];
    if (asset?.kind !== "image") continue;
    const bytes = await outgoingFile(doc, asset);
    const cut =
      bytes && (await cutPicture(bytes, asset.storage, part, isWideAsset(doc.assets, assetId)));
    if (cut) urls.set(key, toUrl(cut.bytes, cut.mime));
  }
  return draw((assetId, part) => urls.get(keyOf(assetId, part)) ?? null);
}
