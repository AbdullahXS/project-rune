import { compilePageCss, googleFontsHref } from "@rune/compiler";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { handleEditorKey } from "../shortcuts.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { beginInlineEdit, editableText, type InlineEditHandle } from "./inline-edit.ts";
import { RenderNode } from "./render.tsx";

// No sandbox attribute: a no-scripts sandbox also blocks the editor's own listeners that React
// attaches to the portal container. Instead the frame document forbids every script via CSP, so
// nothing in page content can execute, while the parent (same origin) still drives it.
const FRAME_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com data:",
  "img-src https: data: blob:",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");
const FRAME_SHELL = `<!doctype html><html data-rune-shell="1"><head><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"></head><body></body></html>`;
/** Space kept around the page inside the canvas area when scaling to fit. */
const STAGE_PADDING = 48;
// Appended after the compiled CSS so the page grows with its content inside the iframe.
const CANVAS_OVERRIDES =
  "html{height:auto}body{min-height:0}a{cursor:default}[data-rune-editing]{outline:2px solid #3556d8;outline-offset:2px;cursor:text;-webkit-user-select:text;user-select:text}";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
}

function upsert<K extends "style" | "link">(doc: Document, tag: K, id: string) {
  let el = doc.getElementById(id) as HTMLElementTagNameMap[K] | null;
  if (!el) {
    el = doc.createElement(tag);
    el.id = id;
    doc.head.append(el);
  }
  return el;
}

