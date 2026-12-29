/**
 * Draws the pages of a design for people outside the team. What leaves is what can be seen: markup,
 * the styles it uses, and pictures without the parts nobody sees. The project itself never does
 * (ADR-0043). The page is laid out here at the one width it is reviewed at, then everything that
 * is not shown is taken out of it.
 */
import { outputPages, type RuneDocument } from "@rune/document";
import { settleMeasures } from "../../../editor/editorial/measurer.ts";
import { outgoing, outgoingFile } from "../../../editor/export/outgoing.ts";
import { pageSize, reviewHtml } from "../../../share/viewer/page-html.ts";
import type { ClientPage } from "../../../share/viewer/pages.ts";
import { pruneCss } from "./prune-css.ts";
import { around, drawnAt, meet, partShown, type Rect, type Size } from "./visible.ts";

const PATIENCE = 10_000;
const EMPTY = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "font/woff2": "woff2",
  "font/woff": "woff",
  "font/ttf": "ttf",
  "font/otf": "otf",
};

interface Source {
  url: string;
  mime: string;
  bytes: Uint8Array;
  size: Size | null;
  wide: boolean;
  /** What is seen of it on any page; null while nothing is. */
  part: Rect | null;
  /** The most pixels it is shown with, as a share of its own. Null: its own size matters. */
  scale: number | null;
}

const soon = <T>(wait: Promise<T>) =>
  Promise.race([wait, new Promise<void>((done) => setTimeout(done, PATIENCE))]);

/** Turned or scaled, a box on the screen says nothing about which part of it is covered. */
function straight(el: Element, view: Window): boolean {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const style = view.getComputedStyle(at);
    const still = (value: string) => value === "none" || value === "";
    const moved = /^matrix\(1, 0, 0, 1, /.test(style.transform);
    if (!(still(style.transform) || moved) || !still(style.rotate) || !still(style.scale))
      return false;
  }
  return true;
}

/** What the elements around it and the page leave of an element, on the screen. */
function seenOf(el: Element, view: Window, page: Rect | null): Rect | null {
  let seen: Rect | null = el.getBoundingClientRect();
  if (page) seen = meet(seen, page);
  let escapes = view.getComputedStyle(el).position;
  for (let at = el.parentElement; at && seen; at = at.parentElement) {
    if (escapes === "fixed") break;
    const style = view.getComputedStyle(at);
    // An absolute element is only clipped by what it is placed in, or by what is around that.
    if (escapes === "absolute" && style.position === "static") continue;
    escapes = style.position;
    if (at !== el.ownerDocument.body && style.overflowX !== "visible")
      seen = meet(seen, at.getBoundingClientRect());
  }
  return seen;
}

/** Splits a computed list at its commas, but not inside brackets. */
const layers = (value: string) => value.split(/,\s*(?![^(]*\))/);

function note(source: Source, part: Rect, scale: number | null) {
  source.scale = source.part
    ? scale === null || source.scale === null
      ? null
      : Math.max(scale, source.scale)
    : scale;
  source.part = source.part ? around(source.part, part) : part;
}

const px = (value: string) => Number.parseFloat(value) || 0;

/** The box without its border, and without its padding where a picture fills only that. */
function inside(box: Rect, style: CSSStyleDeclaration, padded: boolean): Rect {
  const edge = (side: "Top" | "Right" | "Bottom" | "Left") =>
    px(style[`border${side}Width`]) + (padded ? px(style[`padding${side}`]) : 0);
  const [top, right, bottom, left] = [edge("Top"), edge("Right"), edge("Bottom"), edge("Left")];
  return {
    x: box.x + left,
    y: box.y + top,
    width: box.width - left - right,
    height: box.height - top - bottom,
  };
}

