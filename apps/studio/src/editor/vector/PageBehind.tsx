/**
 * The page around the drawing, so that a shape is edited where it stands. A still picture of the
 * page from the real compiler; the drawing itself is hidden in it because the editor draws it.
 */
import type { VectorAsset } from "@rune/document";
import type { Rect } from "@rune/graphics";
import { useMemo, useRef, useState } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { frameHtml, frameSize } from "../../features/projects/doc-html.ts";
import { useEditor } from "../store-context.tsx";
import { placementOf } from "./frame.ts";

export interface Placed {
  /** Size of the element on the page, in pixels. */
  width: number;
  height: number;
  /** Its corner on the page. */
  x: number;
  y: number;
  /** Everything else on the page, to snap to. */
  others: Rect[];
}

/** Page pixels per artwork unit, and the artwork coordinates of the page's corner. */
export function pageFrame(asset: VectorAsset, placed: Placed) {
  const { scale, x, y } = placementOf(asset, placed.width, placed.height);
  return {
    scale,
    x: asset.viewBox[0] - (placed.x + x) / scale,
    y: asset.viewBox[1] - (placed.y + y) / scale,
  };
}

export function PageBehind({
  nodeId,
  frame,
  camera,
  onPlaced,
}: {
  nodeId: string;
  /** Null until the element has been found. */
  frame: { scale: number; x: number; y: number } | null;
  camera: { x: number; y: number; zoom: number };
  onPlaced: (placed: Placed) => void;
}) {
  const now = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  // The page as it was when the shape was opened: it does not change behind the drawing.
  const [doc] = useState(now);
  const urls = useAssetUrls(doc.assets);
  const [height, setHeight] = useState(0);
  const ref = useRef<HTMLIFrameElement>(null);
  const html = useMemo(() => frameHtml(doc, pageId, (id) => urls.get(id)), [doc, pageId, urls]);
  const { width } = frameSize(doc, pageId);

  const measure = () => {
    const page = ref.current?.contentDocument;
    const node = page?.querySelector<HTMLElement>(`.r-${CSS.escape(nodeId)}`);
    if (!page || !node) return;
    const own =
      node.tagName === "BUTTON" || node.tagName === "A" ? node.querySelector(".rb") : node;
    const el = (own ?? node) as HTMLElement;
    el.style.visibility = "hidden";
    // What is on the page steps back; its ground keeps its colour, in the dark theme too.
    for (const child of page.body.children) (child as HTMLElement).style.opacity = "0.45";
    setHeight(page.documentElement.scrollHeight);
    const r = el.getBoundingClientRect();
    const size = { width: el.offsetWidth || r.width, height: el.offsetHeight || r.height };
    onPlaced({
      ...size,
      // A turned element is edited upright, around the same middle.
      x: r.x + (r.width - size.width) / 2,
      y: r.y + (r.height - size.height) / 2,
      others: [...page.body.querySelectorAll('[class*="r-n"]')]
        .filter((other) => !other.contains(el) && !el.contains(other))
        .slice(0, 200)
        .map((other) => {
          const { x, y, width: w, height: h } = other.getBoundingClientRect();
          return { x, y, width: w, height: h };
        })
        .filter((o) => o.width > 0 && o.height > 0),
    });
  };

  const k = frame ? camera.zoom / frame.scale : 1;
  return (
    <iframe
      ref={ref}
      title="Page behind the drawing"
      aria-hidden
      tabIndex={-1}
      // No scripts, ever.
      sandbox="allow-same-origin"
      srcDoc={html}
      onLoad={measure}
      className="ve-page"
      style={{
        width,
        height: height || 800,
        // Far into a small icon the page is only a blur, and costly to draw.
        visibility: frame && height && k < 12 ? "visible" : "hidden",
        transform: frame
          ? `translate(${(frame.x - camera.x) * camera.zoom}px, ${(frame.y - camera.y) * camera.zoom}px) scale(${k})`
          : undefined,
      }}
    />
  );
}
