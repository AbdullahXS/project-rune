/**
 * Page to PNG, WebP or JPEG in the browser: the laid-out page is wrapped in an SVG foreignObject,
 * loaded as a data URL (which does not taint the canvas) and drawn at the requested size.
 */
import type { RuneDocument } from "@rune/document";
import { type Box, layoutPage, loadResources, measureBoxes, type Resources } from "./layout.ts";

export type RasterFormat = "png" | "jpeg" | "webp" | "avif";

export interface RenderImageOptions {
  format?: RasterFormat;
  /** Pixel density when no custom size is given. */
  scale?: number;
  /** Output size in pixels. One side keeps the aspect ratio; two fit the content inside. */
  width?: number;
  height?: number;
  /** Width of the browser window the page is laid out for (ignored by artboards). */
  viewportWidth?: number;
  /** Crop to the union of these nodes. */
  selection?: readonly string[];
  quality?: number;
  /** `page` keeps the design's own, `none` leaves it see-through, or a colour as #rrggbb. */
  background?: string;
  /** Display P3 keeps the colours of photos that are stronger than sRGB. */
  colorSpace?: PredefinedColorSpace;
  resources?: Resources;
  signal?: AbortSignal;
}

export interface RenderedImage {
  blob: Blob;
  width: number;
  height: number;
  warnings: string[];
}

const MAX_SIDE = 16_384;
const MAX_AREA = 120_000_000;

export function unionBox(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

export function outputSize(
  source: { width: number; height: number },
  options: { scale?: number | undefined; width?: number | undefined; height?: number | undefined },
) {
  const fit = (w: number | undefined, h: number | undefined) => {
    if (w && h) return { width: w, height: h };
    const k = w ? w / source.width : h ? h / source.height : (options.scale ?? 1);
    return { width: source.width * k, height: source.height * k };
  };
  const size = fit(options.width, options.height);
  const width = Math.max(1, Math.round(size.width));
  const height = Math.max(1, Math.round(size.height));
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_AREA) {
    throw new Error(
      `${width} × ${height} pixels is larger than the browser can draw. Choose a smaller size.`,
    );
  }
  return { width, height };
}

/** CSS that replaces the page's own background, or nothing to keep it. */
export function backgroundCss(background = "page"): string {
  if (background === "none") return "html,body{background:none!important}";
  return /^#[0-9a-f]{6}$/i.test(background)
    ? `html{background:none!important}body{background:${background}!important}`
    : "";
}

/**
 * Leaves only what `[data-xp]` marks. The rule must not reach the SVG around the page: a hidden
 * `foreignObject` draws nothing at all, whatever is visible in it.
 */
export const ONLY_MARKED =
  "html,body{background:none!important}html *{visibility:hidden!important}";

const PICTURE = /url\("(data:image\/(?:png|jpeg|webp|avif|gif);base64,[\w+/=]+)"\)/g;
const NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
/** Background pictures that are drawn at once: blended with nothing, they count as computed. */
export const drawnAtOnce = (css: string) =>
  css.replace(PICTURE, `-webkit-cross-fade(url("$1"),url("${NOTHING}"),0)`);

/**
 * WebKit (Safari, every browser on an iPhone, the Mac app) decodes larger pictures only when they are
 * first drawn, and leaves them out of that drawing. A canvas is drawn once, so they would be missing
 * from the file; `load` and `decode()` of the SVG around them do not wait for them.
 */
function withPicturesReady(html: Element) {
  for (const image of html.querySelectorAll("img")) image.setAttribute("decoding", "sync");
  if (!navigator.vendor.startsWith("Apple")) return;
  for (const style of html.querySelectorAll("style")) {
    style.textContent = drawnAtOnce(style.textContent ?? "");
  }
  for (const element of html.querySelectorAll("[style*='data:image/']")) {
    element.setAttribute("style", drawnAtOnce(element.getAttribute("style") ?? ""));
  }
}

export function pageSvg(doc: Document, width: number, height: number, extra = ""): string {
  const html = doc.documentElement.cloneNode(true) as Element;
  withPicturesReady(html);
  // The page's own background has to reach the bottom edge.
  const style = doc.createElement("style");
  style.textContent = `html,body{min-height:${height}px}${extra}`;
  html.querySelector("head")?.append(style);
  const xhtml = new XMLSerializer().serializeToString(html);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${xhtml}</foreignObject></svg>`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The browser could not draw this page."));
    image.src = src;
  });
}

export async function drawPage(
  doc: RuneDocument,
  pageId: string,
  options: RenderImageOptions = {},
): Promise<{ canvas: HTMLCanvasElement; warnings: string[] }> {
  const { signal, format = "png" } = options;
  const resources = options.resources ?? (await loadResources(doc, [pageId], signal));
  signal?.throwIfAborted();
  const layout = await layoutPage(doc, pageId, resources, options.viewportWidth ?? 1440);
  try {
    let crop: Box = { x: 0, y: 0, width: layout.width, height: layout.height };
    if (options.selection?.length) {
      const boxes = measureBoxes(layout.document);
      const union = unionBox(options.selection.flatMap((id) => boxes[id] ?? []));
      if (!union || union.width < 1 || union.height < 1) {
        throw new Error("The selection is not visible on this page.");
      }
      crop = union;
    }
    const size = outputSize(crop, options);
    const svg = pageSvg(
      layout.document,
      layout.width,
      layout.height,
      backgroundCss(options.background),
    );
    const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    // Images and fonts inside the SVG may decode after `load`.
    await image.decode().catch(() => undefined);
    signal?.throwIfAborted();
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d", { colorSpace: options.colorSpace ?? "srgb" });
    if (!ctx) throw new Error("The browser could not create a drawing surface.");
    if (format === "jpeg") {
      // JPEG has no see-through.
      ctx.fillStyle = /^#/.test(options.background ?? "") ? options.background! : "#ffffff";
      ctx.fillRect(0, 0, size.width, size.height);
    }
    const k = Math.min(size.width / crop.width, size.height / crop.height);
    // A side that was rounded to whole pixels is filled, or its edges would be slightly see-through.
    const filled = (side: number, of: number) => (Math.abs(side - of * k) < 1 ? side / of : k);
    const kx = filled(size.width, crop.width);
    const ky = filled(size.height, crop.height);
    const dx = (size.width - crop.width * kx) / 2;
    const dy = (size.height - crop.height * ky) / 2;
    ctx.beginPath();
    ctx.rect(dx, dy, crop.width * kx, crop.height * ky);
    ctx.clip();
    // The destination is given in full so that the vector content is drawn at output resolution.
    ctx.drawImage(image, dx - crop.x * kx, dy - crop.y * ky, layout.width * kx, layout.height * ky);
    return { canvas, warnings: resources.warnings };
  } finally {
    layout.dispose();
  }
}

export async function renderPageImage(
  doc: RuneDocument,
  pageId: string,
  options: RenderImageOptions = {},
): Promise<RenderedImage> {
  const { canvas, warnings } = await drawPage(doc, pageId, options);
  const format = options.format ?? "png";
  const type = `image/${format}`;
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, type, options.quality ?? 0.92),
  );
  if (blob?.type !== type) throw new Error(`This browser cannot write ${format.toUpperCase()}.`);
  return { blob, width: canvas.width, height: canvas.height, warnings };
}
