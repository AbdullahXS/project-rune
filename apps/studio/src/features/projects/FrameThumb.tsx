import type { RuneDocument } from "@rune/document";
import { useEffect, useMemo, useState } from "react";
import { usePictureUrls } from "../../create/pictures.ts";
import { reportError } from "../../engine/errors.ts";
import { frameHtml, frameSize } from "./doc-html.ts";
import { useSeen } from "./use-seen.ts";

/**
 * A page scaled to fit its box, rendered by the real compiler into a sandboxed frame.
 * The box takes its size from CSS; the page is centred inside it.
 */
export function FrameThumb({
  doc,
  pageId,
  assetUrl: given,
  className = "",
  title = "Preview",
}: {
  doc: RuneDocument;
  pageId: string;
  assetUrl?: ((assetId: string) => string | undefined) | undefined;
  className?: string;
  title?: string;
}) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const [box, setBox] = useState({ width: 0, height: 0 });
  const bundled = usePictureUrls(doc, seen && !given);
  const assetUrl = given ?? bundled;
  const size = frameSize(doc, pageId);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setBox({ width: el.clientWidth, height: el.clientHeight });
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const rect = entry?.contentRect;
      if (rect) setBox({ width: rect.width, height: rect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  const html = useMemo(() => {
    if (!seen) return "";
    try {
      return frameHtml(doc, pageId, assetUrl);
    } catch (error) {
      reportError(error, "preview");
      return "";
    }
  }, [seen, doc, pageId, assetUrl]);
  const scale = Math.min(box.width / size.width, box.height / size.height) || 0.1;
  return (
    <span ref={ref} className={`thumb ${className}`} aria-hidden>
      {html ? (
        <span
          className="thumb-page"
          style={{ width: size.width * scale, height: size.height * scale }}
        >
          <iframe
            title={title}
            tabIndex={-1}
            // No scripts, ever. Same origin so that the Windows app can answer with its own fonts.
            sandbox="allow-same-origin"
            srcDoc={html}
            className="thumb-frame"
            style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
          />
        </span>
      ) : null}
    </span>
  );
}