export function Canvas() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const viewport = useEditor((s) => s.viewport);
  const selection = useEditor((s) => s.selection);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [frameDoc, setFrameDoc] = useState<Document | null>(null);
  const [height, setHeight] = useState(640);
  const [box, setBox] = useState<Box | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hoverBox, setHoverBox] = useState<Box | null>(null);
  const editRef = useRef<InlineEditHandle | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const pageWidth = VIEWPORT_WIDTH[viewport];
  // Scale the page down (never up) so the chosen viewport fits the canvas area.
  const scale = available > 0 ? Math.min(1, (available - STAGE_PADDING) / pageWidth) : 1;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(([entry]) => setAvailable(entry?.contentRect.width ?? 0));
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  const css = useMemo(() => {
    try {
      return compilePageCss(doc, pageId, { mode: "canvas" });
    } catch (error) {
      console.error("Canvas CSS failed", error);
      return "";
    }
  }, [doc, pageId]);
  const fontsHref = useMemo(() => googleFontsHref(doc.dna), [doc.dna]);

  // The iframe has no src, so its initial about:blank document is same-origin and available
  // synchronously. We write our shell into it (marked so it is never rewritten), and re-write it
  // if the browser ever replaces the document (e.g. the frame reloads after a DOM move).
  // `generation` changes whenever a fresh shell is written so the style/listener effects re-run.
  const [generation, setGeneration] = useState(0);
  const ensureShell = useCallback((frame: HTMLIFrameElement) => {
    const frameDocument = frame.contentDocument;
    if (!frameDocument) return;
    if (frameDocument.documentElement?.dataset.runeShell !== "1") {
      frameDocument.open();
      frameDocument.write(FRAME_SHELL);
      frameDocument.close();
      setGeneration((g) => g + 1);
    }
    setFrameDoc(frameDocument);
  }, []);
  const attachFrame = useCallback(
    (frame: HTMLIFrameElement | null) => {
      iframeRef.current = frame;
      if (!frame) return;
      ensureShell(frame);
      const onLoad = () => ensureShell(frame);
      frame.addEventListener("load", onLoad);
      return () => frame.removeEventListener("load", onLoad);
    },
    [ensureShell],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation re-runs this after the shell is rewritten
  useEffect(() => {
    if (!frameDoc) return;
    upsert(frameDoc, "style", "rune-css").textContent = css;
    upsert(frameDoc, "style", "rune-canvas").textContent = CANVAS_OVERRIDES;
    const link = upsert(frameDoc, "link", "rune-fonts");
    link.rel = "stylesheet";
    if (fontsHref) link.href = fontsHref;
    else link.removeAttribute("href");
  }, [frameDoc, generation, css, fontsHref]);

  // Click selects the nearest node; links never navigate inside the canvas. Double-click on a
  // text-bearing node edits it in place; hovering outlines the node under the pointer.
  // biome-ignore lint/correctness/useExhaustiveDependencies: generation re-runs this after the shell is rewritten
  useEffect(() => {
    if (!frameDoc) return;
    const nodeEl = (target: EventTarget | null) =>
      (target as Element | null)?.closest?.<HTMLElement>("[data-rune-id]") ?? null;
    const onClick = (e: MouseEvent) => {
      // Clicks inside the element being edited belong to the caret, not to selection.
      if (editRef.current && (e.target as Element | null)?.closest?.("[data-rune-editing]")) return;
      e.preventDefault();
      store.getState().select(nodeEl(e.target)?.getAttribute("data-rune-id") ?? null);
    };
    const onDblClick = (e: MouseEvent) => {
      if (editRef.current) return;
      const el = nodeEl(e.target);
      const id = el?.getAttribute("data-rune-id");
      const node = id ? store.getState().doc.nodes[id] : undefined;
      if (!el || !id || !node || !editableText(node)) return;
      e.preventDefault();
      store.getState().select(id);
      setHoverId(null);
      editRef.current = beginInlineEdit({
        el,
        type: node.type,
        onCommit(text) {
          const current = store.getState().doc.nodes[id];
          const info = current && editableText(current);
          if (!info || text === info.value) return;
          store
            .getState()
            .dispatch(
              [{ type: "node.updateProps", params: { nodeId: id, props: { [info.key]: text } } }],
              { label: "Edit text", coalesceKey: `text:${id}` },
            );
        },
        onEnd() {
          editRef.current = null;
        },
      });
    };
    const onMove = (e: PointerEvent) => {
      if (editRef.current) return;
      const id = nodeEl(e.target)?.getAttribute("data-rune-id") ?? null;
      setHoverId((prev) => (prev === id ? prev : id));
    };
    const onOut = (e: MouseEvent) => {
      if (!e.relatedTarget) setHoverId(null);
    };
    const onKey = (e: KeyboardEvent) => void handleEditorKey(store, e);
    const onSubmit = (e: Event) => e.preventDefault();
    frameDoc.addEventListener("click", onClick, true);
    frameDoc.addEventListener("dblclick", onDblClick, true);
    frameDoc.addEventListener("pointermove", onMove);
    frameDoc.addEventListener("mouseout", onOut);
    frameDoc.addEventListener("keydown", onKey);
    frameDoc.addEventListener("submit", onSubmit, true);
    return () => {
      editRef.current?.end(false);
      frameDoc.removeEventListener("click", onClick, true);
      frameDoc.removeEventListener("dblclick", onDblClick, true);
      frameDoc.removeEventListener("pointermove", onMove);
      frameDoc.removeEventListener("mouseout", onOut);
      frameDoc.removeEventListener("keydown", onKey);
      frameDoc.removeEventListener("submit", onSubmit, true);
    };
  }, [frameDoc, generation, store]);

  const measure = useRef(() => {});
  measure.current = () => {
    if (!frameDoc) return;
    setHeight(Math.max(480, Math.ceil(frameDoc.body.getBoundingClientRect().height)));
    const node = selection ? doc.nodes[selection] : undefined;
    const el = selection ? frameDoc.querySelector(`[data-rune-id="${selection}"]`) : null;
    const hoverEl =
      hoverId && hoverId !== selection
        ? frameDoc.querySelector(`[data-rune-id="${hoverId}"]`)
        : null;
    const hoverNode = hoverId ? doc.nodes[hoverId] : undefined;
    if (hoverEl && hoverNode) {
      const h = hoverEl.getBoundingClientRect();
      setHoverBox({ x: h.left, y: h.top, w: h.width, h: h.height, tag: hoverNode.type });
    } else setHoverBox(null);
    if (!el || !node) return setBox(null);
    const r = el.getBoundingClientRect();
    setBox({ x: r.left, y: r.top, w: r.width, h: r.height, tag: node.name ?? node.type });
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever content or layout inputs change
  useLayoutEffect(() => measure.current(), [doc, selection, hoverId, viewport, frameDoc, css]);

  useEffect(() => {
    if (!frameDoc) return;
    const ro = new ResizeObserver(() => measure.current());
    ro.observe(frameDoc.body);
    const fonts = frameDoc.fonts;
    const onFonts = () => measure.current();
    fonts?.addEventListener("loadingdone", onFonts);
    return () => {
      ro.disconnect();
      fonts?.removeEventListener("loadingdone", onFonts);
    };
  }, [frameDoc]);

  return (
    <div className="canvas-wrap" data-testid="canvas" ref={wrapRef}>
      <div className="canvas-scroll">
        <div className="canvas-stage">
          <div className="canvas-fit" style={{ width: pageWidth * scale, height: height * scale }}>
            <div
              className="canvas-frame-box"
              style={{
                width: pageWidth,
                maxWidth: "none",
                transform: scale < 1 ? `scale(${scale})` : undefined,
                transformOrigin: "0 0",
              }}
            >
              <iframe
                ref={attachFrame}
                title="Page preview"
                className="canvas-frame"
                style={{ height }}
              />
              {hoverBox ? (
                <div
                  className="hover-box"
                  aria-hidden
                  style={{
                    left: hoverBox.x,
                    top: hoverBox.y,
                    width: hoverBox.w,
                    height: hoverBox.h,
                  }}
                />
              ) : null}
              {box ? (
                <div
                  className="sel-box"
                  style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
                >
                  <span
                    className="sel-tag"
                    style={
                      scale < 1
                        ? { transform: `scale(${1 / scale})`, transformOrigin: "0 100%" }
                        : undefined
                    }
                  >
                    {box.tag}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <div className="canvas-zoom" aria-live="polite">
        {pageWidth}px · {Math.round(scale * 100)}%
      </div>
      {frameDoc
        ? createPortal(<RenderNode doc={doc} id={doc.pages[pageId]?.rootId ?? ""} />, frameDoc.body)
        : null}
    </div>
  );
}
