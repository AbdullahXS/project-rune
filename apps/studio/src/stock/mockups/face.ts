/** The design on a mock-up: a picture of a page, made again whenever the page has changed. */
import type { ImageAsset, RuneDocument } from "@rune/document";
import { imageAsset } from "../../create/place.ts";
import { drawPage } from "../../editor/export/raster.ts";
import type { FaceSpec } from "./kit.ts";
import { paintFace } from "./paint.ts";

const LIBRARY = "rune-page";
/** Longest side of the picture. Enough for a poster that fills a 4K film. */
const LONGEST = 2400;

export interface FaceOrigin {
  pageId: string;
  width: number;
  height: number;
  kind: FaceSpec["kind"];
  cloth?: FaceSpec["cloth"];
  /** What the page looked like then. */
  state: string;
}
const originOf = (o: FaceOrigin): NonNullable<ImageAsset["from"]> => ({
  library: LIBRARY,
  id: o.pageId,
  version: [o.width, o.height, o.kind, o.state, ...(o.cloth ? [o.cloth] : [])].join(" "),
});
/** Null for a picture that is not one of a page. */
export function faceOf(asset: { from?: ImageAsset["from"] } | undefined): FaceOrigin | null {
  if (asset?.from?.library !== LIBRARY) return null;
  const [w, h, kind, state, cloth] = (asset.from.version ?? "").split(" ");
  const [width, height] = [Number(w), Number(h)];
  const sound = (n: number) => Number.isInteger(n) && n > 0 && n <= 8192;
  if (!sound(width) || !sound(height) || (kind !== "screen" && kind !== "print")) return null;
  const dyed = /^#[0-9a-f]{6}$/i.test(cloth ?? "") && { cloth: cloth as `#${string}` };
  return { pageId: asset.from.id, width, height, kind, state: state ?? "", ...dyed };
}

/**
 * A short name for everything a page is drawn from: its elements, the look of the project, and the
 * files and components it uses. The same design gives the same name on every device.
 */
export function stateOf(doc: RuneDocument, pageId: string): string {
  const page = doc.pages[pageId];
  if (!page) return "gone";
  let a = 0x811c9dc5;
  let b = 0x1000193;
  const feed = (text: string) => {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13);
    }
  };
  const used = new Set<string>();
  const seen = new Set<string>();
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node || seen.has(id)) return;
    seen.add(id);
    const text = JSON.stringify(node);
    feed(text);
    for (const [, asset] of text.matchAll(/"(a_[A-Za-z0-9]{6,32})"/g)) used.add(asset as string);
    const component = /"(c_[A-Za-z0-9]{6,32})"/.exec(text)?.[1];
    const root = component && doc.components?.[component];
    if (root && "rootId" in root) visit(root.rootId as string);
    for (const child of node.children ?? []) visit(child);
  };
  // Its name, guides and notes are not seen on it.
  const {
    name: _n,
    slug: _s,
    seo: _e,
    notes: _o,
    guides: _g,
    grid: _r,
    position: _p,
    ...drawn
  } = page;
  feed(JSON.stringify([drawn, doc.dna]));
  visit(page.rootId);
  for (const id of [...used].sort()) {
    const asset = doc.assets[id];
    feed(asset && "storage" in asset ? String(asset.storage.sha256) : JSON.stringify(asset ?? id));
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** Draws the page as it lies on the face. */
export async function drawFace(
  doc: RuneDocument,
  origin: Omit<FaceOrigin, "state">,
  options: { longest?: number; signal?: AbortSignal | undefined } = {},
): Promise<{ blob: Blob; width: number; height: number }> {
  const { width: w0, height: h0, kind, pageId } = origin;
  const k = Math.min(1.5, (options.longest ?? LONGEST) / Math.max(w0, h0));
  const [width, height] = [Math.round(w0 * k), Math.round(h0 * k)];
  // A page that flows is laid out as a phone, tablet or computer of that shape would show it.
  const viewportWidth = kind === "print" ? 1240 : w0 < h0 ? 390 : w0 / h0 < 1.4 ? 1024 : 1440;
  const { canvas } = await drawPage(doc, pageId, {
    viewportWidth,
    width: options.longest && options.longest < 900 ? 700 : Math.min(2400, Math.round(width * 1.1)),
    ...(options.signal && { signal: options.signal }),
  });
  const out = paintFace(canvas, width, height, origin);
  const blob = await new Promise<Blob>((resolve, reject) =>
    out.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("The design could not be drawn."))),
      "image/webp",
      0.94,
    ),
  );
  return { blob, width, height };
}

/** A stored picture of the page that knows where it comes from. */
export async function faceAsset(
  doc: RuneDocument,
  origin: Omit<FaceOrigin, "state">,
  signal?: AbortSignal,
): Promise<ImageAsset> {
  const { blob, width, height } = await drawFace(doc, origin, { signal });
  const name = `${doc.pages[origin.pageId]?.name ?? "Page"}, for a mock-up`;
  const asset = await imageAsset(blob, name.slice(0, 120), { width, height });
  return { ...asset, from: originOf({ ...origin, state: stateOf(doc, origin.pageId) }) };
}
