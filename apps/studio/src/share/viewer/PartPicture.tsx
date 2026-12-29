/** One part of a page, as it looked in one round: the page itself, moved so that the part shows. */
import { useMemo, useRef, useState } from "react";
import type { Design, DesignPage } from "./pages.ts";
import "./viewer.css";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The piece of the page to show: the part with some of what is around it, in the shape of the
 * frame, and never beyond the page where that can be avoided.
 */
export function cropAround(part: Box, page: { width: number; height: number }, shape: number): Box {
  const air = Math.max(24, Math.min(part.width, part.height) * 0.5);
  let width = Math.min(page.width, part.width + 2 * air);
  let height = Math.min(page.height, part.height + 2 * air);
  // A small word alone says little about where it is.
  width = Math.max(width, Math.min(page.width, page.width * 0.35));
  if (width / height > shape) height = width / shape;
  else width = height * shape;
  const keep = (at: number, size: number, whole: number) =>
    size >= whole ? (whole - size) / 2 : Math.min(whole - size, Math.max(0, at));
  return {
    x: keep(part.x + part.width / 2 - width / 2, width, page.width),
    y: keep(part.y + part.height / 2 - height / 2, height, page.height),
    width,
    height,
  };
}

const SHAPE = 16 / 10;

export function PartPicture({
  design,
  page,
  nodeId,
  at,
  caption,
}: {
  design: Design;
  page: DesignPage;
  /** Without an element, or when it is not in this round, the place is shown. */
  nodeId: string | null;
  /** Percent of the page. */
  at: { x: number; y: number } | null;
  caption: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const [crop, setCrop] = useState<{ box: Box; height: number; mark: Box | null } | null>(null);
  const html = useMemo(() => design.html(page.id), [design, page.id]);
  const measure = () => {
    const inside = frame.current?.contentDocument;
    if (!inside) return;
    const height = page.fixed ? page.height : Math.max(200, inside.body.scrollHeight);
    const whole = { width: page.width, height };
    const hit = nodeId
      ? inside.querySelector(`[data-rune-id="${CSS.escape(nodeId)}"]`)?.getBoundingClientRect()
      : undefined;
    const mark = hit?.width
      ? { x: hit.left, y: hit.top, width: hit.width, height: hit.height }
      : null;
    const spot = at ?? { x: 50, y: 50 };
    const part = mark ?? {
      x: (spot.x / 100) * page.width,
      y: (spot.y / 100) * height,
      width: 1,
      height: 1,
    };
    setCrop({ box: cropAround(part, whole, SHAPE), height, mark });
  };
  const wide = holder.current?.clientWidth || 320;
  const scale = crop ? wide / crop.box.width : 0;
  return (
    <figure className="pp">
      <div className="pp-frame" ref={holder} style={{ aspectRatio: `${SHAPE}` }}>
        <iframe
          ref={frame}
          title={caption}
          tabIndex={-1}
          // Same origin so that the part can be measured; scripts stay off.
          sandbox="allow-same-origin"
          srcDoc={html}
          onLoad={measure}
          style={{
            width: page.width,
            height: crop?.height ?? page.height,
            opacity: crop ? 1 : 0,
            transform: crop
              ? `scale(${scale}) translate(${-crop.box.x}px, ${-crop.box.y}px)`
              : undefined,
          }}
        />
      </div>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