/** Writes down which part of which file this element shows. */
function look(el: Element, view: Window, page: Rect | null, byUrl: Map<string, Source>) {
  const style = view.getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const seen = straight(el, view) ? seenOf(el, view, page) : box;
  const use = (url: string, area: Rect, size: string, position: string, repeats: boolean) => {
    const source = byUrl.get(url);
    if (!source?.size) return;
    const whole = { x: 0, y: 0, ...source.size };
    const drawn = drawnAt(area, source.size, size, position);
    if (!drawn || repeats) return note(source, whole, null);
    const placed = { ...drawn, x: drawn.x + area.x, y: drawn.y + area.y };
    const left = seen && meet(meet(placed, area) ?? placed, seen);
    if (!left) return; // on the page, but covered altogether
    const own = size.includes("auto") || size === "none" || size === "scale-down";
    note(source, partShown(placed, left, source.size), own ? null : drawn.width / whole.width);
  };
  const file = el.localName === "img" ? el.getAttribute("src") : null;
  if (file) {
    const source = byUrl.get(file);
    // Its own box, also where it is turned: then `box` is only as large as what is around it.
    const html = el as HTMLImageElement;
    const upright = straight(el, view);
    const own = inside(
      upright ? box : { x: 0, y: 0, width: html.offsetWidth, height: html.offsetHeight },
      style,
      true,
    );
    if (source?.size && !upright) {
      const drawn = drawnAt(own, source.size, style.objectFit, style.objectPosition);
      const left = drawn && meet(drawn, { ...own });
      if (drawn && left) note(source, partShown(drawn, left, source.size), null);
      else note(source, { x: 0, y: 0, ...source.size }, null);
    } else use(file, own, style.objectFit, style.objectPosition, false);
  }
  const images = layers(style.backgroundImage);
  const at = (value: string, i: number) => {
    const list = layers(value);
    return list[i % list.length] as string;
  };
  images.forEach((image, i) => {
    const url = /^url\("(.*)"\)$/.exec(image)?.[1];
    if (!url) return;
    if (straight(el, view)) {
      const repeats = at(style.backgroundRepeat, i) !== "no-repeat";
      const area = inside(box, style, false);
      use(url, area, at(style.backgroundSize, i), at(style.backgroundPosition, i), repeats);
      return;
    }
    const source = byUrl.get(url);
    if (source?.size) note(source, { x: 0, y: 0, ...source.size }, null);
  });
}

/** Takes out what is there but not to be seen. */
function clear(doc: Document, view: Window, page: Rect | null) {
  for (const el of [...doc.body.querySelectorAll("*")]) {
    if (!el.isConnected || el.closest("svg")?.contains(el.parentElement)) continue;
    const style = view.getComputedStyle(el);
    if (style.display === "none") {
      el.remove();
      continue;
    }
    const parts = [el, ...el.querySelectorAll("*")];
    if (page && style.position === "absolute") {
      const bleeds = style.boxShadow !== "none" || style.filter !== "none";
      const near = bleeds ? 200 : 0;
      const room = {
        x: page.x - near,
        y: page.y - near,
        width: page.width + 2 * near,
        height: page.height + 2 * near,
      };
      if (!parts.some((p) => meet(p.getBoundingClientRect(), room))) {
        el.remove();
        continue;
      }
    }
    const unseen =
      style.opacity === "0" ||
      // Cut off altogether by what is around it, like the next picture of a row.
      (parts.some((p) => p.getBoundingClientRect().width > 0) &&
        parts.every((p) => straight(p, view) && !seenOf(p, view, null))) ||
      (style.visibility !== "visible" &&
        parts.every((p) => view.getComputedStyle(p).visibility !== "visible"));
    if (unseen && "offsetWidth" in el) {
      // It keeps its place, and nothing of what it is.
      const html = el as HTMLElement;
      const { offsetWidth, offsetHeight } = html;
      if (html.localName === "img") html.setAttribute("src", EMPTY);
      else html.replaceChildren();
      for (const name of ["alt", "aria-label", "title", "data-rune-id", "data-rune-part"])
        html.removeAttribute(name);
      html.style.cssText += `;width:${offsetWidth}px;height:${offsetHeight}px;background:none;flex:none`;
    }
  }
  for (const link of doc.body.querySelectorAll("a[href]")) {
    link.setAttribute("href", "#");
    link.removeAttribute("target");
  }
  // Drawings carry the names of their layers.
  for (const el of doc.body.querySelectorAll("svg title, svg desc, svg metadata")) el.remove();
  const markup = doc.body.innerHTML;
  for (const el of doc.body.querySelectorAll("[id]")) {
    if (!markup.includes(`#${el.id}`)) el.removeAttribute("id");
  }
  const notes = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
  const found: Node[] = [];
  while (notes.nextNode()) found.push(notes.currentNode);
  for (const comment of found) comment.parentNode?.removeChild(comment);
}

