import type { RuneDocument } from "@rune/document";
import { useMemo, useRef, useState } from "react";
import { frameHtml, frameSize } from "../../features/projects/doc-html.ts";
import { useSeen } from "../../features/projects/use-seen.ts";

/** How much of what is around the element stays in view. */
const AROUND = 1.25;

/** One element where it stands on its page, drawn by the real compiler. */
export function PlaceThumb({
  doc,
  pageId,
  nodeId,
  assetUrl,
}: {
  doc: RuneDocument;
  pageId: string;
  nodeId: string;
  assetUrl: (assetId: string) => string | undefined;
}) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const frame = useRef<HTMLIFrameElement>(null);
  const [view, setView] = useState("scale(0.1)");
  const size = frameSize(doc, pageId);
  const html = useMemo(
    () => (seen ? frameHtml(doc, pageId, assetUrl, true) : ""),
    [seen, doc, pageId, assetUrl],
  );
  const aim = () => {
    const inside = frame.current?.contentDocument;
    const el = inside?.querySelector(`[data-rune-id="${CSS.escape(nodeId)}"]`);
    const host = ref.current;
    if (!inside || !el || !frame.current || !host) return;
    const { clientWidth: width, clientHeight: height } = host;
    // Tall enough for the whole page, so that an element far down is laid out and in reach.
    frame.current.style.height = `${Math.max(size.height, inside.documentElement.scrollHeight)}px`;
    const box = el.getBoundingClientRect();
    const scale = Math.min(
      1,
      width / Math.max(1, box.width * AROUND),
      height / Math.max(1, box.height * AROUND),
    );
    const x = width / 2 - (box.left + box.width / 2) * scale;
    const y = height / 2 - (box.top + box.height / 2) * scale;
    setView(`translate(${x}px, ${y}px) scale(${scale})`);
  };
  return (
    <span ref={ref} className="uses-thumb" aria-hidden>
      {html ? (
        <iframe
          ref={frame}
          title="Preview"
          tabIndex={-1}
          // No scripts, ever. Same origin so that the element can be found and measured.
          sandbox="allow-same-origin"
          srcDoc={html}
          onLoad={aim}
          style={{ width: size.width, height: size.height, transform: view }}
        />
      ) : null}
    </span>
  );
}
