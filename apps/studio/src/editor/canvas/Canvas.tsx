/**
 * The canvas: every frame of the project on one pan-and-zoom surface (or one page at a time).
 * Panning is native scrolling; zoom scales the surface. Frames on screen are live iframes, so any
 * element in any of them can be edited directly; frames off screen are placeholders.
 */

import {
  ArrowLeft,
  Grid2x2,
  Maximize,
  Minus,
  Play,
  Plus,
  Route,
  ScanSearch,
  SquarePlus,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ToggleButton } from "react-aria-components";
import { flushSync } from "react-dom";
import { Region } from "../../engine/Region.tsx";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { viewportWidth } from "../../store/editor-store.ts";
import { COARSE, matches } from "../../touch/media.ts";
import type { Surface } from "../../touch/surface.ts";
import { TouchBar } from "../../touch/TouchBar.tsx";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import { setBridge } from "../bridge.ts";
import { deleteNodes, run, targetsOf } from "../commands.ts";
import {
  addFrame,
  moveFrames,
  renameFrame,
  resizeFrame,
  tidyFrames,
} from "../frames/frame-commands.ts";
import { DEFAULT_HEIGHT, layoutFrames, sizeNamed } from "../frames/layout.ts";
import { transferNodes } from "../frames/transfer.ts";
import { intersects, type Point, type Rect, rectFromPoints, union } from "../geometry/rect.ts";
import { HANDLES, type Handle } from "../geometry/resize.ts";
import { snapRect, snapTargets } from "../geometry/snap.ts";
import { rowOf } from "../geometry/spacing.ts";
import { clampZoom, fitZoom, zoomStep } from "../geometry/zoom.ts";
import { LanguageSwitch } from "../languages/LanguageSwitch.tsx";
import { previewStart } from "../prototype.ts";
import { isFree, viewRootId } from "../selection.ts";
import { isTypingTarget } from "../shortcuts.ts";
import "../text/TextBar.tsx";
import { EditorialLayer } from "../editorial/EditorialLayer.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { CommandMenu } from "./CommandMenu.tsx";
import { Connectors } from "./Connectors.tsx";
import { ContextMenu } from "./ContextMenu.tsx";
import "./canvas.css";
import { useStore } from "zustand";
import { CommentPins, type PinBox } from "../../comments/CommentPins.tsx";
import { NO_PINS, talk } from "../../comments/talk.ts";
import { useTheirSelection } from "../../sync/presence.ts";
import { SafeAreas } from "../../workspaces/SafeAreas.tsx";
import { elementRect, layoutBox, nodeElement, nodeIndex, visualBox } from "./dom.ts";
import { fitToContent } from "./edit-commands.ts";
import { FrameTitle } from "./FrameTitle.tsx";
import { type FrameHandle, FrameView } from "./FrameView.tsx";
import { GridLayer } from "./GridLayer.tsx";
import {
  type Gesture,
  type GestureEnv,
  isLocked,
  resizeGesture,
  resizeManyGesture,
  rotateGesture,
  selectedTopLevel,
} from "./gestures.ts";
import {
  CORNERS,
  cornerOf,
  gapGesture,
  hasCorners,
  layoutHandles,
  paddingGesture,
  radiusGesture,
  repeatGesture,
  scaleGesture,
  spaceGesture,
} from "./handle-gestures.ts";
import {
  type Extras,
  type Grab,
  NO_EXTRAS,
  Overlay,
  type SelectionBox,
  type TheirBox,
} from "./Overlay.tsx";
import { drag } from "./pointer.ts";
import { QuickBar } from "./QuickBar.tsx";
import { type Axis, Rulers } from "./Rulers.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { ToolOptions } from "./ToolOptions.tsx";
import { toolState, useToolState } from "./tool-state.ts";
import { useInteractions } from "./use-interactions.ts";
import { setView } from "./view.ts";

const NO_GUIDES = { x: [] as number[], y: [] as number[] };
const ZOOM_PADDING = 48;
const ALL_PADDING = 96;
/** Elements whose name stands above them while selected. */
const NAMED = new Set(["frame", "section", "instance"]);
/** Frames kept alive once seen. */
const MAX_LIVE = 60;
/** Quiet time after the last wheel event before the zoom is painted sharp. */
const ZOOM_SETTLE = 120;

interface FrameDrag {
  ids: readonly string[];
  dx: number;
  dy: number;
}

