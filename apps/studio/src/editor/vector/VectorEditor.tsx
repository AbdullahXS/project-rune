/**
 * Edit mode for one vector asset. Gestures change a local draft that is drawn live; releasing
 * commits it as a single `asset.replace`, and Escape drops it.
 */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import {
  type Anchor,
  type AnchorRef,
  bendSegment,
  fitAsset,
  fitCurve,
  IDENTITY,
  type Matrix,
  matrixOf,
  multiply,
  nearestOnPath,
  newLive,
  type Point,
  pointMode,
  profileOf,
  type Rect,
  reverseProfile,
  rotation,
  roundPoints,
  type SnapLine,
  type SubPath,
  scaling,
  serializePath,
  setPointMode,
  shapeSegments,
  simplifyPath,
  snapRect,
  steadied,
  translation,
  withLive,
  withoutArcs,
} from "@rune/graphics";
import {
  Circle,
  Copy,
  Eye,
  Group,
  Keyboard,
  Layers2,
  Magnet,
  Maximize,
  Minus,
  PenTool,
  Plus,
  Shapes,
  Spline,
  Square,
  SquareSplitHorizontal,
  SquaresExclude,
  SquaresIntersect,
  SquaresSubtract,
  SquaresUnite,
  Trash2,
  Ungroup,
} from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { hold } from "../../touch/state.ts";
import { TouchBar } from "../../touch/TouchBar.tsx";
import { useTouchSurface } from "../../touch/use-surface.ts";
import { writtenKeys } from "../../ui/keys.ts";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { assetOps } from "../canvas/shape-ops.ts";
import { run } from "../commands.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Artwork, colorOf } from "./Artwork.tsx";
import { BuildSection, BuildTool } from "./BuildTool.tsx";
import { expandLine } from "./expand.ts";
import { framed } from "./frame.ts";
import { fitInto } from "./library.ts";
import { widthByKey, withProfile } from "./line-widths.ts";
import {
  addNode,
  anchorsOf,
  asPath,
  assetUses,
  childrenOf,
  duplicateNodes,
  groupNodes,
  type Leaf,
  leavesOf,
  nodeBounds,
  parentMatrix,
  parentOf,
  penPath,
  removeNodes,
  reorder,
  selectionBounds,
  toArtwork,
  toLocal,
  transformNodes,
  ungroupNodes,
  withAnchors,
} from "./model.ts";
import { PageBehind, type Placed, pageFrame } from "./PageBehind.tsx";
import {
  anchorsFrom,
  artSubpaths,
  endAt,
  extendPath,
  joinPaths,
  type PathEnd,
  reverseAnchors,
  splitPath,
} from "./path-ops.ts";
import {
  addPointAt,
  deletePoints,
  dragHandle,
  movePointsBy,
  type PointRef,
  samePoint,
  snapPoint,
  straighten,
} from "./point-tools.ts";
import { type AdjustKind, SidePanel } from "./SidePanel.tsx";
import { isShapeTool, type ShapeTool, TOOLS, ToolRail, type VectorTool } from "./ToolRail.tsx";
import { useBuild } from "./use-build.ts";
import { WidthPointSection } from "./WidthFields.tsx";
import { WidthTool } from "./WidthTool.tsx";
import "./vector.css";

type Combine = "union" | "subtract" | "intersect" | "exclude" | "divide";
type BooleanModule = typeof import("@rune/graphics/boolean");
const COMBINES: [Combine, string, typeof SquaresUnite][] = [
  ["union", "Union", SquaresUnite],
  ["subtract", "Subtract", SquaresSubtract],
  ["intersect", "Intersect", SquaresIntersect],
  ["exclude", "Exclude", SquaresExclude],
  ["divide", "Divide", SquareSplitHorizontal],
];

interface Camera {
  x: number;
  y: number;
  zoom: number;
}
interface Gesture {
  move(p: Point, e: PointerEvent | React.PointerEvent): void;
  end(): void;
}
interface Adjusting {
  kind: AdjustKind;
  value: number;
  base: VectorAsset;
  /** The result, so that any other change ends the adjustment. */
  after: VectorAsset;
  ids: string[];
  points: PointRef[];
  key: number;
}

const HANDLES = [
  [0, 0],
  [0.5, 0],
  [1, 0],
  [1, 0.5],
  [1, 1],
  [0.5, 1],
  [0, 1],
  [0, 0.5],
] as const;
const HANDLE_NAMES = [
  "top left",
  "top",
  "top right",
  "right",
  "bottom right",
  "bottom",
  "bottom left",
  "left",
];

const round = (n: number) => Math.round(n * 100) / 100;
const about = (p: Point, m: ReturnType<typeof scaling>) =>
  multiply(translation(p.x, p.y), multiply(m, translation(-p.x, -p.y)));
const arrow = (key: string): Point | null =>
  key === "ArrowLeft"
    ? { x: -1, y: 0 }
    : key === "ArrowRight"
      ? { x: 1, y: 0 }
      : key === "ArrowUp"
        ? { x: 0, y: -1 }
        : key === "ArrowDown"
          ? { x: 0, y: 1 }
          : null;

const spanned = (p: Point, q: Point): Rect => ({
  x: Math.min(p.x, q.x),
  y: Math.min(p.y, q.y),
  width: Math.abs(q.x - p.x),
  height: Math.abs(q.y - p.y),
});
const LibraryDialog = lazy(() => import("./LibraryDialog.tsx"));

const SHORTCUTS: [string, string][] = [
  ["V A P B C", "Select, points, pen, pencil, cut"],
  ["R O Y T L W", "Shapes, line, arrow"],
  ["Arrows", "Move (Shift: further)"],
  ["Ctrl+A / Ctrl+D", "Select all / duplicate"],
  ["Ctrl+G / Ctrl+Shift+G", "Group / ungroup"],
  ["[ and ]", "Send backward / bring forward"],
  ["Space + drag", "Pan; wheel zooms"],
  ["M, then drag", "Unite areas (Alt: remove, Shift: collect)"],
  ["E, then drag a line", "Its width there (Alt: one side)"],
  ["Drag an edge", "Bend it"],
  ["Double-click an edge", "Add a point"],
  ["Alt + handle", "Break the handles"],
  ["Ctrl + side handle", "Slant"],
  ["S", "Smooth or corner point"],
  ["Enter / Esc", "Finish / cancel"],
];

let adjustments = 0;

