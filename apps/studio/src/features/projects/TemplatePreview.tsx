import { compilePageCss, googleFontsHref } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FRAME_SHELL, upsert } from "../../editor/canvas/frame.ts";
import { RenderNode } from "../../editor/canvas/render.tsx";

/** Desktop page size the miniature is rendered at before being scaled down to the card. */
const PAGE_WIDTH = 1280;
const PAGE_HEIGHT = 800;
const OVERRIDES = "html{height:auto}body{min-height:0}a{cursor:default}";

/**
 * A non-interactive miniature of a document's first page: the real compiler and renderer inside a
 * scripts-forbidden iframe (same shell and CSP as the editor canvas), scaled to the card width.
 * Nothing is built until the card scrolls into view.
 */
export function TemplatePreview({ doc }: { doc: RuneDocument }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    setWidth(box.clientWidth);
    // Without observers (very old browsers, jsdom) fall back to rendering immediately.
    if (typeof IntersectionObserver === "undefined") return setVisible(true);
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setVisible(true);
        io.disconnect();
      }
    });
    io.observe(box);
    const ro =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    ro?.observe(box);
    return () => {
      io.disconnect();
      ro?.disconnect();
    };
  }, []);

  const scale = width > 0 ? width / PAGE_WIDTH : 0.25;
  return (
    <div
      ref={boxRef}
      className="template-preview"
      aria-hidden
      style={{ aspectRatio: `${PAGE_WIDTH} / ${PAGE_HEIGHT}` }}
    >
      {visible ? <PreviewFrame doc={doc} scale={scale} /> : null}
    </div>
  );
}

function PreviewFrame({ doc, scale }: { doc: RuneDocument; scale: number }) {
  const pageId = doc.pageOrder[0] ?? "";
  const [frameDoc, setFrameDoc] = useState<Document | null>(null);
  const css = useMemo(() => {
    try {
      return compilePageCss(doc, pageId, { mode: "canvas" });
    } catch (error) {
      console.error("Template preview CSS failed", error);
      return "";
    }
  }, [doc, pageId]);
  const fontsHref = useMemo(() => googleFontsHref(doc.dna), [doc.dna]);

  const attach = (frame: HTMLIFrameElement | null) => {
    const d = frame?.contentDocument;
    if (!frame || !d) return;
    if (d.documentElement?.dataset.runeShell !== "1") {
      d.open();
      d.write(FRAME_SHELL);
      d.close();
    }
    setFrameDoc(d);
  };

  useEffect(() => {
    if (!frameDoc) return;
    upsert(frameDoc, "style", "rune-css").textContent = css;
    upsert(frameDoc, "style", "rune-canvas").textContent = OVERRIDES;
    const link = upsert(frameDoc, "link", "rune-fonts");
    link.rel = "stylesheet";
    if (fontsHref) link.href = fontsHref;
  }, [frameDoc, css, fontsHref]);

  return (
    <>
      <iframe
        ref={attach}
        title="Template preview"
        tabIndex={-1}
        className="template-preview-frame"
        style={{ width: PAGE_WIDTH, height: PAGE_HEIGHT, transform: `scale(${scale})` }}
      />
      {frameDoc
        ? createPortal(<RenderNode doc={doc} id={doc.pages[pageId]?.rootId ?? ""} />, frameDoc.body)
        : null}
    </>
  );
}