export function Canvas() {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const componentId = useEditor((s) => s.componentId);
  const viewport = useEditor((s) => s.viewport);
  const selection = useEditor((s) => s.selection);
  const selected = useEditor((s) => s.selected);
  const selectedFrames = useEditor((s) => s.frames);
  const canvasView = useEditor((s) => s.canvasView);
  const tool = useEditor((s) => s.tool);
  const prototype = useEditor((s) => s.prototype);
  const mode = useEditor((s) => s.mode);
  const rootId = viewRootId({ doc, componentId, activePageId: pageId });
  const component = componentId ? doc.components?.[componentId] : undefined;
  const page = doc.pages[pageId];
  const artboard = component ? undefined : page?.artboard;
  const all = canvasView === "all" && !component;
  const guides = (!component && page?.guides) || NO_GUIDES;
  const urls = useAssetUrls(doc.assets);

  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const boxes_ = useRef(new Map<string, HTMLDivElement>());
  const handles_ = useRef(new Map<string, FrameHandle>());
  const [ready, setReady] = useState(0);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [boxes, setBoxes] = useState<SelectionBox[]>([]);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [hover, setHover] = useState<SelectionBox | null>(null);
  const [available, setAvailable] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState<"fit" | number>("fit");
  const [visible, setVisible] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [guideDraft, setGuideDraft] = useState<typeof NO_GUIDES | null>(null);
  const [frameDrag, setFrameDrag] = useState<FrameDrag | null>(null);
  const [resized, setResized] = useState<{ id: string; w: number; h: number } | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const [extras, setExtras] = useState<Extras>(NO_EXTRAS);
  const [editing, setEditing] = useState<string | null>(null);
  const repeating = useToolState((s) => s.repeat !== null);

  // ── layout ──────────────────────────────────────────────────────────────────
  const sizeOf = (id: string) => {
    const size = component ? undefined : doc.pages[id]?.artboard;
    if (resized?.id === id) return { w: resized.w, h: resized.h };
    return {
      w: size?.width ?? viewportWidth(doc, viewport),
      h: size?.height ?? heights[id] ?? DEFAULT_HEIGHT,
    };
  };
  const frames: Map<string, Rect> = all
    ? layoutFrames(doc, sizeOf)
    : new Map([[pageId, { x: 0, y: 0, ...sizeOf(pageId) }]]);
  const bounds = union([...frames.values()]);
  const active = frames.get(pageId) ?? bounds;
  const fit = fitZoom(
    available,
    { w: bounds.w, ...((artboard || all) && { h: bounds.h }) },
    all ? ALL_PADDING : ZOOM_PADDING,
  );
  const scale = zoom === "fit" ? fit : zoom;
  const latest = useRef({ frames, bounds, scale, pageId });
  latest.current = { frames, bounds, scale, pageId };

  // Artboards have one size only.
  useEffect(() => {
    if (artboard && !all && viewport !== "desktop") store.getState().setViewport("desktop");
  }, [artboard, all, viewport, store]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different view starts fitted
  useEffect(() => setZoom("fit"), [all, componentId, all ? "" : pageId]);

  const keepView = useRef((_: { w: number; h: number }) => {});
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    // Rescaling can change scrollbars and thus the observed size; defer to avoid a resize loop.
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const { offsetWidth: w, offsetHeight: h } = scroll;
        keepView.current({ w, h });
        setAvailable((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      });
    });
    ro.observe(scroll);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // ── scrolling ───────────────────────────────────────────────────────────────
  /** After the next render, scroll so that `point` (canvas coordinates) sits at `client`. */
  const pending = useRef<{ point: Point; client?: Point } | null>(null);
  const toClient = useCallback((point: Point): Point => {
    const r = worldRef.current!.getBoundingClientRect();
    const { bounds, scale } = latest.current;
    return { x: r.left + (point.x - bounds.x) * scale, y: r.top + (point.y - bounds.y) * scale };
  }, []);
  const toWorld = useCallback((client: Point): Point => {
    const r = worldRef.current!.getBoundingClientRect();
    const { bounds, scale } = latest.current;
    return { x: bounds.x + (client.x - r.left) / scale, y: bounds.y + (client.y - r.top) / scale };
  }, []);
  const centre = useCallback((): Point => {
    const r = scrollRef.current!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, []);

  const updateVisible = useRef(() => {});
  updateVisible.current = () => {
    const scroll = scrollRef.current?.getBoundingClientRect();
    if (!all || !scroll || !worldRef.current) return;
    const from = toWorld({ x: scroll.left, y: scroll.top });
    const w = scroll.width / scale;
    const h = scroll.height / scale;
    const view = { x: from.x - w / 2, y: from.y - h / 2, w: w * 2, h: h * 2 };
    // A frame that has been on screen stays mounted (up to a cap): creating its iframe again is
    // far more expensive than keeping it, and the browser does not paint what is off screen.
    const near = [...frames].filter(([, r]) => intersects(view, r)).map(([id]) => id);
    setVisible((previous) => {
      const old = previous.split(" ").filter((id) => frames.has(id) && !near.includes(id));
      return [...near, ...old.slice(0, Math.max(0, MAX_LIVE - near.length))].join(" ");
    });
  };
  useEffect(() => {
    const scroll = scrollRef.current;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => updateVisible.current());
    };
    scroll?.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scroll?.removeEventListener("scroll", onScroll);
    };
  }, []);

  // Keep the view still when the surface grows to the left or top, then apply pending scrolls.
  const origin = useRef({ x: bounds.x, y: bounds.y });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the helpers read the latest refs
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll || !worldRef.current) return;
    scroll.scrollLeft += (origin.current.x - bounds.x) * scale;
    scroll.scrollTop += (origin.current.y - bounds.y) * scale;
    origin.current = { x: bounds.x, y: bounds.y };
    const next = pending.current;
    if (next) {
      pending.current = null;
      const now = toClient(next.point);
      const client = next.client ?? centre();
      scroll.scrollLeft += now.x - client.x;
      scroll.scrollTop += now.y - client.y;
    }
    updateVisible.current();
  }, [bounds.x, bounds.y, bounds.w, bounds.h, scale, available, all]);

  // A turned phone, a sheet or the keyboard: what is selected stays in sight, otherwise the middle.
  keepView.current = (next) => {
    const scroll = scrollRef.current;
    const changed = next.w !== available.w || next.h !== available.h;
    if (!scroll || !worldRef.current || !changed || !available.w || !matches(COARSE)) return;
    const r = scroll.getBoundingClientRect();
    const inView = (p: Point) =>
      p.x >= r.left && p.x <= r.left + available.w && p.y >= r.top && p.y <= r.top + available.h;
    const chosen = boxes.length > 0 ? onSurface(union(boxes)) : null;
    if (chosen) {
      const point = { x: chosen.x + chosen.w / 2, y: chosen.y + chosen.h / 2 };
      const tall = chosen.h * scale > next.h;
      // Of something taller than the view, the beginning counts.
      if (tall) point.y = chosen.y + next.h / 2 / scale;
      if (inView(toClient(point))) {
        pending.current = { point };
        return;
      }
    }
    const top = scroll.scrollTop === 0 && !all;
    const x = r.left + available.w / 2;
    pending.current = top
      ? { point: toWorld({ x, y: r.top }), client: { x: r.left + next.w / 2, y: r.top } }
      : { point: toWorld({ x, y: r.top + available.h / 2 }) };
  };

  const zoomAt = useCallback(
    (next: number | "fit", client?: Point) => {
      const scroll = scrollRef.current;
      autoFit.current = next === "fit";
      if (next === "fit") {
        setZoom("fit");
        return;
      }
      if (worldRef.current && scroll) {
        const at = client ?? centre();
        pending.current = { point: toWorld(at), client: at };
      }
      setZoom(clampZoom(next));
    },
    [centre, toWorld],
  );

  // While the wheel turns, only one transform changes: no React render, no layout, no repaint.
  // The frames are stretched by the compositor and painted sharp once the wheel rests.
  const fitRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ k: number; client: Point; point: Point; timer: number } | null>(null);
  const settleZoom = useCallback(() => {
    const g = gesture.current;
    const fit = fitRef.current;
    if (!g || !fit) return;
    gesture.current = null;
    clearTimeout(g.timer);
    fit.style.transform = fit.style.transformOrigin = fit.style.willChange = "";
    pending.current = { point: g.point, client: g.client };
    flushSync(() => setZoom(clampZoom(latest.current.scale * g.k)));
  }, []);
  const zoomGesture = (factor: number, client: Point) => {
    const fit = fitRef.current;
    if (!fit) return;
    autoFit.current = false;
    if (!gesture.current) {
      const r = fit.getBoundingClientRect();
      fit.style.transformOrigin = `${client.x - r.left}px ${client.y - r.top}px`;
      fit.style.willChange = "transform";
      gesture.current = { k: 1, client, point: toWorld(client), timer: 0 };
    }
    const g = gesture.current;
    const { scale } = latest.current;
    g.k = clampZoom(scale * g.k * factor) / scale;
    fit.style.transform = `scale(${g.k})`;
    if (percent.current) percent.current.textContent = `${Math.round(scale * g.k * 100)}%`;
    clearTimeout(g.timer);
    g.timer = window.setTimeout(settleZoom, ZOOM_SETTLE);
  };
  /** Two fingers: the same stretching, which also follows the fingers; sharp once they lift. */
  const pinch: Surface["view"] = {
    start(from) {
      settleZoom();
      zoomGesture(1, from);
      clearTimeout(gesture.current?.timer);
    },
    move({ k, from, at }) {
      const g = gesture.current;
      const fit = fitRef.current;
      if (!g || !fit) return;
      const { scale } = latest.current;
      g.k = clampZoom(scale * k) / scale;
      g.client = at;
      fit.style.transform = `translate(${at.x - from.x}px, ${at.y - from.y}px) scale(${g.k})`;
      if (percent.current) percent.current.textContent = `${Math.round(scale * g.k * 100)}%`;
    },
    end: settleZoom,
  };
  const percent = useRef<HTMLSpanElement>(null);
  useEffect(() => () => clearTimeout(gesture.current?.timer), []);
  // A press during the gesture must hit what is under the pointer.
  useEffect(() => {
    const wrap = wrapRef.current;
    wrap?.addEventListener("pointerdown", settleZoom, true);
    return () => wrap?.removeEventListener("pointerdown", settleZoom, true);
  }, [settleZoom]);

  /** Shows `rect` (canvas coordinates) as large as fits, up to 100%. */
  const zoomTo = useCallback(
    (rect: Rect, most = 1) => {
      autoFit.current = false;
      const scroll = scrollRef.current;
      if (!scroll) return;
      const z = clampZoom(
        Math.min(
          most,
          (scroll.clientWidth - ALL_PADDING) / rect.w,
          (scroll.clientHeight - ALL_PADDING) / rect.h,
        ),
      );
      const point = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
      if (z === latest.current.scale) {
        const now = toClient(point);
        const c = centre();
        scroll.scrollLeft += now.x - c.x;
        scroll.scrollTop += now.y - c.y;
        return;
      }
      pending.current = { point };
      setZoom(z);
    },
    [centre, toClient],
  );

  // The overview stays fitted and centred (through loading, measuring and window or panel
  // resizes) until the user moves or zooms the view themselves.
  const autoFit = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different view starts fitted
  useLayoutEffect(() => {
    autoFit.current = true;
  }, [all, componentId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: content and viewport size decide the fit
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!all || !autoFit.current || available.w <= 0 || !scroll || !worldRef.current) return;
    // Once the surface has the fitted size, centre it; this runs again after the zoom applies.
    if (zoom !== fit) return setZoom(fit);
    const { bounds } = latest.current;
    const now = toClient({ x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 });
    const c = centre();
    scroll.scrollLeft += now.x - c.x;
    scroll.scrollTop += now.y - c.y;
    updateVisible.current();
  }, [all, available, bounds.w, bounds.h, fit, zoom]);
  useEffect(() => {
    const wrap = wrapRef.current;
    const stop = () => {
      autoFit.current = false;
    };
    wrap?.addEventListener("pointerdown", stop, true);
    wrap?.addEventListener("wheel", stop, { capture: true, passive: true });
    return () => {
      wrap?.removeEventListener("pointerdown", stop, true);
      wrap?.removeEventListener("wheel", stop, true);
    };
  }, []);

  const zoomSelection = () => {
    const ids = store.getState().frames;
    const rects = (ids.length > 0 ? ids : [latest.current.pageId]).flatMap(
      (id) => latest.current.frames.get(id) ?? [],
    );
    if (rects.length > 0) zoomTo(union(rects));
  };
  const stepFrame = (dir: 1 | -1) => {
    const { pageOrder } = store.getState().doc;
    const at = pageOrder.indexOf(store.getState().activePageId);
    const next = pageOrder[(at + dir + pageOrder.length) % pageOrder.length]!;
    store.getState().selectFrames([next]);
    const rect = latest.current.frames.get(next);
    if (rect) zoomTo(rect);
  };

  const zoomKey = (e: KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === "0") zoomAt("fit");
    else if (mod && e.key === "1") zoomAt(1);
    else if (mod && (e.key === "=" || e.key === "+")) zoomAt(zoomStep(scale, 1));
    else if (mod && e.key === "-") zoomAt(zoomStep(scale, -1));
    else if (mod || e.altKey || !all) return false;
    else if (e.shiftKey && e.code === "Digit1") zoomTo(latest.current.bounds);
    else if (e.shiftKey && e.code === "Digit2") zoomSelection();
    else if (e.key.toLowerCase() === "n") stepFrame(e.shiftKey ? -1 : 1);
    else return false;
    return true;
  };

  // ── frame registry ──────────────────────────────────────────────────────────
  const onHandle = useCallback((id: string, handle: FrameHandle | null) => {
    if (handle) handles_.current.set(id, handle);
    else handles_.current.delete(id);
    setReady((n) => n + 1);
  }, []);
  const onHeight = useCallback((id: string, height: number) => {
    setHeights((prev) => (prev[id] === height ? prev : { ...prev, [id]: height }));
  }, []);
  const measure = useRef(() => {});
  const onLayout = useCallback((id: string) => {
    if (id === latest.current.pageId) measure.current();
  }, []);
  const activeHandle = useCallback(
    () => handles_.current.get(store.getState().activePageId),
    [store],
  );
  const iframeRef = useMemo(
    () => ({
      get current() {
        return handles_.current.get(store.getState().activePageId)?.iframe ?? null;
      },
    }),
    [store],
  );

  // ── measuring ───────────────────────────────────────────────────────────────
  const extrasOf = (frameDoc: Document, ids: string[], rects: SelectionBox[]): Extras => {
    const { doc } = store.getState();
    if (rects.length > 1) {
      const free = ids.length === rects.length && ids.every((id) => isFree(doc.nodes[id]));
      const row = free && rects.length <= 60 ? rowOf(rects) : null;
      const parent = nodeElement(frameDoc, ids[0]!)?.parentElement;
      // A handle must not lie on something else that stands in the gap.
      const clear = row?.gaps.every((g) => {
        const half = g.length / 2;
        const x = g.x + (g.axis === "x" ? half : 0);
        const y = g.y + (g.axis === "y" ? half : 0);
        const under = frameDoc.elementFromPoint(x, y);
        return !under || under.contains(parent ?? null);
      });
      return { ...NO_EXTRAS, row: clear ? row : null };
    }
    const id = rects[0]?.id;
    const el = id ? nodeElement(frameDoc, id) : null;
    if (!id || !el) return NO_EXTRAS;
    return {
      corners: hasCorners(doc, id)
        ? (Object.fromEntries(
            CORNERS.map((c) => [c, cornerOf(doc, id, el, c)]),
          ) as Extras["corners"])
        : null,
      layout: layoutHandles(doc, id, el, (child) => nodeElement(frameDoc, child)),
      row: null,
    };
  };
  const theirs = useTheirSelection(pageId);
  const [others, setOthers] = useState<TheirBox[]>([]);
  const pinned = useStore(talk, (s) => s.pins.get(pageId) ?? NO_PINS);
  const [pins, setPins] = useState<PinBox[]>([]);
  measure.current = () => {
    const frameDoc = activeHandle()?.doc;
    if (!frameDoc) return;
    const state = store.getState();
    // One walk is cheaper than a search for each of many elements.
    const index = state.selected.length > 20 ? nodeIndex(frameDoc) : null;
    const boxOf = (id: string): SelectionBox[] => {
      const node = state.doc.nodes[id];
      const el = node && (index ? index.get(id) : nodeElement(frameDoc, id));
      const flip = node?.style.base.transform;
      return el
        ? [
            {
              id,
              // A text or shape says what it is by itself.
              tag: NAMED.has(node.type) ? (node.name ?? node.type) : "",
              ...visualBox(el, Boolean(flip?.flipX && flip.flipY)),
            },
          ]
        : [];
    };
    const selection = state.selected.flatMap(boxOf);
    setBoxes(selection);
    setExtras(extrasOf(frameDoc, state.selected, selection));
    setOthers(theirs.flatMap((t) => boxOf(t.id).map((b) => ({ ...b, tag: t.name, hue: t.hue }))));
    setPins(pinned.flatMap((p) => boxOf(p.nodeId).map((box) => ({ ...p, box }))));
    setHover(hoverId && !state.selected.includes(hoverId) ? (boxOf(hoverId)[0] ?? null) : null);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure whenever content or layout inputs change
  useLayoutEffect(
    () => measure.current(),
    [doc, selected, theirs, pinned, hoverId, viewport, urls, componentId, pageId, scale, ready],
  );

  // ── interactions ────────────────────────────────────────────────────────────
  const envFor = (id: string): GestureEnv | null => {
    const handle = handles_.current.get(id);
    if (!handle) return null;
    return {
      store,
      frame: handle.doc,
      pageRect: () => {
        const rect = latest.current.frames.get(id);
        return { x: 0, y: 0, w: rect?.w ?? 0, h: rect?.h ?? 0 };
      },
      snapDistance: () => 6 / latest.current.scale,
    };
  };
  const keyOf = (frameDoc: Document) =>
    [...handles_.current].find(([, h]) => h.doc === frameDoc)?.[0];

  /** Releasing a dragged element over another frame moves it there. */
  const transfer = (
    ids: readonly string[],
    point: Point,
    start: Point,
    cancelPreview: () => void,
  ): boolean => {
    const from = latest.current.pageId;
    const source = handles_.current.get(from)?.iframe.getBoundingClientRect();
    if (!all || !source) return false;
    const { scale } = latest.current;
    const at = { x: source.left + point.x * scale, y: source.top + point.y * scale };
    for (const [id, handle] of handles_.current) {
      const r = handle.iframe.getBoundingClientRect();
      if (id === from || at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom) {
        continue;
      }
      const sourceEnv = envFor(from);
      const target = envFor(id);
      if (!sourceEnv || !target) return false;
      // Positions must be read from the page as it was before the drag preview moved things.
      cancelPreview();
      return transferNodes(sourceEnv, target, id, ids, start, {
        x: (at.x - r.left) / scale,
        y: (at.y - r.top) / scale,
      });
    }
    return false;
  };

  const ui = useInteractions({
    iframeRef,
    scrollRef,
    scale,
    env: () => envFor(store.getState().activePageId),
    keyOf,
    transfer,
    measure: () => measure.current(),
    setHover: setHoverId,
    openMenu: setMenu,
    report: setErrors,
    zoomKey,
    zoomWheel: (deltaY, client) => zoomGesture(Math.exp(-deltaY * 0.0015), client),
    pinch,
    zoomClick: (point, out) => {
      const r = iframeRef.current?.getBoundingClientRect();
      if (!r) return;
      const { scale } = latest.current;
      zoomAt(zoomStep(scale, out ? -1 : 1), {
        x: r.left + point.x * scale,
        y: r.top + point.y * scale,
      });
    },
    zoomRect: (rect) => zoomTo(onSurface(rect), 8),
    onEditing: setEditing,
  });

  /** A box of the active page in canvas coordinates. */
  const onSurface = (rect: Rect): Rect => {
    const at = latest.current.frames.get(latest.current.pageId) ?? { x: 0, y: 0 };
    return { ...rect, x: at.x + rect.x, y: at.y + rect.y };
  };
  const viewRef = useRef<Parameters<typeof setView>[1] | null>(null);
  viewRef.current = {
    zoomIn: () => zoomAt(zoomStep(latest.current.scale, 1)),
    zoomOut: () => zoomAt(zoomStep(latest.current.scale, -1)),
    actual: () => zoomAt(1),
    fit: () => zoomAt("fit"),
    selection: () => boxes.length > 0 && zoomTo(onSurface(union(boxes)), 4),
    editText: ui.editText,
    env: () => envFor(store.getState().activePageId),
    report: (message) => setErrors([message]),
  };
  useEffect(() => {
    const now = () => viewRef.current!;
    return setView(store, {
      zoomIn: () => now().zoomIn(),
      zoomOut: () => now().zoomOut(),
      actual: () => now().actual(),
      fit: () => now().fit(),
      selection: () => now().selection(),
      editText: (id) => now().editText(id),
      env: () => now().env(),
      report: (message) => now().report(message),
    });
  }, [store]);
  // Repeat is about one selection.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a different selection ends it
  useEffect(() => toolState.setState({ repeat: null }), [selected, tool]);

  useEffect(
    () =>
      setBridge(store, {
        rect: (id) => {
          const el = activeHandle() && nodeElement(activeHandle()!.doc, id);
          return el ? elementRect(el) : null;
        },
        box: (id) => {
          const el = activeHandle() && nodeElement(activeHandle()!.doc, id);
          return el ? layoutBox(el) : null;
        },
        style: (id) => {
          const el = activeHandle() && nodeElement(activeHandle()!.doc, id);
          return el ? (el.ownerDocument.defaultView?.getComputedStyle(el) ?? null) : null;
        },
        pageRect: () => {
          const rect = latest.current.frames.get(store.getState().activePageId);
          return { x: 0, y: 0, w: rect?.w ?? 0, h: rect?.h ?? 0 };
        },
        frames: () => latest.current.frames,
        viewCentre: () => {
          const rect = activeHandle()?.iframe.getBoundingClientRect();
          const scroll = scrollRef.current!.getBoundingClientRect();
          if (!rect) return { x: 0, y: 0 };
          // Middle of the part of the page that is on screen.
          const mid = (from: number, to: number, origin: number) =>
            ((Math.max(from, origin) + to) / 2 - origin) / latest.current.scale;
          return {
            x: mid(scroll.left, Math.min(scroll.right, rect.right), rect.left),
            y: mid(scroll.top, Math.min(scroll.bottom, rect.bottom), rect.top),
          };
        },
      }),
    [store, activeHandle],
  );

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
    const limit = axis === "x" ? active.w : active.h;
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

  // ── frames ──────────────────────────────────────────────────────────────────
  const startFrameDrag = (id: string, e: React.PointerEvent) => {
    if (e.button !== 0 || store.getState().tool === "hand") return;
    e.stopPropagation();
    const state = store.getState();
    if (e.shiftKey) {
      const next = state.frames.includes(id)
        ? state.frames.filter((f) => f !== id)
        : [...state.frames, id];
      return state.selectFrames(next);
    }
    const ids = state.frames.includes(id) ? state.frames : [id];
    state.selectFrames(ids);
    const { frames, scale } = latest.current;
    const moving = union(ids.flatMap((f) => frames.get(f) ?? []));
    const others = [...frames].filter(([f]) => !ids.includes(f)).map(([, r]) => r);
    const targets = snapTargets(others, union(others.length > 0 ? others : [moving]));
    let delta: FrameDrag | null = null;
    drag(e, {
      move(dx, dy) {
        const x = dx / scale;
        const y = dy / scale;
        const snap = snapRect({ ...moving, x: moving.x + x, y: moving.y + y }, targets, 8 / scale);
        delta = { ids, dx: x + snap.dx, dy: y + snap.dy };
        setFrameDrag(delta);
      },
      end() {
        setFrameDrag(null);
        if (!delta) return;
        const moved = new Map(
          ids.flatMap((f) => {
            const r = latest.current.frames.get(f);
            return r ? [[f, { x: r.x + delta!.dx, y: r.y + delta!.dy }] as const] : [];
          }),
        );
        moveFrames(store, latest.current.frames, moved);
      },
      cancel: () => setFrameDrag(null),
    });
  };
  const startResize = (id: string, handle: "e" | "s" | "se", e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const from = latest.current.frames.get(id)!;
    const { scale } = latest.current;
    let size: { w: number; h: number } | null = null;
    drag(e, {
      move(dx, dy) {
        size = {
          w: handle === "s" ? from.w : Math.max(16, Math.round(from.w + dx / scale)),
          h: handle === "e" ? from.h : Math.max(16, Math.round(from.h + dy / scale)),
        };
        setResized({ id, ...size });
      },
      end() {
        setResized(null);
        if (size) resizeFrame(store, id, size);
      },
      cancel: () => setResized(null),
    });
  };
  /** Pointer on the empty surface: pan, draw a new frame, or select frames with a marquee. */
  const onSurfaceDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as Element;
    // Events from inside a frame reach here through the React tree; they are handled there.
    if (target.ownerDocument !== document) return;
    const state = store.getState();
    if (e.button === 1 || ui.space.current || (e.button === 0 && state.tool === "hand")) {
      e.preventDefault();
      return ui.pan(e.currentTarget, e.nativeEvent);
    }
    const empty = ["canvas-scroll", "canvas-stage", "canvas-fit", "canvas-world"].some((c) =>
      target.classList.contains(c),
    );
    if (e.button !== 0 || !empty) return;
    if (state.tool === "zoom") {
      e.preventDefault();
      return zoomAt(zoomStep(scale, e.altKey ? -1 : 1), { x: e.clientX, y: e.clientY });
    }
    if (!all) {
      state.select(null);
      // Beside the page a finger moves the view, as it does everywhere else on a phone.
      if (e.pointerType === "touch") ui.pan(e.currentTarget, e.nativeEvent);
      return;
    }
    if (isTypingTarget(document.activeElement)) (document.activeElement as HTMLElement).blur();
    e.preventDefault();
    const start = toWorld({ x: e.clientX, y: e.clientY });
    const drawing = state.tool === "frame";
    if (!drawing) state.select(null);
    let rect: Rect | null = null;
    drag(e, {
      move(dx, dy) {
        const z = latest.current.scale;
        rect = rectFromPoints(start, { x: start.x + dx / z, y: start.y + dy / z });
        setDraft(rect);
        if (!drawing) {
          const hit = [...latest.current.frames]
            .filter(([, r]) => intersects(rect!, r))
            .map(([id]) => id);
          store.getState().selectFrames(hit);
        }
      },
      end() {
        setDraft(null);
        if (!drawing) return;
        const device = sizeNamed(store.getState().device);
        const dragged = rect && rect.w > 16 && rect.h > 16;
        addFrame(
          store,
          latest.current.frames,
          dragged ? { w: rect!.w, h: rect!.h } : { w: device.width, h: device.height },
          dragged ? { x: rect!.x, y: rect!.y } : start,
          dragged ? "Frame" : device.label,
        );
        if (!store.getState().toolLocked) store.getState().setTool("select");
      },
      cancel: () => setDraft(null),
      // A click with the frame tool places the chosen device.
      click: true,
    });
  };

  // ── handles ─────────────────────────────────────────────────────────────────
  const single = selected.length === 1 && selection ? doc.nodes[selection] : undefined;
  const isRootSection = single?.type === "section" && single.parentId === rootId;
  let handles: readonly Handle[] = [];
  const lockCheck = envFor(pageId);
  const fixed = Boolean(lockCheck && selected.some((id) => isLocked(lockCheck, id)));
  const scaling = tool === "scale";
  const many =
    selected.length > 1 &&
    selected.every((id) => isFree(doc.nodes[id])) &&
    !selected.some((id) => doc.nodes[id]?.type === "instance");
  if (fixed || editing) handles = [];
  else if (single && single.parentId !== null && single.type !== "instance") {
    if (isRootSection) handles = artboard ? [] : ["s"];
    else handles = isFree(single) ? HANDLES : ["e", "s", "se"];
  } else if (many) handles = HANDLES;
  const rotatable =
    !fixed &&
    !editing &&
    !scaling &&
    (many || Boolean(single && single.parentId !== null && !isRootSection));

  const grab = (what: Grab, e: React.PointerEvent) => {
    const ids = selectedTopLevel(store);
    const id = ids[0];
    if (!id) return;
    ui.startHandle(
      e,
      (env, start): Gesture | null => {
        switch (what.kind) {
          case "resize":
            if (scaling) return scaleGesture(env, ids, what.handle, start);
            return ids.length > 1
              ? resizeManyGesture(env, ids, what.handle, start)
              : resizeGesture(env, id, what.handle, start);
          case "rotate":
            return rotateGesture(env, ids, start);
          case "radius":
            return radiusGesture(env, id, what.corner, start);
          case "padding":
            return paddingGesture(env, id, what.side, start);
          case "gap":
            return gapGesture(env, id, what.axis, start);
          case "space":
            return spaceGesture(env, store.getState().selected, what.at, start);
          case "repeat":
            return repeatGesture(env, ids, what.handle, start);
        }
      },
      wrapRef.current!,
    );
  };
  const fitEdge = (handle: Handle) => {
    const sides = [
      ...(/[ew]/.test(handle) ? ["width"] : []),
      ...(/[ns]/.test(handle) ? ["height"] : []),
    ];
    // A picture or shape has no content to measure.
    const ids = selectedTopLevel(store).filter(
      (id) => !["vector", "icon", "image", "divider"].includes(doc.nodes[id]?.type ?? ""),
    );
    if (ids.length > 0) fitToContent(store, ids, sides);
  };
  const showRulers = !component && (Boolean(artboard) || mode === "advanced");

  const shown = new Set(visible.split(" "));
  const only = selectedFrames.length === 1 ? selectedFrames[0] : undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: file drop target; upload buttons are the keyboard route
    <div
      className="canvas-wrap"
      data-testid="canvas"
      ref={wrapRef}
      data-rulers={showRulers ? "" : undefined}
      data-pan={ui.panning || tool === "hand" ? "" : undefined}
      data-tool={tool === "select" || tool === "hand" || tool === "scale" ? undefined : tool}
      data-dragging={ui.dragging ? "" : undefined}
      data-view={all ? "all" : "page"}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        // Drops inside a frame are handled by the frame's own listener.
        if ((e.target as Node).ownerDocument !== document) return;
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
          {/* biome-ignore lint/a11y/useSemanticElements: a scrolling surface, measured as a div in many places */}
          <div
            className="canvas-scroll"
            ref={scrollRef}
            role="region"
            aria-label="Canvas"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: it scrolls, so the keyboard has to reach it
            tabIndex={0}
            onPointerDown={onSurfaceDown}
          >
            <div
              className="canvas-stage"
              style={
                all ? { padding: `${available.h * 0.75}px ${available.w * 0.75}px` } : undefined
              }
            >
              <div
                ref={fitRef}
                className="canvas-fit"
                style={{ width: bounds.w * scale, height: bounds.h * scale }}
              >
                <div
                  ref={worldRef}
                  className="canvas-world"
                  style={
                    {
                      width: bounds.w,
                      height: bounds.h,
                      transform: scale === 1 ? undefined : `scale(${scale})`,
                      "--inv": 1 / scale,
                    } as React.CSSProperties
                  }
                >
                  {[...frames].map(([id, rect]) => {
                    const current = id === pageId;
                    const offset = frameDrag?.ids.includes(id) ? frameDrag : null;
                    const name = doc.pages[id]?.name ?? "";
                    const live = !all || current || shown.has(id);
                    const chosen = selectedFrames.includes(id);
                    return (
                      <div
                        key={component ? componentId : id}
                        ref={(el) => {
                          if (el) boxes_.current.set(id, el);
                          else boxes_.current.delete(id);
                        }}
                        className="canvas-frame-box"
                        data-frame={name}
                        data-artboard={doc.pages[id]?.artboard ? "" : undefined}
                        data-active={all && current ? "" : undefined}
                        data-selected={chosen ? "" : undefined}
                        style={{
                          left: rect.x - bounds.x + (offset?.dx ?? 0),
                          top: rect.y - bounds.y + (offset?.dy ?? 0),
                          width: rect.w,
                          height: rect.h,
                        }}
                      >
                        {all ? (
                          <FrameTitle
                            name={name}
                            size={doc.pages[id]?.artboard ? `${rect.w} × ${rect.h}` : null}
                            selected={chosen}
                            onPointerDown={(e) => startFrameDrag(id, e)}
                            onSelect={() => store.getState().selectFrames([id])}
                            onRename={(next) => renameFrame(store, id, next)}
                            onZoom={() => zoomTo(rect)}
                            onMenu={setMenu}
                          />
                        ) : null}
                        {live ? (
                          <Region name={name || "Component"}>
                            <FrameView
                              pageId={id}
                              rootId={component ? component.rootId : (doc.pages[id]?.rootId ?? "")}
                              component={Boolean(component)}
                              title={current ? "Page preview" : `Frame ${name}`}
                              width={rect.w}
                              height={rect.h}
                              urls={urls}
                              bind={ui.bind}
                              onHandle={onHandle}
                              onHeight={onHeight}
                              onLayout={onLayout}
                            />
                          </Region>
                        ) : null}
                        {live && !component ? (
                          <>
                            <GridLayer pageId={id} w={rect.w} h={rect.h} />
                            {doc.pages[id]?.artboard ? (
                              <SafeAreas width={rect.w} height={rect.h} />
                            ) : null}
                          </>
                        ) : null}
                        {current && !chosen ? (
                          <Overlay
                            scale={scale}
                            hover={hover}
                            boxes={boxes}
                            others={others}
                            handles={handles}
                            rotatable={rotatable}
                            extras={
                              fixed || editing || scaling
                                ? NO_EXTRAS
                                : mode === "guided"
                                  ? { ...extras, layout: null }
                                  : extras
                            }
                            repeating={repeating}
                            dragging={ui.dragging}
                            preview={ui.preview}
                            guides={guideDraft ?? guides}
                            page={{ w: rect.w, h: rect.h }}
                            onGrab={grab}
                            onFit={fitEdge}
                            onGuideDrag={dragGuide}
                            onGuideKey={guideKey}
                          />
                        ) : null}
                        {current && !component && !ui.dragging && !editing ? (
                          <CommentPins pins={pins} scale={scale} />
                        ) : null}
                        {live && !component ? (
                          <EditorialLayer
                            pageId={id}
                            w={rect.w}
                            h={rect.h}
                            scale={scale}
                            frame={handles_.current.get(id)?.doc}
                            still={!ui.dragging && !editing}
                          />
                        ) : null}
                        {only === id && doc.pages[id]?.artboard
                          ? (["e", "s", "se"] as const).map((h) => (
                              <div
                                key={h}
                                className="frame-handle"
                                data-handle={h}
                                data-testid={`frame-handle-${h}`}
                                aria-hidden
                                onPointerDown={(e) => startResize(id, h, e)}
                              />
                            ))
                          : null}
                      </div>
                    );
                  })}
                  {prototype && all ? (
                    <Connectors
                      frames={frames}
                      origin={bounds}
                      handles={handles_.current}
                      version={ready}
                      scale={scale}
                      toWorld={toWorld}
                    />
                  ) : null}
                  {draft ? (
                    <div
                      className="draft-box"
                      style={{
                        left: draft.x - bounds.x,
                        top: draft.y - bounds.y,
                        width: draft.w,
                        height: draft.h,
                      }}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </div>
          {showRulers ? (
            <Rulers
              scroll={scrollRef.current}
              page={boxes_.current.get(pageId) ?? null}
              scale={scale}
              onDragGuide={(axis, e) => dragGuide(axis, null, e)}
              onAddGuide={(axis) =>
                writeGuides({
                  ...guides,
                  [axis]: [...guides[axis], Math.round((axis === "x" ? active.w : active.h) / 2)],
                })
              }
              onClearGuides={() => writeGuides(NO_GUIDES)}
            />
          ) : null}
          <ToolOptions />
          <QuickBar
            box={boxes.length > 0 ? union(boxes) : null}
            hidden={
              ui.dragging ||
              repeating ||
              prototype ||
              selectedFrames.length > 0 ||
              !(tool === "select" || tool === "scale")
            }
            editing={editing}
            topInset={(showRulers ? 20 : 0) + (tool === "scale" ? 46 : 0)}
            scrollRef={scrollRef}
            toArea={(box) => {
              const area = scrollRef.current!.parentElement!.getBoundingClientRect();
              const page = iframeRef.current?.getBoundingClientRect() ?? area;
              return {
                x: page.left - area.left + box.x * scale,
                y: page.top - area.top + box.y * scale,
                w: box.w * scale,
                h: box.h * scale,
              };
            }}
            contentAt={(x, y) => {
              const area = scrollRef.current?.parentElement?.getBoundingClientRect();
              const page = iframeRef.current?.getBoundingClientRect();
              const inside = iframeRef.current?.contentDocument;
              if (!area || !page || !inside) return false;
              const hit = inside.elementFromPoint(
                (x + area.left - page.left) / scale,
                (y + area.top - page.top) / scale,
              );
              return Boolean(hit?.closest("h1, h2, h3, h4, h5, h6, p, a, button, img, svg, li"));
            }}
            onMore={setMenu}
          />
          <TouchBar
            remove={
              selected.length > 0 && !editing
                ? () => deleteNodes(store, targetsOf(store))
                : undefined
            }
          />
          <div className="canvas-zoom">
            {doc.meta.kind === "website" && !component ? (
              <>
                <Segmented
                  label="Canvas view"
                  value={canvasView}
                  onChange={(v) => store.getState().setCanvasView(v as "page" | "all")}
                  options={[
                    { id: "page", label: "Page" },
                    { id: "all", label: "All pages" },
                  ]}
                />
                <span className="zoom-sep" aria-hidden />
              </>
            ) : null}
            {all ? (
              <>
                <IconButton
                  icon={SquarePlus}
                  label="New frame"
                  onPress={() => {
                    const d = sizeNamed(store.getState().device);
                    addFrame(
                      store,
                      latest.current.frames,
                      { w: d.width, h: d.height },
                      undefined,
                      d.label,
                    );
                  }}
                />
                <IconButton
                  icon={Grid2x2}
                  label="Tidy up frames"
                  onPress={() => tidyFrames(store, latest.current.frames)}
                />
                <span className="zoom-sep" aria-hidden />
              </>
            ) : null}
            <LanguageSwitch />
            {component ? null : (
              <>
                {all ? (
                  <ToggleButton
                    className="btn btn-icon"
                    aria-label="Prototype links"
                    isSelected={prototype}
                    onChange={(on) => store.getState().setPrototype(on)}
                  >
                    <Route size={16} aria-hidden />
                  </ToggleButton>
                ) : null}
                <IconButton
                  icon={Play}
                  label="Preview"
                  onPress={() => {
                    const { doc, activePageId, present } = store.getState();
                    present(previewStart(doc, activePageId));
                  }}
                />
                <span className="zoom-sep" aria-hidden />
              </>
            )}
            <IconButton icon={Minus} label="Zoom out" onPress={() => zoomAt(zoomStep(scale, -1))} />
            <Button
              variant="ghost"
              aria-label={`${Math.round(scale * 100)}%, zoom to 100%`}
              onPress={() => zoomAt(1)}
            >
              <span ref={percent} data-testid="zoom-level" aria-live="polite">
                {Math.round(scale * 100)}%
              </span>
            </Button>
            <IconButton icon={Plus} label="Zoom in" onPress={() => zoomAt(zoomStep(scale, 1))} />
            <IconButton
              icon={Maximize}
              label="Zoom to fit"
              shortcut="Ctrl+0"
              onPress={() => zoomAt("fit")}
            />
            {all ? (
              <IconButton
                icon={ScanSearch}
                label="Zoom to selected frame"
                shortcut="Shift+2"
                onPress={zoomSelection}
              />
            ) : null}
            <span className="canvas-size">
              {active.w}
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
      <CommandMenu />
      <ContextMenu at={menu} onClose={() => setMenu(null)} />
    </div>
  );
}
