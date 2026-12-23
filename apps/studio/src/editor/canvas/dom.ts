/** DOM measurements inside the canvas frame. Page pixels: the frame never scrolls itself. */
import type { LayoutBox } from "../bridge.ts";
import type { Rect } from "../geometry/rect.ts";

export const nodeElement = (doc: Document, id: string) =>
  doc.querySelector<HTMLElement>(`[data-rune-id="${CSS.escape(id)}"]`);

export function elementRect(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export function layoutBox(el: HTMLElement): LayoutBox {
  const style = el.ownerDocument.defaultView!.getComputedStyle(el);
  return {
    left: el.offsetLeft - (Number.parseFloat(style.marginLeft) || 0),
    top: el.offsetTop - (Number.parseFloat(style.marginTop) || 0),
    width: el.offsetWidth,
    height: el.offsetHeight,
  };
}

export interface Box extends Rect {
  /** Degrees; the box is drawn unrotated around its centre, then turned. */
  rotate: number;
}

/** `overturned`: mirrored both ways, which looks like half a turn. */
export function visualBox(el: HTMLElement, overturned = false): Box {
  const rect = elementRect(el);
  const transform = el.ownerDocument.defaultView!.getComputedStyle(el).transform;
  const m = transform && transform !== "none" ? /^matrix\(([^)]+)\)$/.exec(transform) : null;
  if (!m) return { ...rect, rotate: 0 };
  const [a = 1, b = 0, c = 0, d = 1] = m[1]!.split(",").map(Number);
  let rotate = (Math.atan2(b, a) * 180) / Math.PI;
  // Mirroring turns the axes round but not the outline.
  if (overturned || (a * d - b * c < 0 && Math.abs(rotate) > 90)) {
    rotate += rotate > 0 ? -180 : 180;
  }
  if (Math.abs(rotate) < 0.01) return { ...rect, rotate: 0 };
  const w = el.offsetWidth * Math.hypot(a, b);
  const h = el.offsetHeight * Math.hypot(c, d);
  return { x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h, rotate };
}

/** Every element by node id: one walk instead of a search per node. */
export function nodeIndex(doc: Document): Map<string, HTMLElement> {
  const out = new Map<string, HTMLElement>();
  for (const el of doc.querySelectorAll<HTMLElement>("[data-rune-id]")) {
    out.set(el.getAttribute("data-rune-id")!, el);
  }
  return out;
}
