import { compilePageCss, googleFontsHref } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { ArrowLeft, Maximize, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { setBridge } from "../bridge.ts";
import { run } from "../commands.ts";
import type { Point } from "../geometry/rect.ts";
import { HANDLES, type Handle } from "../geometry/resize.ts";
import { clampZoom, fitZoom, zoomStep } from "../geometry/zoom.ts";
import { isFree, viewArtboard, viewRootId } from "../selection.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { ContextMenu } from "./ContextMenu.tsx";
import { elementRect, layoutBox, nodeElement, visualBox } from "./dom.ts";
import { CanvasEnvContext } from "./env.ts";
import { FRAME_SHELL, upsert } from "./frame.ts";
import type { GestureEnv } from "./gestures.ts";
import { NodeView } from "./NodeView.tsx";
import { NodeStyles } from "./node-styles.ts";
import { Overlay, type SelectionBox } from "./Overlay.tsx";
import { type Axis, Rulers } from "./Rulers.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { useInteractions } from "./use-interactions.ts";

// Appended after the compiled CSS so the page grows with its content inside the iframe.
const CANVAS_OVERRIDES = [
  "html{height:auto}",
  "body{min-height:0;-webkit-user-select:none;user-select:none}",
  "a{cursor:default}",
  "img{-webkit-user-drag:none}",
  "[data-rune-vector]{line-height:0}",
  "[data-rune-editing]{outline:2px solid #3556d8;outline-offset:2px;cursor:text;-webkit-user-select:text;user-select:text}",
  ".rune-placeholder{display:grid;place-items:center;min-height:48px;min-width:48px;height:100%;background:#e9ebef;color:#5b626e;font:12px system-ui,sans-serif;border:1px dashed #b7bcc6}",
].join("");

const NO_GUIDES = { x: [] as number[], y: [] as number[] };
const ZOOM_PADDING = 48;

/** `@font-face` rules for uploaded fonts used by the Design system. */
function fontFaces(dna: RuneDocument["dna"], urls: ReadonlyMap<string, string>): string {
  return Object.values(dna.font)
    .map((font) => {
      const url = font.assetId ? urls.get(font.assetId) : undefined;
      const family = font.family.replace(/["\\\n<>]/g, "");
      return url ? `@font-face{font-family:"${family}";src:url("${url}");font-display:swap}` : "";
    })
    .join("");
}

export function Canvas() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const componentId = useEditor((s) => s.componentId);
  const viewport = useEditor((s) => s.viewport);
  const selection = useEditor((s) => s.selection);
  const selected = useEditor((s) => s.selected);
  const tool = useEditor((s) => s.tool);
  const mode = useEditor((s) => s.mode);
  const view = { doc, componentId, activePageId: pageId };
  const rootId = viewRootId(view);
  const artboard = viewArtboard(view);
  const component = componentId ? doc.components?.[componentId] : undefined;
  const page = doc.pages[pageId];
  const guides = (!component && page?.guides) || NO_GUIDES;

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [frameDoc, setFrameDoc] = useState<Document | null>(null);
  const [measured, setMeasured] = useState(640);
  const [boxes, setBoxes] = useState<SelectionBox[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hover, setHover] = useState<SelectionBox | null>(null);
  const [available, setAvailable] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [guideDraft, setGuideDraft] = useState<typeof NO_GUIDES | null>(null);

  const pageWidth = artboard?.width ?? VIEWPORT_WIDTH[viewport];
  const height = artboard?.height ?? measured;
  const scale =
    zoom === "fit"
      ? fitZoom(available, { w: pageWidth, ...(artboard && { h: artboard.height }) }, ZOOM_PADDING)
      : zoom;

  // Artboards have one size only.
  useEffect(() => {
    if (artboard && viewport !== "desktop") store.getState().setViewport("desktop");
  }, [artboard, viewport, store]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different page or component starts fitted
  useEffect(() => setZoom("fit"), [pageId, componentId]);

  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    // Rescaling can change scrollbars and thus the observed size; defer to avoid a resize loop.
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const { offsetWidth: w, offsetHeight: h } = scroll;
        setAvailable((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      });
    });
    ro.observe(scroll);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // ── frame shell ─────────────────────────────────────────────────────────────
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
      // Base styles first; each node appends its own after them.
      upsert(frameDocument, "style", "rune-css");
      upsert(frameDocument, "style", "rune-canvas");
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

  // ── styles ──────────────────────────────────────────────────────────────────
  const urls = useAssetUrls(doc.assets);
  const pageRoot = doc.nodes[page?.rootId ?? ""];
  // Tokens, reset and body defaults only: node rules are written one element at a time.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these are the only inputs of the base sheet
  const baseCss = useMemo(() => {
    if (!page || !pageRoot) return "";
    try {
      return compilePageCss(
        { ...doc, nodes: { [page.rootId]: { ...pageRoot, children: [] } } },
        pageId,
        { mode: "canvas" },
      );
    } catch (error) {
      console.error("Canvas CSS failed", error);
      return "";
    }
  }, [doc.dna, doc.settings, pageRoot, pageId]);
  const fontsHref = useMemo(() => googleFontsHref(doc.dna), [doc.dna]);
  const faces = useMemo(() => fontFaces(doc.dna, urls), [doc.dna, urls]);
  const sizeCss = artboard
    ? `html,body{width:${artboard.width}px;height:${artboard.height}px;overflow:hidden}body{position:relative}`
    : component
      ? "body{padding:32px}"
      : "";

  // biome-ignore lint/correctness/useExhaustiveDependencies: generation re-runs this after the shell is rewritten
  useLayoutEffect(() => {
    if (!frameDoc) return;
    upsert(frameDoc, "style", "rune-css").textContent = baseCss;
    upsert(frameDoc, "style", "rune-canvas").textContent = CANVAS_OVERRIDES + sizeCss + faces;
    const link = upsert(frameDoc, "link", "rune-fonts");
    link.rel = "stylesheet";
    if (fontsHref) link.href = fontsHref;
    else link.removeAttribute("href");
  }, [frameDoc, generation, baseCss, sizeCss, faces, fontsHref]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a rewritten shell needs a new registry
  const styles = useMemo(
    () => (frameDoc ? new NodeStyles(frameDoc) : null),
    [frameDoc, generation],
  );
  const env = useMemo(() => (styles ? { urls, styles } : null), [urls, styles]);

  // ── measuring ───────────────────────────────────────────────────────────────
  const measure = useRef(() => {});
  measure.current = () => {
    if (!frameDoc) return;
    const state = store.getState();
    if (!artboard) {
      setMeasured(Math.max(480, Math.ceil(frameDoc.body.getBoundingClientRect().height)));
    }
    const boxOf = (id: string): SelectionBox[] => {
      const node = state.doc.nodes[id];
      const el = node && nodeElement(frameDoc, id);
      return el ? [{ id, tag: node.name ?? node.type, ...visualBox(el) }] : [];
    };
    setBoxes(state.selected.flatMap(boxOf));
    setHover(hoverId && !state.selected.includes(hoverId) ? (boxOf(hoverId)[0] ?? null) : null);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever content or layout inputs change
  useLayoutEffect(
    () => measure.current(),
    [doc, selected, hoverId, viewport, frameDoc, baseCss, faces, urls, componentId, pageId, scale],
  );

  useEffect(() => {
    if (!frameDoc) return;
    // Measuring resizes the iframe, which would re-trigger the observer in the same frame
    // ("ResizeObserver loop completed…"); defer to the next animation frame instead.
    let raf = 0;
    const later = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => measure.current());
    };
    const ro = new ResizeObserver(later);
    ro.observe(frameDoc.body);
    const fonts = frameDoc.fonts;
    fonts?.addEventListener("loadingdone", later);
    // Images settle their size after they load.
    frameDoc.addEventListener("load", later, true);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      fonts?.removeEventListener("loadingdone", later);
      frameDoc.removeEventListener("load", later, true);
    };
  }, [frameDoc]);

  // ── zoom ────────────────────────────────────────────────────────────────────
  const anchor = useRef<{ point: Point; client: Point } | null>(null);
  const zoomAt = useCallback(
    (next: number | "fit", client?: Point) => {
      const rect = boxRef.current?.getBoundingClientRect();
      const scroll = scrollRef.current?.getBoundingClientRect();
      if (next !== "fit" && rect && scroll) {
        const at = client ?? { x: scroll.x + scroll.width / 2, y: scroll.y + scroll.height / 2 };
        anchor.current = {
          point: { x: (at.x - rect.left) / scale, y: (at.y - rect.top) / scale },
          client: at,
        };
      }
      setZoom(next === "fit" ? "fit" : clampZoom(next));
    },
    [scale],
  );
  useLayoutEffect(() => {
    const a = anchor.current;
    const rect = boxRef.current?.getBoundingClientRect();
    if (!a || !rect || !scrollRef.current) return;
    anchor.current = null;
    scrollRef.current.scrollLeft += rect.left + a.point.x * scale - a.client.x;
    scrollRef.current.scrollTop += rect.top + a.point.y * scale - a.client.y;
  }, [scale]);

  const zoomKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === "0") zoomAt("fit");
    else if (mod && e.key === "1") zoomAt(1);
    else if (mod && (e.key === "=" || e.key === "+")) zoomAt(zoomStep(scale, 1));
    else if (mod && e.key === "-") zoomAt(zoomStep(scale, -1));
    else return false;
    return true;
  };

  // ── interactions ────────────────────────────────────────────────────────────
  const gestureEnv = (): GestureEnv | null =>
    frameDoc
      ? {
          store,
          frame: frameDoc,
          pageRect: () => ({ x: 0, y: 0, w: pageWidth, h: height }),
          snapDistance: () => 6 / scale,
        }
      : null;
  const ui = useInteractions({
    frame: frameDoc,
    generation,
    iframeRef,
    scrollRef,
    scale,
    env: gestureEnv,
    measure: () => measure.current(),
    setHover: setHoverId,
    openMenu: setMenu,
    report: setErrors,
    zoomKey,
    zoomWheel: (deltaY, client) => zoomAt(scale * Math.exp(-deltaY * 0.0015), client),
  });

  useEffect(() => {
    if (!frameDoc) return;
    return setBridge(store, {
      rect: (id) => {
        const el = nodeElement(frameDoc, id);
        return el ? elementRect(el) : null;
      },
      box: (id) => {
        const el = nodeElement(frameDoc, id);
        return el ? layoutBox(el) : null;
      },
      pageRect: () => ({ x: 0, y: 0, w: pageWidth, h: height }),
      viewCentre: () => {
        const rect = iframeRef.current!.getBoundingClientRect();
        const scroll = scrollRef.current!.getBoundingClientRect();
        // Middle of the part of the page that is on screen.
        const mid = (from: number, to: number, origin: number) =>
          ((Math.max(from, origin) + to) / 2 - origin) / scale;
        return {
          x: mid(scroll.left, Math.min(scroll.right, rect.right), rect.left),
          y: mid(scroll.top, Math.min(scroll.bottom, rect.bottom), rect.top),
        };
      },
    });
  }, [store, frameDoc, pageWidth, height, scale]);

  // ── guides ──────────────────────────────────────────────────────────────────
  const writeGuides = (next: typeof NO_GUIDES) =>
    run(
      store,
      [
        {
          type: "page.update",
          params: { pageId, guides: next.x.length || next.y.length ? next : null },
        },
      ],
      "Guides",
    );
  /** Drags a new guide (`index` null) or an existing one; releasing outside the page removes it. */
  const dragGuide = (axis: Axis, index: number | null, e: React.PointerEvent) => {
    if (e.button !== 0 || !wrapRef.current) return;
    e.preventDefault();
    const limit = axis === "x" ? pageWidth : height;
    const rest = { x: [...guides.x], y: [...guides.y] };
    if (index !== null) rest[axis].splice(index, 1);
    const at = (p: Point) => Math.round(axis === "x" ? p.x : p.y);
    const withValue = (v: number) =>
      v >= 0 && v <= limit ? { ...rest, [axis]: [...rest[axis], v] } : rest;
    ui.follow(wrapRef.current, e.nativeEvent, () => ({
      move(p) {
        setGuideDraft(withValue(at(p)));
        return { lines: { x: [], y: [] } };
      },
      end(p) {
        setGuideDraft(null);
        writeGuides(withValue(at(p)));
      },
      cancel: () => setGuideDraft(null),
    }));
    wrapRef.current.setPointerCapture(e.pointerId);
  };
  const guideKey = (axis: Axis, index: number, e: React.KeyboardEvent) => {
    const step = (e.shiftKey ? 10 : 1) * (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1);
    const move =
      axis === "x"
        ? e.key === "ArrowLeft" || e.key === "ArrowRight"
        : e.key === "ArrowUp" || e.key === "ArrowDown";
    const remove = e.key === "Delete" || e.key === "Backspace";
    if (!move && !remove) return;
    e.preventDefault();
    e.stopPropagation();
    const list = [...guides[axis]];
    if (remove) list.splice(index, 1);
    else list[index] = list[index]! + step;
    writeGuides({ ...guides, [axis]: list });
  };

  // ── handles ─────────────────────────────────────────────────────────────────
  const single = selected.length === 1 && selection ? doc.nodes[selection] : undefined;
  const isRootSection = single?.type === "section" && single.parentId === rootId;
  let handles: readonly Handle[] = [];
  if (single && single.parentId !== null && single.type !== "instance") {
    if (isRootSection) handles = artboard ? [] : ["s"];
    else handles = isFree(single) ? HANDLES : ["e", "s", "se"];
  }
  const rotatable = Boolean(single && single.parentId !== null && !isRootSection);
  const showRulers = !component && (Boolean(artboard) || mode === "advanced");

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: file drop target; upload buttons are the keyboard route
    <div
      className="canvas-wrap"
      data-testid="canvas"
      ref={wrapRef}
      data-rulers={showRulers ? "" : undefined}
      data-pan={ui.panning ? "" : undefined}
      data-tool={tool === "select" ? undefined : tool}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void ui.dropFiles([...e.dataTransfer.files], null);
      }}
    >
      {component ? (
        <div className="canvas-banner">
          <Button onPress={() => store.getState().editComponent(null)}>
            <ArrowLeft size={14} aria-hidden /> Done
          </Button>
          <span>
            Editing component <strong>{component.name}</strong>. Changes apply to every instance.
          </span>
        </div>
      ) : null}
      <div className="canvas-body">
        <Toolbar />
        <div className="canvas-area">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: clicking the backdrop clears the selection */}
          <div
            className="canvas-scroll"
            ref={scrollRef}
            onPointerDown={(e) => {
              if (e.button === 1 || ui.space.current) {
                e.preventDefault();
                return ui.pan(e.currentTarget, e.nativeEvent);
              }
              const target = e.target as HTMLElement;
              if (target === e.currentTarget || target.classList.contains("canvas-stage")) {
                store.getState().select(null);
              }
            }}
          >
            <div className="canvas-stage">
              <div
                className="canvas-fit"
                style={{ width: pageWidth * scale, height: height * scale }}
              >
                <div
                  ref={boxRef}
                  className="canvas-frame-box"
                  data-artboard={artboard ? "" : undefined}
                  style={{
                    width: pageWidth,
                    height,
                    transform: scale === 1 ? undefined : `scale(${scale})`,
                  }}
                >
                  <iframe
                    ref={attachFrame}
                    title="Page preview"
                    className="canvas-frame"
                    style={{ height }}
                  />
                  <Overlay
                    scale={scale}
                    hover={hover}
                    boxes={boxes}
                    handles={handles}
                    rotatable={rotatable}
                    preview={ui.preview}
                    guides={guideDraft ?? guides}
                    page={{ w: pageWidth, h: height }}
                    onHandle={(h, e) =>
                      selection && ui.startHandle(e, h, selection, wrapRef.current!)
                    }
                    onRotate={(e) =>
                      selection && ui.startHandle(e, "rotate", selection, wrapRef.current!)
                    }
                    onGuideDrag={dragGuide}
                    onGuideKey={guideKey}
                  />
                </div>
              </div>
            </div>
          </div>
          {showRulers ? (
            <Rulers
              scroll={scrollRef.current}
              page={boxRef.current}
              scale={scale}
              onDragGuide={(axis, e) => dragGuide(axis, null, e)}
              onAddGuide={(axis) =>
                writeGuides({
                  ...guides,
                  [axis]: [...guides[axis], Math.round((axis === "x" ? pageWidth : height) / 2)],
                })
              }
              onClearGuides={() => writeGuides(NO_GUIDES)}
            />
          ) : null}
          <div className="canvas-zoom">
            <IconButton icon={Minus} label="Zoom out" onPress={() => zoomAt(zoomStep(scale, -1))} />
            <Button variant="ghost" aria-label="Zoom to 100%" onPress={() => zoomAt(1)}>
              <span aria-live="polite">{Math.round(scale * 100)}%</span>
            </Button>
            <IconButton icon={Plus} label="Zoom in" onPress={() => zoomAt(zoomStep(scale, 1))} />
            <IconButton
              icon={Maximize}
              label="Zoom to fit"
              shortcut="Ctrl+0"
              onPress={() => zoomAt("fit")}
            />
            <span className="canvas-size">
              {pageWidth}
              {artboard ? ` × ${artboard.height}` : ""}px
            </span>
          </div>
          {errors.length > 0 ? (
            <div className="canvas-notice" role="alert">
              <ul>
                {errors.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
              <Button onPress={() => setErrors([])}>Dismiss</Button>
            </div>
          ) : null}
        </div>
      </div>
      <ContextMenu at={menu} onClose={() => setMenu(null)} />
      {frameDoc && env
        ? createPortal(
            <CanvasEnvContext.Provider value={env}>
              <NodeView key={`${generation}:${rootId}`} id={rootId} />
            </CanvasEnvContext.Provider>,
            frameDoc.body,
          )
        : null}
    </div>
  );
}