export default function VectorEditor({ assetId, onDone }: { assetId: string; onDone: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const nodeSelection = useEditor((s) => s.selection);
  const raw = doc.assets[assetId] as VectorAsset | undefined;
  /** The element this artwork was opened from, if any. */
  const [host] = useState(() => {
    const node = nodeSelection ? doc.nodes[nodeSelection] : undefined;
    const props = node?.props as { assetId?: string; icon?: { assetId: string } } | undefined;
    return node && (props?.assetId === assetId || props?.icon?.assetId === assetId)
      ? node.id
      : null;
  });
  const [placed, setPlaced] = useState<Placed | null>(null);
  const styled = host ? doc.nodes[host]?.style.base : undefined;
  const fitWidth = placed?.width ?? (typeof styled?.width === "number" ? styled.width : undefined);
  const fitHeight =
    placed?.height ?? (typeof styled?.height === "number" ? styled.height : undefined);
  // One unit is one pixel of the page, so every number means what it says.
  const stored = useMemo(
    () =>
      raw?.origin === "drawn" && fitWidth && fitHeight ? fitAsset(raw, fitWidth, fitHeight) : raw,
    [raw, fitWidth, fitHeight],
  );
  const [draft, setDraft] = useState<VectorAsset | null>(null);
  const asset = draft ?? stored;
  // New artwork opens ready to draw.
  const [tool, setTool] = useState<VectorTool>(() =>
    stored && stored.rootIds.length === 0 ? "pen" : "select",
  );
  const [library, setLibrary] = useState(false);
  const [help, setHelp] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  /** Group whose members are being edited, or null for the whole artwork. */
  const [scope, setScope] = useState<string | null>(null);
  const [points, setPoints] = useState<PointRef[]>([]);
  const [widthPoint, setWidthPoint] = useState<number | null>(null);
  const [adjusting, setAdjusting] = useState<Adjusting | null>(null);
  const [combined, setCombined] = useState<VectorAsset | null>(null);
  const [sketch, setSketch] = useState<Point[]>([]);
  const [showPage, setShowPage] = useState(true);
  const boolean = useRef<BooleanModule | null>(null);
  const [marquee, setMarquee] = useState<Rect | null>(null);
  const [snapLines, setSnapLines] = useState<SnapLine[]>([]);
  const [snapping, setSnapping] = useState(true);
  const [pen, setPen] = useState<Anchor[]>([]);
  /** The open path end that the pen is carrying on from, and how many points it had. */
  const [extending, setExtending] = useState<(PathEnd & { length: number }) | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [camera, setCamera] = useState<Camera | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const space = useRef(false);
  const draftRef = useRef<VectorAsset | null>(null);

  /** Outlines of combined shapes follow their members. */
  const fresh = (next: VectorAsset) => boolean.current?.refreshCombined(next, stored) ?? next;
  const needsBoolean = Object.values(raw?.nodes ?? {}).some((n) => n.type === "group" && n.combine);
  useEffect(() => {
    if (!needsBoolean || boolean.current) return;
    void import("@rune/graphics/boolean").then((module) => {
      boolean.current = module;
    });
  }, [needsBoolean]);

  const preview = (next: VectorAsset | null) => {
    const shown = next && fresh(next);
    draftRef.current = shown;
    setDraft(shown);
  };

  const commit = (next: VectorAsset, label = "Edit shape", coalesce?: string) => {
    const done = fresh(next);
    preview(null);
    setCombined(null);
    run(
      store,
      [{ type: "asset.replace", params: { asset: done } }],
      label,
      coalesce && `vector:${assetId}:${coalesce}`,
    );
  };

  // Ids can disappear through undo, ungrouping or deleting.
  const selected = picked.filter((id) => asset?.nodes[id]);
  const scopeId = scope && asset?.nodes[scope] ? scope : null;
  const editable =
    selected.length === 1 ? (asset?.nodes[selected[0]!] as VectorNode | undefined) : undefined;
  const pathNode =
    tool === "points" && editable && editable.type !== "group" ? (editable as Leaf) : null;
  const widthNode =
    tool === "width" && editable && editable.type !== "group" ? (editable as Leaf) : null;
  // Arcs have no handles, so the points of a path are always those of its curves.
  const subpaths = useMemo(() => (pathNode ? withoutArcs(anchorsOf(pathNode)) : []), [pathNode]);
  const chosen = points.filter((p) => subpaths[p.subpath]?.anchors[p.anchor]);
  const point = chosen.at(-1) ?? null;
  const setPoint = (ref: PointRef | null) => setPoints(ref ? [ref] : []);

  const builder = useBuild({
    on: tool === "build",
    asset: stored,
    scopeId,
    selected,
    commit,
    onPick: setPicked,
    onNotice: setNotice,
  });

  const fit = (target = asset, box = size) => {
    if (!target) return;
    const [x, y, w, h] = target.viewBox;
    // Room around the drawing shows the page it stands on.
    const zoom = Math.min((box.w - 64) / (w || 1), (box.h - 64) / (h || 1)) * 0.72;
    setCamera({ x: x + w / 2, y: y + h / 2, zoom: Math.max(0.05, Math.min(zoom, 64)) });
  };

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => setSize({ w: stage.clientWidth || 800, h: stage.clientHeight || 600 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  const moved = useRef(false);
  const frameKey = stored?.viewBox.join() ?? "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: fit again only until the view is moved
  useEffect(() => {
    if (!moved.current) fit();
  }, [size, frameKey]);
  useEffect(() => svgRef.current?.focus(), []);

  const view = camera ?? { x: 0, y: 0, zoom: 1 };
  const unit = 1 / view.zoom;
  const origin = { x: view.x - size.w / 2 / view.zoom, y: view.y - size.h / 2 / view.zoom };
  const toArt = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: origin.x + (e.clientX - r.left) * unit, y: origin.y + (e.clientY - r.top) * unit };
  };
  const zoomBy = (factor: number, at?: Point) => {
    const zoom = Math.max(0.05, Math.min(view.zoom * factor, 64));
    const p = at ?? view;
    const k = view.zoom / zoom;
    moved.current = true;
    setCamera({ zoom, x: p.x + (view.x - p.x) * k, y: p.y + (view.y - p.y) * k });
  };

  const heldView = useRef(view);
  useTouchSurface(stageRef, {
    view: {
      start: () => {
        heldView.current = view;
        moved.current = true;
        setCursor(null);
      },
      move: ({ k, from, at }) => {
        const was = heldView.current;
        const r = svgRef.current!.getBoundingClientRect();
        const zoom = Math.max(0.05, Math.min(was.zoom * k, 64));
        const middle = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        setCamera({
          zoom,
          x: was.x + (from.x - middle.x) / was.zoom - (at.x - middle.x) / zoom,
          y: was.y + (from.y - middle.y) / was.zoom - (at.y - middle.y) / zoom,
        });
      },
    },
    undo: () => store.getState().undo(),
    redo: () => store.getState().redo(),
    draws: () => tool === "pencil",
    grips: "[data-handle], [data-point], .wt-knob",
    points: "[data-point], .wt-knob",
  });

  // Wheel must be a non-passive listener to keep the page from scrolling.
  const zoomRef = useRef(zoomBy);
  zoomRef.current = zoomBy;
  const toArtRef = useRef(toArt);
  toArtRef.current = toArt;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomRef.current(Math.exp(-e.deltaY * 0.0015), toArtRef.current(e));
    };
    svg.addEventListener("wheel", wheel, { passive: false });
    return () => svg.removeEventListener("wheel", wheel);
  }, []);

  if (!asset || !stored || !raw) return null;

  const page = placed && host ? pageFrame(stored, placed) : null;
  /** Edges of the other elements on the page, in artwork coordinates. */
  const around: Rect[] =
    page && placed && showPage
      ? placed.others.map((r) => ({
          x: page.x + r.x / page.scale,
          y: page.y + r.y / page.scale,
          width: r.width / page.scale,
          height: r.height / page.scale,
        }))
      : [];

  const newStyle = () => {
    const accent =
      Object.entries(doc.dna.color).find(([, c]) => c.role === "accent")?.[0] ??
      Object.keys(doc.dna.color)[0] ??
      "accent";
    return { token: `color.${accent}` };
  };
  const [, , boxW, boxH] = asset.viewBox;
  const strokeDefault = round(Math.max(boxW, boxH) / 60) || 1;

  const addShape = (kind: ShapeTool, a: Point, b: Point): VectorNode => {
    const id = createId("v");
    const x = round(Math.min(a.x, b.x));
    const y = round(Math.min(a.y, b.y));
    const width = round(Math.abs(b.x - a.x));
    const height = round(Math.abs(b.y - a.y));
    if (kind === "line" || kind === "arrow") {
      return {
        id,
        type: "line",
        x1: round(a.x),
        y1: round(a.y),
        x2: round(b.x),
        y2: round(b.y),
        stroke: newStyle(),
        strokeWidth: strokeDefault,
        ...(kind === "arrow" && { strokeEnd: "arrow" as const }),
      };
    }
    const plain: VectorNode = { id, type: "rect", x, y, width, height, fill: newStyle() };
    return kind === "rect" ? plain : withLive(plain, newLive(kind, { x, y, width, height }));
  };

  const finishPen = (anchors: Anchor[], closed: boolean, to?: PathEnd | null) => {
    setPen([]);
    setCursor(null);
    setExtending(null);
    if (anchors.length < 2) return;
    if (extending) {
      if (anchors.length === extending.length && !closed && !to) return;
      commit(extendPath(stored, extending, anchors, closed, to), "Continue path");
      setPicked([extending.id]);
      return;
    }
    const id = createId("v");
    const node: VectorNode = {
      id,
      type: "path",
      d: penPath(anchors, closed),
      stroke: newStyle(),
      strokeWidth: strokeDefault,
      fill: "none",
    };
    const added = addNode(stored, node, scopeId);
    commit(
      to ? extendPath(added, { id, subpath: 0, end: "end" }, anchors, closed, to) : added,
      "Draw path",
    );
    setPicked([id]);
  };

  /** Places a pen point; returns false when it closed the path instead. */
  const penPoint = (at: Point, constrain = false): boolean => {
    const reach = 8 * unit;
    const before = pen.at(-1);
    const p = penAim(at, constrain && before ? before : null);
    const first = pen[0];
    const end = endAt(stored, scopeId, p, reach);
    if (!first && end) {
      // Clicking the end of an open path carries on drawing it.
      const anchors = anchorsFrom(stored, end);
      setExtending({ ...end, length: anchors.length });
      setPen(anchors);
      setPicked([]);
      return false;
    }
    if (first && pen.length > 2 && Math.hypot(p.x - first.x, p.y - first.y) <= 8 * unit) {
      finishPen(pen, true);
      return false;
    }
    const same = extending && end?.id === extending.id && end.subpath === extending.subpath;
    if (first && end && !same) {
      finishPen(pen, false, end);
      return false;
    }
    setPen([...pen, { x: round(p.x), y: round(p.y), smooth: false }]);
    return true;
  };

  /** Where a pen point would land: on the marks of what is around, or straight on from the last. */
  const penAim = (p: Point, from: Point | null): Point => {
    if (from) return straighten(from, p);
    if (!snapping) return p;
    const snap = snapPoint(p, frames(), drawnPoints(null), 6 * unit);
    setSnapLines(snap.lines);
    return snap.point;
  };

  const cancel = () => {
    if (gesture.current || draftRef.current) {
      gesture.current = null;
      setSketch([]);
      preview(null);
      setMarquee(null);
      setSnapLines([]);
      builder.sweep(null);
    } else if (pen.length > 0) {
      setExtending(null);
      setPen([]);
      setCursor(null);
    } else if (builder.chosen.length > 0) builder.setChosen([]);
    else if (widthPoint !== null) setWidthPoint(null);
    else if (chosen.length > 0) setPoints([]);
    else if (selected.length > 0) setPicked([]);
    else if (scopeId) {
      setPicked([scopeId]);
      setScope(parentOf(asset, scopeId));
    } else finish();
  };

  /** Leaves the editor; the element takes the size of what was drawn in it. */
  const finish = () => {
    const [, , w, h] = stored.viewBox;
    const next = host ? framed(doc, host, stored, placed ?? { width: w, height: h }) : null;
    if (host && next && next.ops.length > 0) {
      run(store, [...assetOps(doc, host, next.asset), ...next.ops], "Fit to drawing");
    }
    onDone();
  };

  /** The member of the current scope that contains the element under the pointer. */
  const memberAt = (target: EventTarget | null): string | null => {
    const members = new Set(childrenOf(asset, scopeId));
    let el = target instanceof Element ? target.closest("[data-vid]") : null;
    while (el) {
      const id = el.getAttribute("data-vid")!;
      if (members.has(id)) return id;
      el = el.parentElement?.closest("[data-vid]") ?? null;
    }
    return null;
  };

  const snapOptions = (ids: readonly string[]) => {
    const [x, y, width, height] = stored.viewBox;
    const others = childrenOf(stored, scopeId)
      .filter((id) => !ids.includes(id) && !stored.nodes[id]?.hidden)
      .flatMap((id) => nodeBounds(stored, id) ?? []);
    return { candidates: [{ x, y, width, height }, ...others, ...around], threshold: 6 * unit };
  };
  const frames = (): Rect[] => {
    const [x, y, width, height] = stored.viewBox;
    return [{ x, y, width, height }, ...around];
  };
  /** Every point of the drawing in artwork coordinates, without the ones being moved. */
  const drawnPoints = (moving: { id: string; refs: readonly AnchorRef[] } | null): Point[] =>
    childrenOf(stored, scopeId)
      .flatMap((id) => leavesOf(stored, id))
      .slice(0, 60)
      .flatMap((leaf) =>
        withoutArcs(artSubpaths(stored, leaf.id)).flatMap((path, subpath) =>
          path.anchors.filter(
            (_, anchor) =>
              moving?.id !== leaf.id || !moving.refs.some((r) => samePoint(r, { subpath, anchor })),
          ),
        ),
      );

  const moveGesture = (ids: string[], start: Point): Gesture => {
    const base = selectionBounds(stored, ids);
    return {
      move(p, e) {
        let dx = p.x - start.x;
        let dy = p.y - start.y;
        if (e.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        if (snapping && base && !e.altKey) {
          const snap = snapRect({ ...base, x: base.x + dx, y: base.y + dy }, snapOptions(ids));
          dx += snap.dx;
          dy += snap.dy;
          setSnapLines(snap.lines);
        }
        if (Math.hypot(dx, dy) < 2 * unit && !draftRef.current) return;
        preview(transformNodes(stored, ids, translation(round(dx), round(dy))));
      },
      end() {
        setSnapLines([]);
        if (draftRef.current) commit(draftRef.current, "Move shape");
      },
    };
  };

  const resizeGesture = (handle: number, box: Rect): Gesture => {
    const [hx, hy] = HANDLES[handle]!;
    const fixed = { x: box.x + (1 - hx) * box.width, y: box.y + (1 - hy) * box.height };
    const grab = { x: box.x + hx * box.width, y: box.y + hy * box.height };
    return {
      move(p, e) {
        if ((e.ctrlKey || e.metaKey) && (hx === 0.5) !== (hy === 0.5)) {
          // Ctrl on a side slants instead of stretching.
          const slant: Matrix =
            hx === 0.5
              ? [1, 0, (p.x - grab.x) / (grab.y - fixed.y || 1), 1, 0, 0]
              : [1, (p.y - grab.y) / (grab.x - fixed.x || 1), 0, 1, 0, 0];
          return preview(transformNodes(stored, selected, about(fixed, slant)));
        }
        let sx = hx === 0.5 ? 1 : (p.x - fixed.x) / (grab.x - fixed.x || 1);
        let sy = hy === 0.5 ? 1 : (p.y - fixed.y) / (grab.y - fixed.y || 1);
        if (e.shiftKey && hx !== 0.5 && hy !== 0.5) sx = sy = Math.max(Math.abs(sx), Math.abs(sy));
        // Never collapse to nothing: the transform could not be undone by dragging back.
        const safe = (s: number) => (Math.abs(s) < 0.02 ? 0.02 : s);
        preview(transformNodes(stored, selected, about(fixed, scaling(safe(sx), safe(sy)))));
      },
      end() {
        if (draftRef.current) commit(draftRef.current, "Resize shape");
      },
    };
  };

  const rotateGesture = (box: Rect, start: Point): Gesture => {
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const angle = (p: Point) => (Math.atan2(p.y - centre.y, p.x - centre.x) * 180) / Math.PI;
    return {
      move(p, e) {
        let turn = angle(p) - angle(start);
        if (e.shiftKey) turn = Math.round(turn / 15) * 15;
        preview(transformNodes(stored, selected, about(centre, rotation(turn))));
      },
      end() {
        if (draftRef.current) commit(draftRef.current, "Rotate shape");
      },
    };
  };

  const pointGesture = (ref: PointRef, moving: PointRef[], start: Point): Gesture => {
    const id = pathNode!.id;
    const anchor = subpaths[ref.subpath]!.anchors[ref.anchor]!;
    const from = toArtwork(stored, id, ref.side ? (anchor[ref.side] ?? anchor) : anchor);
    const mode = pointMode(anchor);
    const others = drawnPoints({ id, refs: moving });
    return {
      move(p, e) {
        if (Math.hypot(p.x - start.x, p.y - start.y) < 2 * unit && !draftRef.current) return;
        let to = { x: from.x + p.x - start.x, y: from.y + p.y - start.y };
        const base = ref.side ? toArtwork(stored, id, anchor) : from;
        if (e.shiftKey) to = straighten(base, to);
        else if (snapping && !(e.altKey && !ref.side)) {
          const snap = snapPoint(to, frames(), others, 6 * unit);
          to = snap.point;
          setSnapLines(snap.lines);
        }
        if (!ref.side) {
          const by = { x: to.x - from.x, y: to.y - from.y };
          return preview(movePointsBy(stored, id, subpaths, moving, by));
        }
        const local = toLocal(stored, id, to);
        preview(
          withAnchors(
            stored,
            id,
            dragHandle(
              subpaths,
              ref as Required<PointRef>,
              { x: round(local.x), y: round(local.y) },
              e.altKey || mode === "free" ? "free" : mode === "mirrored" ? "mirror" : "smooth",
            ),
          ),
        );
      },
      end() {
        setSnapLines([]);
        if (draftRef.current) commit(draftRef.current, ref.side ? "Curve path" : "Move point");
        // A click without a drag means this point, not all that were chosen.
        else if (!ref.side) setPoints([ref]);
      },
    };
  };

  /** Dragging an edge bends it; a click leaves it alone. */
  const bendGesture = (start: Point): Gesture | null => {
    if (!pathNode) return null;
    const { id } = pathNode;
    const local = toLocal(stored, id, start);
    const near = nearestOnPath(subpaths, local);
    if (!near) return null;
    return {
      move(p) {
        if (Math.hypot(p.x - start.x, p.y - start.y) < 3 * unit && !draftRef.current) return;
        const to = toLocal(stored, id, p);
        const by = { x: to.x - local.x, y: to.y - local.y };
        preview(withAnchors(stored, id, bendSegment(subpaths, near, by)));
      },
      end() {
        if (draftRef.current) commit(draftRef.current, "Bend path");
        else setPoints([]);
      },
    };
  };
  /** The edge under the pointer, near enough to mean it. */
  const edgeAt = (p: Point) => {
    if (!pathNode) return null;
    const inPath = nearestOnPath(subpaths, toLocal(asset, pathNode.id, p));
    if (!inPath) return null;
    const a = toLocal(asset, pathNode.id, { x: 0, y: 0 });
    const b = toLocal(asset, pathNode.id, { x: 1, y: 0 });
    // The distance is measured in the path's own units.
    const size = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return inPath.distance / size <= 8 * unit ? inPath : null;
  };
  const addPoint = (at: { subpath: number; segment: number; t: number }) => {
    const made = addPointAt(subpaths, at);
    commit(withAnchors(stored, pathNode!.id, made.subpaths), "Add point");
    setPoints([made.ref]);
  };

  const begin = (e: React.PointerEvent, next: Gesture) => {
    gesture.current = next;
    if (svgRef.current) hold(svgRef.current, e.pointerId);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = toArt(e);
    svgRef.current?.focus();
    if (e.button === 1 || tool === "hand" || space.current) {
      e.preventDefault();
      const from = { x: e.clientX, y: e.clientY };
      moved.current = true;
      return begin(e, {
        move: (_, ev) =>
          setCamera({
            ...view,
            x: view.x - (ev.clientX - from.x) * unit,
            y: view.y - (ev.clientY - from.y) * unit,
          }),
        end() {},
      });
    }
    if (e.button !== 0) return;
    const target = e.target as Element;

    if (tool === "pen") {
      if (!penPoint(p, e.shiftKey)) return;
      const last = pen.at(-1);
      const at = penAim(p, e.shiftKey && last ? last : null);
      const placed: Anchor = { x: round(at.x), y: round(at.y), smooth: false };
      return begin(e, {
        move(free, ev) {
          if (Math.hypot(free.x - p.x, free.y - p.y) < 3 * unit) return;
          const q = ev.shiftKey ? straighten(placed, free) : free;
          setSnapLines([]);
          if (ev.altKey) {
            // Alt leaves the side before the point as it is.
            const sharp = { ...placed, out: { x: round(q.x), y: round(q.y) } };
            return setPen((list) => [
              ...list.slice(0, -1),
              { ...sharp, ...(list.at(-1)?.in && { in: list.at(-1)!.in! }) },
            ]);
          }
          // Dragging pulls a pair of mirrored curve handles out of the new point.
          const anchor = {
            ...placed,
            smooth: true,
            out: { x: round(q.x), y: round(q.y) },
            in: { x: round(2 * placed.x - q.x), y: round(2 * placed.y - q.y) },
          };
          setPen((list) => [...list.slice(0, -1), anchor]);
        },
        end() {},
      });
    }

    if (tool === "pencil") {
      let line = [p];
      setSketch(line);
      return begin(e, {
        move(q) {
          const last = line.at(-1)!;
          if (Math.hypot(q.x - last.x, q.y - last.y) < 1.5 * unit) return;
          line = [...line, q];
          setSketch(line);
        },
        end() {
          setSketch([]);
          const first = line[0]!;
          const end = line.at(-1)!;
          if (line.length < 3) return;
          const closed =
            line.length > 8 && Math.hypot(first.x - end.x, first.y - end.y) < 10 * unit;
          const path = fitCurve(steadied(line, 14 * unit), 2.2 * unit, closed);
          const id = createId("v");
          commit(
            addNode(
              stored,
              {
                id,
                type: "path",
                d: penPath(path.anchors, closed),
                stroke: newStyle(),
                strokeWidth: strokeDefault,
                fill: "none",
              },
              scopeId,
            ),
            "Draw line",
          );
          setPicked([id]);
        },
      });
    }

    if (tool === "cut") {
      const hit = memberAt(target);
      const leaf = (target.closest("[data-vid]")?.getAttribute("data-vid") ?? hit) as string | null;
      const node = leaf ? stored.nodes[leaf] : undefined;
      if (!leaf || !node || node.type === "group") return;
      const paths = withoutArcs(anchorsOf(node));
      const near = nearestOnPath(paths, toLocal(stored, leaf, p));
      if (!near) return;
      const made = addPointAt(paths, near);
      const done = splitPath(withAnchors(stored, leaf, made.subpaths), leaf, made.ref);
      if (!done) return;
      commit(done.asset, "Cut path");
      // One piece only, so that the next drag pulls the two apart.
      setPicked(done.ids.slice(-1));
      return;
    }

    if (isShapeTool(tool)) {
      let shape: VectorNode | null = null;
      return begin(e, {
        move(q, ev) {
          const line = tool === "line" || tool === "arrow";
          const to =
            ev.shiftKey && line
              ? straighten(p, q)
              : ev.shiftKey
                ? {
                    x:
                      p.x +
                      Math.sign(q.x - p.x) * Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)),
                    y:
                      p.y +
                      Math.sign(q.y - p.y) * Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)),
                  }
                : q;
          // Alt draws outwards from the middle.
          const from = ev.altKey ? { x: 2 * p.x - to.x, y: 2 * p.y - to.y } : p;
          shape = addShape(tool, from, to);
          preview(addNode(stored, shape, scopeId));
        },
        end() {
          if (!shape) {
            const half = Math.max(boxW, boxH) / 8;
            shape = addShape(
              tool,
              { x: p.x - half, y: p.y - half },
              { x: p.x + half, y: p.y + half },
            );
            preview(addNode(stored, shape, scopeId));
          }
          commit(draftRef.current!, "Draw shape");
          setPicked([shape.id]);
          setTool("select");
        },
      });
    }

    const handle = target.getAttribute("data-handle");
    const box = selectionBounds(asset, selected);
    if (handle !== null && box) {
      return begin(
        e,
        handle === "rotate" ? rotateGesture(box, p) : resizeGesture(Number(handle), box),
      );
    }

    const pointAttr = target.getAttribute("data-point");
    if (pointAttr && pathNode) {
      const [subpath, anchor, side] = pointAttr.split(":");
      const ref: PointRef = {
        subpath: Number(subpath),
        anchor: Number(anchor),
        ...(side ? { side: side as "in" | "out" } : {}),
      };
      const inside = chosen.some((c) => samePoint(c, ref));
      if (e.shiftKey && !ref.side) {
        setPoints(inside ? chosen.filter((c) => !samePoint(c, ref)) : [...chosen, ref]);
        return;
      }
      const moving = inside && !ref.side ? chosen.map(({ side: _, ...c }) => c) : [ref];
      setPoints(ref.side ? [ref] : [...moving.filter((c) => !samePoint(c, ref)), ref]);
      return begin(e, pointGesture(ref, moving, p));
    }
    if (pathNode && e.altKey) {
      const edge = edgeAt(p);
      if (edge) return addPoint(edge);
    }
    if (pathNode && edgeAt(p)) {
      const bend = bendGesture(p);
      if (bend) return begin(e, bend);
    }

    const hit = memberAt(target);
    if (hit) {
      if ((tool === "points" || tool === "width") && hit !== (pathNode ?? widthNode)?.id) {
        const inner = target.closest("[data-vid]")?.getAttribute("data-vid") ?? hit;
        const leaf = stored.nodes[inner]?.type === "group" ? hit : inner;
        setPicked([leaf]);
        setScope(parentOf(stored, leaf));
        setPoints([]);
        setWidthPoint(null);
        return;
      }
      if (tool !== "points" && tool !== "width") {
        const next = e.shiftKey
          ? selected.includes(hit)
            ? selected.filter((id) => id !== hit)
            : [...selected, hit]
          : selected.includes(hit)
            ? selected
            : [hit];
        setPicked(next);
        if (next.includes(hit)) begin(e, moveGesture(next, p));
        return;
      }
    }

    // Around the points of the open path: drag a box over them.
    if (pathNode) {
      const keep = e.shiftKey ? chosen : [];
      setPoints(keep);
      const { id } = pathNode;
      let dragged = false;
      return begin(e, {
        move(q) {
          dragged = true;
          const area = spanned(p, q);
          setMarquee(area);
          const inside = subpaths.flatMap((path, subpath) =>
            path.anchors.flatMap((a, anchor) => {
              const at = toArtwork(stored, id, a);
              return at.x >= area.x &&
                at.x <= area.x + area.width &&
                at.y >= area.y &&
                at.y <= area.y + area.height
                ? [{ subpath, anchor }]
                : [];
            }),
          );
          setPoints([...keep.filter((k) => !inside.some((i) => samePoint(i, k))), ...inside]);
        },
        end() {
          setMarquee(null);
          if (!dragged && !hit && keep.length === 0 && chosen.length === 0) setPicked([]);
        },
      });
    }

    // Empty space: drag a box to select.
    const keep = e.shiftKey ? selected : [];
    setPicked(keep);
    setPoints([]);
    let area: Rect | null = null;
    begin(e, {
      move(q) {
        area = spanned(p, q);
        setMarquee(area);
        const inside = childrenOf(stored, scopeId).filter((id) => {
          const r = nodeBounds(stored, id);
          return (
            r &&
            r.x < area!.x + area!.width &&
            r.x + r.width > area!.x &&
            r.y < area!.y + area!.height &&
            r.y + r.height > area!.y
          );
        });
        setPicked([...new Set([...keep, ...inside])]);
      },
      end: () => setMarquee(null),
    });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (gesture.current) gesture.current.move(toArt(e), e);
    else if (tool === "pen") {
      const from = pen.at(-1);
      setCursor(penAim(toArt(e), e.shiftKey && from ? from : null));
    }
  };
  const onPointerUp = () => {
    const done = gesture.current;
    gesture.current = null;
    done?.end();
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool === "pen") return finishPen(pen.slice(0, -1), false);
    if (tool === "points" && pathNode) {
      const onPoint = (e.target as Element).getAttribute("data-point");
      if (onPoint) {
        // Double-click turns a corner into a curve and back.
        const [subpath, anchor] = onPoint.split(":").map(Number) as [number, number];
        const at = subpaths[subpath]?.anchors[anchor];
        if (at) togglePoints([{ subpath, anchor }], at);
        return;
      }
      const near = edgeAt(toArt(e));
      if (near) addPoint(near);
      return;
    }
    if (tool !== "select") return;
    const hit = memberAt(e.target);
    const node = hit ? asset.nodes[hit] : undefined;
    if (node?.type === "group") {
      setScope(hit);
      setPicked([]);
    } else if (node) {
      setPicked([node.id]);
      setTool("points");
    }
  };

  const togglePoints = (refs: PointRef[], at: Anchor) => {
    const mode = pointMode(at) === "corner" || pointMode(at) === "free" ? "smooth" : "corner";
    commit(withAnchors(stored, pathNode!.id, setPointMode(subpaths, refs, mode)), "Change point");
  };

  const adjusted = (kind: AdjustKind) =>
    adjusting?.kind === kind && adjusting.after === stored ? adjusting.value : 0;
  /** Sliders that always start from the shape as it was when the slider was first touched. */
  const adjust = async (kind: AdjustKind, value: number) => {
    setNotice(null);
    const going = adjusting?.kind === kind && adjusting.after === stored ? adjusting : null;
    const from = going ?? {
      base: stored,
      ids: kind === "round" ? [pathNode!.id] : selected,
      points: chosen,
      key: ++adjustments,
    };
    let next = from.base;
    if (kind === "round") {
      const id = from.ids[0]!;
      const paths = withoutArcs(anchorsOf(from.base.nodes[id] as Leaf));
      next = value > 0 ? withAnchors(next, id, roundPoints(paths, from.points, value)) : next;
    } else if (kind === "skewX" || kind === "skewY") {
      const box = selectionBounds(from.base, from.ids);
      const k = Math.tan((value * Math.PI) / 180);
      const slant: Matrix = kind === "skewX" ? [1, 0, -k, 1, 0, 0] : [1, k, 0, 1, 0, 0];
      if (box && value) {
        const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        next = transformNodes(next, from.ids, about(centre, slant));
      }
    } else if (kind === "simplify") {
      const longest = Math.max(boxW, boxH);
      for (const leaf of from.ids.flatMap((id) => leavesOf(from.base, id))) {
        if (value > 0) {
          const error = longest * 0.0005 * 1.06 ** value;
          next = withAnchors(next, leaf.id, simplifyPath(anchorsOf(leaf), error));
        }
      }
    } else {
      const { offsetShape } = await loadBoolean();
      for (const leaf of from.ids.flatMap((id) => leavesOf(from.base, id))) {
        if (value === 0) continue;
        const made = offsetShape(leaf, value, leaf.strokeLinejoin ?? "round");
        if (!made.ok) return setNotice(made.reason);
        next = {
          ...next,
          nodes: { ...next.nodes, [leaf.id]: { ...asPath(leaf), d: made.d, fillRule: "evenodd" } },
        };
      }
    }
    const labels = {
      round: "Round corner",
      offset: "Offset path",
      simplify: "Simplify path",
      skewX: "Slant shape",
      skewY: "Slant shape",
    };
    commit(next, labels[kind], `${kind}-${from.key}`);
    const after = store.getState().doc.assets[assetId] as VectorAsset;
    setAdjusting({ ...from, kind, value, after });
  };

  const loadBoolean = async () => {
    // The geometry library is only fetched when shapes are first combined.
    boolean.current ??= await import("@rune/graphics/boolean");
    return boolean.current;
  };
  const outline = async () => {
    const { outlineStroke } = await loadBoolean();
    let next = stored;
    for (const leaf of selected.flatMap((id) => leavesOf(stored, id))) {
      if (leaf.brush) {
        next = expandLine(next, leaf.id);
        continue;
      }
      const d = leaf.stroke && leaf.stroke !== "none" ? outlineStroke(leaf) : null;
      if (!d) continue;
      const {
        stroke,
        strokeWidth: _w,
        strokeLinecap: _c,
        strokeLinejoin: _j,
        strokeDash: _d,
        strokeStart: _s,
        strokeEnd: _e,
        strokeEndSize: _z,
        strokeTaper: _t,
        strokeProfile: _p,
        ...rest
      } = asPath(leaf);
      const area = { ...rest, d, fill: stroke!, fillRule: "evenodd" as const };
      delete area.fillGradient;
      if (leaf.type === "line" || leaf.fill === "none") {
        next = { ...next, nodes: { ...next.nodes, [leaf.id]: area } };
        continue;
      }
      // A filled shape keeps its fill; the outline lies on top of it.
      const id = createId("v");
      const parent = parentOf(next, leaf.id);
      const kept = { ...leaf, stroke: "none" as const } as VectorNode;
      next = addNode(
        { ...next, nodes: { ...next.nodes, [leaf.id]: kept } },
        { ...area, id },
        parent,
      );
    }
    if (next !== stored) commit(next, "Outline line");
  };
  const reverse = () => {
    const next = selected
      .flatMap((id) => leavesOf(stored, id))
      .reduce((acc, leaf) => {
        const paths = anchorsOf(leaf).map((path) => ({
          ...path,
          anchors: reverseAnchors(path.anchors),
        }));
        const next = withAnchors(acc, leaf.id, paths);
        // Turned round, the line looks as before.
        return leaf.strokeProfile || leaf.strokeTaper
          ? withProfile(next, leaf.id, reverseProfile(profileOf(leaf)))
          : next;
      }, stored);
    commit(next, "Reverse path");
  };

  const remove = () => {
    commit(removeNodes(stored, selected), "Delete shape");
    setPicked([]);
  };
  const duplicate = () => {
    const step = Math.max(boxW, boxH) / 25;
    const result = duplicateNodes(stored, selected, { x: step, y: step });
    commit(result.asset, "Duplicate shape");
    setPicked(result.ids);
  };
  const group = () => {
    const result = groupNodes(stored, selected);
    commit(result.asset, "Group shapes");
    setPicked(result.ids);
  };
  const ungroup = () => {
    const result = ungroupNodes(stored, selected);
    commit(result.asset, "Ungroup shapes");
    setPicked(result.ids);
  };

  const combineWith = (module: BooleanModule, kind: Combine) => {
    if (kind === "divide") {
      const done = module.divideShapes(stored, selected);
      return done.ok ? done : { ...done, ids: [] };
    }
    const done = module.combineShapes(stored, selected, kind);
    return done.ok ? { ...done, ids: [done.id] } : { ...done, ids: [] };
  };
  const combine = async (kind: Combine) => {
    setNotice(null);
    const result = combineWith(await loadBoolean(), kind);
    if (!result.ok) return setNotice(result.reason);
    commit(result.asset, `${COMBINES.find((b) => b[0] === kind)![1]} shapes`);
    setPicked(result.ids);
  };
  /** Shows what a button would do while the pointer rests on it. */
  const tryCombine = async (kind: Combine) => {
    const result = combineWith(await loadBoolean(), kind);
    setCombined(result.ok ? result.asset : null);
  };
  const join = () => {
    const next = joinPaths(stored, selected);
    if (!next) return;
    commit(next, "Join paths");
    setPicked(selected.filter((id) => next.nodes[id]));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest("input, select, textarea")) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const step = arrow(e.key);
    const handled = () => {
      e.preventDefault();
      e.stopPropagation();
    };
    if (e.key === "Escape") {
      handled();
      return cancel();
    }
    if (e.key === " " && target === (svgRef.current as unknown)) {
      handled();
      if (tool === "pen") return void penPoint(cursor ?? { x: view.x, y: view.y });
      space.current = true;
      return;
    }
    if (mod && key === "a") {
      handled();
      if (pathNode) {
        return setPoints(
          subpaths.flatMap((path, subpath) =>
            path.anchors.map((_, anchor) => ({ subpath, anchor })),
          ),
        );
      }
      return setPicked(childrenOf(asset, scopeId));
    }
    if (mod && key === "d" && selected.length) {
      handled();
      return duplicate();
    }
    if (mod && key === "g") {
      handled();
      return e.shiftKey ? ungroup() : group();
    }
    if (mod) return;
    if (key === "+" || key === "=") return zoomBy(1.25);
    if (key === "-") return zoomBy(0.8);
    if (key === "0") return fit();
    if (pen.length > 0 && e.key === "Enter") {
      handled();
      return finishPen(pen, false);
    }
    if (pen.length > 0 && (e.key === "Backspace" || e.key === "Delete")) {
      handled();
      return setPen(pen.slice(0, -1));
    }
    if (widthNode && widthPoint !== null) {
      const done = widthByKey(profileOf(widthNode), widthPoint, "middle", e);
      if (done) {
        handled();
        setWidthPoint(done.index);
        return commit(withProfile(stored, widthNode.id, done.profile), done.label, done.key);
      }
    }
    const next = TOOLS.find((t) => t.key === key);
    if (next) {
      handled();
      return pickTool(next.id);
    }
    if (tool === "pen") {
      if (e.key === "Enter") {
        handled();
        return void penPoint(cursor ?? { x: view.x, y: view.y });
      }
      if (step) {
        // Keyboard drawing: the arrows move a cursor, Enter drops a point there.
        handled();
        const by = (e.shiftKey ? 40 : 8) * unit;
        const from = cursor ?? pen.at(-1) ?? { x: view.x, y: view.y };
        setCursor({ x: from.x + step.x * by, y: from.y + step.y * by });
      }
      return;
    }
    if (isShapeTool(tool) && e.key === "Enter") {
      handled();
      const half = Math.max(boxW, boxH) / 8;
      const shape = addShape(
        tool,
        { x: view.x - half, y: view.y - half },
        { x: view.x + half, y: view.y + half },
      );
      commit(addNode(stored, shape, scopeId), "Draw shape");
      setPicked([shape.id]);
      return setTool("select");
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      handled();
      if (pathNode && chosen.length > 0) {
        commit(withAnchors(stored, pathNode.id, deletePoints(subpaths, chosen)), "Delete point");
        return setPoints([]);
      }
      if (selected.length) remove();
      return;
    }
    if (key === "s" && pathNode && point) {
      handled();
      const at = subpaths[point.subpath]?.anchors[point.anchor];
      if (at) togglePoints(chosen, at);
      return;
    }
    if (step && selected.length) {
      handled();
      const by = (e.shiftKey ? 10 : 1) * round(Math.max(boxW, boxH) / 200 || 1);
      if (pathNode && point) {
        const delta = { x: step.x * by, y: step.y * by };
        const anchor = subpaths[point.subpath]?.anchors[point.anchor];
        const from = point.side && anchor?.[point.side];
        if (point.side && !from) return;
        const next = from
          ? (() => {
              const art = toArtwork(stored, pathNode.id, from);
              const to = toLocal(stored, pathNode.id, { x: art.x + delta.x, y: art.y + delta.y });
              const mode = pointMode(anchor!);
              return withAnchors(
                stored,
                pathNode.id,
                dragHandle(
                  subpaths,
                  point as Required<PointRef>,
                  to,
                  mode === "free" ? "free" : mode === "mirrored" ? "mirror" : "smooth",
                ),
              );
            })()
          : movePointsBy(stored, pathNode.id, subpaths, chosen, delta);
        return commit(next, "Move point", "point");
      }
      return commit(
        transformNodes(stored, selected, translation(step.x * by, step.y * by)),
        "Move shape",
        "nudge",
      );
    }
    if ((e.key === "[" || e.key === "]") && selected.length) {
      handled();
      const front = e.key === "]";
      commit(
        reorder(
          stored,
          selected,
          e.shiftKey ? (front ? "front" : "back") : front ? "forward" : "backward",
        ),
        "Change order",
      );
    }
  };

  const pickTool = (next: VectorTool) => {
    setTool(next);
    setPoints([]);
    setWidthPoint(null);
    setPen([]);
    setExtending(null);
    setCursor(null);
    setSnapLines([]);
    // The points of what is selected; of the first shape when there is a choice.
    if (next === "points" || next === "width") {
      const leaf = selected.flatMap((id) => leavesOf(stored, id))[0];
      const only = childrenOf(stored, scopeId);
      const target = leaf ?? (only.length === 1 ? leavesOf(stored, only[0]!)[0] : undefined);
      if (target) {
        setPicked([target.id]);
        setScope(parentOf(stored, target.id));
      }
    }
    svgRef.current?.focus();
  };

  const ground = Object.values(doc.dna.color).find((c) => c.role === "bg")?.value ?? "#ffffff";
  const uses = assetUses(doc, assetId);
  const current = nodeSelection ? doc.nodes[nodeSelection] : undefined;
  const asButtonIcon = current?.type === "button" && current.props.icon?.assetId === assetId;
  const canSplit =
    uses > 1 &&
    (asButtonIcon ||
      ((current?.type === "vector" || current?.type === "icon") &&
        current.props.assetId === assetId));
  const makeUnique = () => {
    const copy = { ...stored, id: createId("a"), name: `${stored.name} copy`.slice(0, 120) };
    const ok = run(
      store,
      [
        { type: "asset.add", params: { asset: copy } },
        {
          type: "node.updateProps",
          params: {
            nodeId: current!.id,
            props: asButtonIcon
              ? {
                  icon: {
                    ...(current as { props: { icon?: object } }).props.icon,
                    assetId: copy.id,
                  },
                }
              : { assetId: copy.id },
          },
        },
      ],
      "Make a unique copy",
    );
    if (ok) store.getState().editVector(copy.id);
  };

  const ends =
    pathNode && chosen.length === 2
      ? chosen.filter((c) => {
          const path = subpaths[c.subpath];
          return path && !path.closed && (c.anchor === 0 || c.anchor === path.anchors.length - 1);
        })
      : [];
  const joinPoints = () => {
    const [a, b] = ends as [PointRef, PointRef];
    if (a.subpath === b.subpath) {
      const next = subpaths.map((p, i) => (i === a.subpath ? { ...p, closed: true } : p));
      commit(withAnchors(stored, pathNode!.id, next), "Join ends");
    } else {
      const endOf = (c: PointRef): PathEnd => ({
        id: pathNode!.id,
        subpath: c.subpath,
        end: c.anchor === 0 ? "start" : "end",
      });
      const from = endOf(a);
      const base = withAnchors(stored, pathNode!.id, subpaths);
      commit(extendPath(base, from, anchorsFrom(base, from), false, endOf(b)), "Join ends");
    }
    setPoints([]);
  };
  const leaves = selected.flatMap((id) => leavesOf(asset, id));
  // Members of a combined shape are not drawn themselves; their outlines show while inside it.
  const inCombined = (() => {
    for (let id = scopeId; id; id = parentOf(asset, id)) {
      const node = asset.nodes[id];
      if (node?.type === "group" && node.combine) return id;
    }
    return null;
  })();

  const openPaths = selected
    .flatMap((id) => artSubpaths(asset, id))
    .filter((path) => !path.closed).length;
  const box = tool === "select" ? selectionBounds(asset, selected) : null;
  const [vx, vy, vw, vh] = asset.viewBox;
  const cursorLabel = tool === "pen" ? (cursor ?? { x: view.x, y: view.y }) : null;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keyboard commands for the drawing surface and its panels
    <div
      className="ve"
      data-testid="vector-editor"
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key === " ") space.current = false;
      }}
    >
      <header className="ve-bar">
        <Button variant="primary" onPress={finish}>
          Done
        </Button>
        <strong className="ve-name" title={stored.name}>
          {stored.name}
        </strong>
        <span className="ve-divider" />
        <IconButton icon={Shapes} label="Add shape or icon" onPress={() => setLibrary(true)} />
        {selected.length > 0 ? (
          <>
            <IconButton icon={Copy} label="Duplicate" shortcut="Ctrl+D" onPress={duplicate} />
            <IconButton icon={Trash2} label="Delete" shortcut="Del" onPress={remove} />
            <IconButton
              icon={Group}
              label="Group"
              shortcut="Ctrl+G"
              isDisabled={selected.length < 2}
              onPress={group}
            />
            <IconButton
              icon={Ungroup}
              label="Ungroup"
              shortcut="Ctrl+Shift+G"
              isDisabled={editable?.type !== "group"}
              onPress={ungroup}
            />
          </>
        ) : null}
        {selected.length > 1 && tool === "select" ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: leaving the buttons ends their preview
          <span
            className="ve-zoomgroup"
            onPointerLeave={() => setCombined(null)}
            onBlur={() => setCombined(null)}
          >
            {COMBINES.map(([kind, text, icon]) => (
              // biome-ignore lint/a11y/noStaticElementInteractions: a preview beside the button's own action
              <span
                key={kind}
                onPointerEnter={() => void tryCombine(kind)}
                onFocus={() => void tryCombine(kind)}
              >
                <IconButton icon={icon} label={text} onPress={() => void combine(kind)} />
              </span>
            ))}
          </span>
        ) : null}
        {tool === "select" && joinPaths(stored, selected) ? (
          <IconButton
            icon={Spline}
            label={openPaths === 1 ? "Close path" : "Join paths"}
            onPress={join}
          />
        ) : null}
        {pen.length > 0 ? (
          <>
            <Button
              variant="primary"
              onPress={() => finishPen(pen, false)}
              isDisabled={pen.length < 2}
            >
              Finish path
            </Button>
            <Button onPress={() => finishPen(pen, true)} isDisabled={pen.length < 3}>
              Close path
            </Button>
          </>
        ) : null}
        <span className="ve-spacer" />
        {host ? (
          <IconButton
            icon={showPage ? Layers2 : Eye}
            label="Show page"
            aria-pressed={showPage}
            onPress={() => setShowPage((v) => !v)}
          />
        ) : null}
        <IconButton
          icon={Magnet}
          label="Snap"
          aria-pressed={snapping}
          onPress={() => setSnapping((v) => !v)}
        />
        <span className="ve-zoomgroup">
          <IconButton icon={Minus} label="Zoom out artwork" onPress={() => zoomBy(0.8)} />
          <span className="ve-zoom">{Math.round(view.zoom * 100)}%</span>
          <IconButton icon={Plus} label="Zoom in artwork" onPress={() => zoomBy(1.25)} />
          <IconButton icon={Maximize} label="Fit artwork" shortcut="0" onPress={() => fit()} />
        </span>
        <IconButton
          icon={Keyboard}
          label="Keyboard shortcuts"
          aria-expanded={help}
          onPress={() => setHelp((v) => !v)}
        />
      </header>
      {help ? (
        <dl className="ve-help">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys}>
              <dt>
                <kbd className="ve-kbd">{writtenKeys(keys)}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {library ? (
        <Suspense fallback={null}>
          <LibraryDialog
            onClose={() => setLibrary(false)}
            onPick={(picked) => {
              const added = fitInto(stored, picked, scopeId);
              commit(added.asset, "Add shape");
              setPicked([added.id]);
              setTool("select");
              setLibrary(false);
            }}
          />
        </Suspense>
      ) : null}
      {notice ? (
        <div className="ve-note" role="alert">
          <span>{notice}</span>
          <Button onPress={() => setNotice(null)}>Dismiss</Button>
        </div>
      ) : null}
      {uses > 1 ? (
        <div className="ve-note" role="note">
          <span>Used in {uses} places. Edits change all of them.</span>
          {canSplit ? <Button onPress={makeUnique}>Make a unique copy</Button> : null}
        </div>
      ) : null}
      <div className="ve-body">
        <ToolRail tool={tool} onChange={pickTool} />
        <div className="ve-stage" ref={stageRef}>
          {host && showPage ? (
            <PageBehind
              nodeId={host}
              frame={page}
              camera={{ x: origin.x, y: origin.y, zoom: view.zoom }}
              onPlaced={setPlaced}
            />
          ) : null}
          <svg
            ref={svgRef}
            className="ve-svg"
            data-tool={tool}
            viewBox={`${origin.x} ${origin.y} ${size.w * unit} ${size.h * unit}`}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the drawing surface takes the keyboard commands
            tabIndex={0}
            role="application"
            aria-label="Drawing area. Arrow keys move the selection; Escape cancels."
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={cancel}
            onDoubleClick={onDoubleClick}
            onMouseDown={(e) => {
              // Focus follows the choice of points, not the other way round.
              if ((e.target as Element).hasAttribute("data-point")) e.preventDefault();
            }}
          >
            {page && showPage ? null : (
              <rect
                className="ve-paper"
                style={{ fill: ground }}
                x={vx}
                y={vy}
                width={vw}
                height={vh}
              />
            )}
            <Artwork asset={combined ?? asset} dna={doc.dna} hitWidth={10} />
            {inCombined
              ? leavesOf(asset, inCombined).map((leaf) => (
                  <path
                    key={leaf.id}
                    data-vid={leaf.id}
                    className="ve-member"
                    d={serializePath(shapeSegments(leaf))}
                    transform={`matrix(${multiply(parentMatrix(asset, leaf.id), matrixOf(leaf.transform)).join(" ")})`}
                  />
                ))
              : null}
            <rect className="ve-frame" x={vx} y={vy} width={vw} height={vh} />
            {snapLines.map((l) => (
              <line
                key={`${l.axis}${l.position}`}
                className="ve-snap"
                x1={l.axis === "x" ? l.position : l.from}
                x2={l.axis === "x" ? l.position : l.to}
                y1={l.axis === "y" ? l.position : l.from}
                y2={l.axis === "y" ? l.position : l.to}
              />
            ))}
            {marquee ? <rect className="ve-marquee" {...marquee} /> : null}
            {tool !== "select"
              ? selected.map((id) => {
                  const r = nodeBounds(asset, id);
                  return r ? <rect key={id} className="ve-outline" {...r} /> : null;
                })
              : null}
            {box ? (
              <g>
                <rect className="ve-outline" {...box} />
                <line
                  className="ve-outline"
                  x1={box.x + box.width / 2}
                  x2={box.x + box.width / 2}
                  y1={box.y}
                  y2={box.y - 20 * unit}
                />
                <circle
                  className="ve-handle"
                  data-handle="rotate"
                  data-testid="rotate-handle"
                  cx={box.x + box.width / 2}
                  cy={box.y - 20 * unit}
                  r={5 * unit}
                />
                {HANDLES.map(([hx, hy], i) => (
                  <rect
                    key={HANDLE_NAMES[i]}
                    className="ve-handle"
                    data-handle={i}
                    data-testid={`handle ${HANDLE_NAMES[i]}`}
                    x={box.x + hx * box.width - 4 * unit}
                    y={box.y + hy * box.height - 4 * unit}
                    width={8 * unit}
                    height={8 * unit}
                  />
                ))}
              </g>
            ) : null}
            {pathNode
              ? subpaths.map((path, s) =>
                  path.anchors.map((anchor, a) => {
                    const at = toArtwork(asset, pathNode.id, anchor);
                    const isChosen = chosen.some((c) => samePoint(c, { subpath: s, anchor: a }));
                    const beside = chosen.some(
                      (c) => c.subpath === s && Math.abs(c.anchor - a) === 1,
                    );
                    const name = `Point ${a + 1} of ${path.anchors.length}${
                      anchor.smooth ? ", smooth" : ""
                    }`;
                    return (
                      // biome-ignore lint/suspicious/noArrayIndexKey: anchors are identified by position
                      <g key={`${s}:${a}`}>
                        {(["in", "out"] as const).map((side) => {
                          const h = anchor[side];
                          if (!h || !(isChosen || beside)) return null;
                          const to = toArtwork(asset, pathNode.id, h);
                          return (
                            <g key={side}>
                              <line className="ve-arm" x1={at.x} y1={at.y} x2={to.x} y2={to.y} />
                              {/* biome-ignore lint/a11y/useSemanticElements: an SVG shape cannot be a button element */}
                              <circle
                                className="ve-knob"
                                data-point={`${s}:${a}:${side}`}
                                tabIndex={0}
                                role="button"
                                aria-label={`Curve handle ${side === "in" ? "before" : "after"} ${name}`}
                                onFocus={() => setPoint({ subpath: s, anchor: a, side })}
                                cx={to.x}
                                cy={to.y}
                                r={3.5 * unit}
                              />
                            </g>
                          );
                        })}
                        {/* biome-ignore lint/a11y/useSemanticElements: an SVG shape cannot be a button element */}
                        <rect
                          className="ve-anchor"
                          data-point={`${s}:${a}`}
                          data-chosen={isChosen || undefined}
                          tabIndex={0}
                          role="button"
                          aria-label={name}
                          onFocus={() => {
                            if (!isChosen) setPoint({ subpath: s, anchor: a });
                          }}
                          x={at.x - 4 * unit}
                          y={at.y - 4 * unit}
                          width={8 * unit}
                          height={8 * unit}
                          rx={anchor.smooth ? 4 * unit : 0}
                        />
                      </g>
                    );
                  }),
                )
              : null}
            {tool === "build" ? (
              <BuildTool
                builder={builder}
                asset={stored}
                matrix={
                  scopeId
                    ? multiply(
                        parentMatrix(stored, scopeId),
                        matrixOf(stored.nodes[scopeId]?.transform),
                      )
                    : IDENTITY
                }
                onBegin={begin}
              />
            ) : null}
            {widthNode ? (
              <WidthTool
                asset={asset}
                stored={stored}
                id={widthNode.id}
                unit={unit}
                chosen={widthPoint}
                onChoose={setWidthPoint}
                toArt={toArt}
                onBegin={begin}
                preview={preview}
                commit={commit}
              />
            ) : null}
            {pen.length > 0 ? (
              <>
                <path
                  className="ve-pen"
                  d={penPath(
                    cursor ? [...pen, { ...cursor, smooth: false }] : [...pen, pen.at(-1)!],
                    false,
                  )}
                />
                {pen.at(-1)?.out ? <PenHandles anchor={pen.at(-1)!} unit={unit} /> : null}
                {pen.map((a, i) => (
                  <circle
                    // biome-ignore lint/suspicious/noArrayIndexKey: points are only appended
                    key={i}
                    className="ve-anchor"
                    data-chosen={
                      (i === 0 &&
                        pen.length > 2 &&
                        cursor &&
                        Math.hypot(cursor.x - a.x, cursor.y - a.y) <= 8 * unit) ||
                      undefined
                    }
                    cx={a.x}
                    cy={a.y}
                    r={4 * unit}
                  />
                ))}
              </>
            ) : null}
            {sketch.length > 1 ? (
              <polyline
                className="ve-sketch"
                points={sketch.map((p) => `${p.x},${p.y}`).join(" ")}
                style={{ stroke: colorOf(doc.dna, newStyle(), "#000000") }}
                strokeWidth={strokeDefault}
              />
            ) : null}
            {cursorLabel && cursor ? (
              <circle className="ve-cursor" cx={cursor.x} cy={cursor.y} r={4 * unit} />
            ) : null}
          </svg>
          {asset.rootIds.length === 0 && pen.length === 0 && !draft && sketch.length === 0 ? (
            <div className="ve-start">
              <h2>Start drawing</h2>
              <div>
                <Button onPress={() => pickTool("pen")}>
                  <PenTool size={16} aria-hidden /> Pen
                </Button>
                <Button onPress={() => pickTool("rect")}>
                  <Square size={16} aria-hidden /> Rectangle
                </Button>
                <Button onPress={() => pickTool("ellipse")}>
                  <Circle size={16} aria-hidden /> Ellipse
                </Button>
                <Button onPress={() => setLibrary(true)}>
                  <Shapes size={16} aria-hidden /> Library
                </Button>
              </div>
            </div>
          ) : null}
          <TouchBar />
        </div>
        <SidePanel
          lead={
            widthNode ? (
              <WidthPointSection
                asset={asset}
                id={widthNode.id}
                chosen={widthPoint}
                onChoose={setWidthPoint}
                commit={commit}
              />
            ) : tool === "build" ? (
              <BuildSection builder={builder} />
            ) : null
          }
          asset={asset}
          selected={selected}
          scopeId={scopeId}
          points={chosen}
          subpaths={subpaths}
          pathId={pathNode?.id ?? null}
          adjusted={adjusted}
          onAdjust={(kind, value) => void adjust(kind, value)}
          onSelect={(ids, parent) => {
            setScope(parent);
            setPicked(ids);
            setPoints([]);
          }}
          onPoints={setPoints}
          commit={commit}
          onEditPoints={() => pickTool("points")}
          onSplit={() => {
            if (!pathNode || !point) return;
            const cut = splitPath(withAnchors(stored, pathNode.id, subpaths), pathNode.id, point);
            if (!cut) return setNotice("Pick a point between the two ends to split there");
            commit(cut.asset, "Split path");
            setPicked(cut.ids);
            setPoints([]);
            if (cut.ids.length > 1) setTool("select");
          }}
          onAddPoint={() => {
            const path = point && subpaths[point.subpath];
            if (!point || !path) return;
            const sides = path.closed ? path.anchors.length : path.anchors.length - 1;
            addPoint({
              subpath: point.subpath,
              segment: Math.min(point.anchor, sides - 1),
              t: 0.5,
            });
          }}
          onJoinPoints={ends.length === 2 ? joinPoints : null}
          onOutline={
            leaves.some((l) => l.stroke && l.stroke !== "none" && l.strokeWidth !== 0)
              ? () => void outline()
              : null
          }
          onReverse={leaves.length > 0 ? reverse : null}
        />
      </div>
    </div>
  );
}

/** The two handles of the pen point that is being drawn. */
function PenHandles({ anchor, unit }: { anchor: Anchor; unit: number }) {
  return (
    <>
      {([anchor.in, anchor.out] as (Point | undefined)[]).map((h, i) =>
        h ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: before and after, always in this order
          <g key={i}>
            <line className="ve-arm" x1={anchor.x} y1={anchor.y} x2={h.x} y2={h.y} />
            <circle className="ve-knob" cx={h.x} cy={h.y} r={3.5 * unit} />
          </g>
        ) : null,
      )}
    </>
  );
}
