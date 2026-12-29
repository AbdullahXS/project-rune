/** Reading a laid-out page: what is where, and pictures of single parts of it. */
import { parseColor, toHex } from "@rune/graphics";
import { copyrightOf, stripPicture } from "@rune/print";
import { encode } from "./encode.ts";
import type { Box, PageLayout } from "./layout.ts";
import { ONLY_MARKED, pageSvg } from "./raster.ts";
import { loadImage, rasterOf } from "./vector.ts";

export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
};

export function colourIn(value: string): { hex: string; alpha: number } | null {
  const c = parseColor(value);
  return c && c.a > 0 ? { hex: toHex({ ...c, a: 1 }).slice(1), alpha: c.a } : null;
}

export const styleOf = (el: Element) => el.ownerDocument.defaultView!.getComputedStyle(el);

export const isShown = (el: Element) => {
  const s = styleOf(el);
  return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0;
};

/** Things that only a picture can carry over, together with everything inside them. */
export function wholePicture(el: Element): boolean {
  const s = styleOf(el);
  return (
    ["img", "svg", "video", "canvas", "picture"].includes(el.localName) ||
    el.matches("span:has(> .rp-v), .rp-t") ||
    s.filter !== "none" ||
    s.transform !== "none" ||
    s.clipPath !== "none" ||
    s.mixBlendMode !== "normal" ||
    Number(s.opacity) < 1
  );
}

/** Text the element holds itself, directly or in formatted spans. */
export const hasOwnText = (el: Element): boolean =>
  [...el.childNodes].some(
    (n) =>
      (n.nodeType === 3 && Boolean(n.textContent?.trim())) ||
      (n.nodeType === 1 &&
        (n as Element).matches(
          "[data-rune-run], .rl, .rli, a:not([data-rune-id]), strong, em, span:not([data-rune-id])",
        ) &&
        hasOwnText(n as Element)),
  );

/** The copyright lines of the photos in an element, which a new picture of it would lose. */
function creditOf(el: Element, own: boolean): string {
  const lines = new Set<string>();
  for (const part of own ? [el] : [el, ...el.querySelectorAll("*")]) {
    const files = [
      part.localName === "img" ? part.getAttribute("src") : null,
      ...[...styleOf(part).backgroundImage.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]!),
    ];
    for (const file of files) {
      const data = file?.match(/^data:image\/[\w+-]+;base64,(.+)$/)?.[1];
      const line = data && copyrightOf(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
      if (line) lines.add(line);
    }
  }
  return [...lines].join("; ");
}

export interface Shot {
  png: Uint8Array;
  box: Box;
}

/**
 * A see-through picture of one element as the browser draws it. `own` leaves out what is inside
 * it, for a box whose shadow or pattern is needed while its text stays text.
 */
export async function pictureOf(
  layout: PageLayout,
  el: Element,
  options: { density: number; own?: boolean; pad?: number; signal?: AbortSignal | undefined },
): Promise<Shot | null> {
  const { density, own = false, pad = 0, signal } = options;
  const all = boxOf(el);
  const x = Math.max(0, Math.floor(all.x - pad));
  const y = Math.max(0, Math.floor(all.y - pad));
  const width = Math.min(layout.width, Math.ceil(all.x + all.width + pad)) - x;
  const height = Math.min(layout.height, Math.ceil(all.y + all.height + pad)) - y;
  if (width < 1 || height < 1) return null;
  el.setAttribute("data-xp", "");
  const css = own
    ? `${ONLY_MARKED}[data-xp]{visibility:visible!important;color:transparent!important;text-shadow:none!important}`
    : `${ONLY_MARKED}[data-xp],[data-xp] *{visibility:visible!important}`;
  let svg: string;
  try {
    svg = pageSvg(layout.document, layout.width, layout.height, css);
  } finally {
    el.removeAttribute("data-xp");
  }
  signal?.throwIfAborted();
  const image = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  await image.decode().catch(() => undefined);
  const k = Math.min(density, Math.sqrt(16_000_000 / (width * height)));
  const canvas = new OffscreenCanvas(Math.ceil(width * k), Math.ceil(height * k));
  canvas.getContext("2d")!.drawImage(image, -x * k, -y * k, layout.width * k, layout.height * k);
  const raster = rasterOf(canvas, canvas.width, canvas.height);
  const png = await encode({ kind: "png", raster, options: {} }, signal);
  const credit = creditOf(el, own);
  return {
    png: (credit && stripPicture(png, credit)) || png,
    box: { x, y, width, height },
  };
}