/** The file with everything outside the part gone; its size and the place of the part stay. */
async function onlyPart(source: Source): Promise<{ bytes: Uint8Array; mime: string }> {
  const { size, part, mime, bytes } = source;
  if (!size || !part) return source;
  const whole = part.width * part.height > 0.995 * size.width * size.height;
  const shrink = source.scale === null ? 1 : Math.min(1, 2 * source.scale);
  // A little smaller is not worth another loss of quality.
  const scale = shrink > 0.7 ? 1 : shrink;
  if (whole && scale === 1) return source;
  const image = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { colorSpace: source.wide ? "display-p3" : "srgb" });
  if (!context) throw new Error("no canvas");
  const [kx, ky] = [image.width / size.width, image.height / size.height];
  const from = [part.x * kx, part.y * ky, part.width * kx, part.height * ky] as const;
  context.imageSmoothingQuality = "high";
  // The part itself, large, lies under it: a slightly different layout then shows no hard edge.
  if (!whole) context.drawImage(image, ...from, 0, 0, width, height);
  const [x, y, w, h] = [part.x, part.y, part.width, part.height].map((n) => n * scale);
  context.clearRect(x as number, y as number, w as number, h as number);
  context.drawImage(image, ...from, x as number, y as number, w as number, h as number);
  image.close();
  const type = mime === "image/jpeg" || mime === "image/png" ? mime : "image/webp";
  const blob = await canvas.convertToBlob({ type, quality: 0.92 });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type };
}

async function drawPage(
  doc: RuneDocument,
  pageId: string,
  byAsset: Map<string, Source>,
  signal?: AbortSignal,
): Promise<ClientPage> {
  const size = pageSize(doc, pageId);
  const fixed = Boolean(doc.pages[pageId]?.artboard);
  const byUrl = new Map([...byAsset.values()].map((s) => [s.url, s]));
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-30000px;top:0;border:0;width:${size.width}px;height:${size.height}px`;
  const loaded = new Promise<void>((done) => {
    frame.addEventListener("load", () => done(), { once: true });
  });
  // Every picture has to be there to be measured, also far down the page.
  frame.srcdoc = reviewHtml(doc, pageId, (id) => byAsset.get(id)?.url).replaceAll(
    'loading="lazy"',
    "",
  );
  document.body.append(frame);
  try {
    await soon(loaded);
    signal?.throwIfAborted();
    const inside = frame.contentDocument as Document;
    const view = frame.contentWindow as Window;
    await soon(
      Promise.all([
        inside.fonts.ready,
        ...[...inside.images].map((i) => i.decode().catch(() => undefined)),
      ]),
    );
    signal?.throwIfAborted();
    const page: Rect | null = fixed ? { x: 0, y: 0, ...size } : null;
    clear(inside, view, page);
    const families = new Set<string>();
    for (const el of [inside.body, ...inside.body.querySelectorAll("*")]) {
      look(el, view, page, byUrl);
      for (const name of layers(view.getComputedStyle(el).fontFamily))
        families.add(name.replaceAll(/["']/g, "").trim());
    }
    const html = inside.body.innerHTML;
    const css = pruneCss(
      [...inside.querySelectorAll("style")].map((s) => s.textContent ?? "").join("\n"),
      {
        selector: (s) => {
          try {
            return inside.querySelector(s) !== null;
          } catch {
            return true; // written for another browser
          }
        },
        media: (query) => view.matchMedia(query).matches,
        families,
        markup: html,
      },
    );
    const fonts = new Map<string, Set<number>>();
    for (const font of Object.values(doc.dna.font)) {
      if (font.source !== "google" || !families.has(font.family)) continue;
      const weights = fonts.get(font.family) ?? new Set<number>();
      for (const weight of font.weights) weights.add(weight);
      fonts.set(font.family, weights);
    }
    return {
      id: pageId,
      name: doc.pages[pageId]?.name.slice(0, 120) || "Page",
      width: size.width,
      height: size.height,
      fixed,
      dir: (inside.body.getAttribute("dir") as "ltr" | "rtl" | null) ?? "",
      root: inside.body.className,
      fonts: [...fonts].map(([family, weights]) => ({ family, weights: [...weights].sort() })),
      css,
      html,
    };
  } finally {
    frame.remove();
  }
}

export interface DrawnView {
  pages: ClientPage[];
  files: Map<string, Uint8Array>;
  warnings: string[];
}

export async function drawView(
  source: RuneDocument,
  pageIds: readonly string[] = outputPages(source),
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number) => void } = {},
): Promise<DrawnView> {
  const warnings: string[] = [];
  await settleMeasures(source, [...pageIds]);
  const doc = await outgoing(source, warnings, signal);
  const byAsset = new Map<string, Source>();
  try {
    for (const asset of Object.values(doc.assets)) {
      if (asset.kind !== "image" && asset.kind !== "font") continue;
      const bytes = await outgoingFile(doc, asset);
      signal?.throwIfAborted();
      if (!bytes) continue;
      const { mime } = asset.storage;
      byAsset.set(asset.id, {
        url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })),
        mime,
        bytes,
        size:
          asset.kind === "image"
            ? { width: asset.storage.width, height: asset.storage.height }
            : null,
        wide: asset.kind === "image" && asset.wide === true,
        part: null,
        scale: null,
      });
    }
    const pages: ClientPage[] = [];
    for (const [i, id] of pageIds.entries()) {
      pages.push(await drawPage(doc, id, byAsset, signal));
      onProgress?.((i + 1) / (pageIds.length + 1));
    }
    const files = new Map<string, Uint8Array>();
    let number = 0;
    for (const file of byAsset.values()) {
      if (!pages.some((p) => p.html.includes(file.url) || p.css.includes(file.url))) continue;
      // Named by the page, but no part of it is seen: an empty picture takes its place.
      const hidden = file.size !== null && file.part === null;
      let name = EMPTY;
      if (!hidden) {
        const made = await onlyPart(file);
        signal?.throwIfAborted();
        const bare = `f${++number}.${EXTENSION[made.mime] ?? "bin"}`;
        files.set(bare, made.bytes);
        name = `rune:${bare}`;
      }
      for (const page of pages) {
        page.html = page.html.replaceAll(file.url, name);
        page.css = page.css.replaceAll(file.url, name);
      }
    }
    return { pages, files, warnings };
  } finally {
    for (const { url } of byAsset.values()) URL.revokeObjectURL(url);
  }
}

/** The archive the server takes. */
export async function packView({ pages, files }: DrawnView): Promise<Blob> {
  const { zipSync, strToU8 } = await import("fflate");
  const all: Record<string, Uint8Array> = { "view.json": strToU8(JSON.stringify({ pages })) };
  for (const [name, bytes] of files) all[name] = bytes;
  return new Blob([zipSync(all, { level: 6 }) as BlobPart], { type: "application/zip" });
}
