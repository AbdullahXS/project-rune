/**
 * Edit mode for one vector asset. Gestures change a local draft that is drawn live; releasing
 * commits it as a single `asset.replace`, and Escape drops it.
 */
import { createId, type VectorAsset, type VectorNode } from "@rune/document";
import {
  type Anchor,
  deletePoint,
  moveHandle,
  movePoint,
  multiply,
  nearestOnPath,
  type Point,
  type Rect,
  rotation,
  type SnapLine,
  scaling,
  snapRect,
  toggleSmooth,
  translation,
} from "@rune/graphics";
import type { BooleanKind } from "@rune/graphics/boolean";
import {
  ArrowLeft,
  Circle,
  Copy,
  Group,
  Keyboard,
  Magnet,
  Maximize,
  Minus,
  PenTool,
  Plus,
  Shapes,
  Spline,
  Square,
  SquaresExclude,
  SquaresIntersect,
  SquaresSubtract,
  SquaresUnite,
  Trash2,
  Ungroup,
} from "lucide-react";
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { run } from "../commands.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Artwork } from "./Artwork.tsx";
import { fitInto } from "./library.ts";
import {
  addNode,
  addPointAfter,
  anchorsOf,
  assetUses,
  childrenOf,
  duplicateNodes,
  groupNodes,
  nodeBounds,
  type PathNode,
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
import {
  anchorsFrom,
  artSubpaths,
  endAt,
  extendPath,
  joinPaths,
  type PathEnd,
  splitPath,
} from "./path-ops.ts";
import { SidePanel } from "./SidePanel.tsx";
import { TOOLS, ToolRail, type VectorTool } from "./ToolRail.tsx";
import "./vector.css";

const BOOLEANS = [
  ["union", "Union", SquaresUnite],
  ["subtract", "Subtract", SquaresSubtract],
  ["intersect", "Intersect", SquaresIntersect],
  ["exclude", "Exclude", SquaresExclude],
] as const;

interface Camera {
  x: number;
  y: number;
  zoom: number;
}
interface Gesture {
  move(p: Point, e: PointerEvent | React.PointerEvent): void;
  end(): void;
}
/** An anchor or one of its handles, in the path being edited. */
interface PointRef {
  subpath: number;
  anchor: number;
  side?: "in" | "out";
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

const LibraryDialog = lazy(() => import("./LibraryDialog.tsx"));

const SHORTCUTS: [string, string][] = [
  ["V A P R O L H", "Pick a tool"],
  ["Arrows", "Move the selection (Shift: further)"],
  ["Ctrl+A / Ctrl+D", "Select all / duplicate"],
  ["Ctrl+G / Ctrl+Shift+G", "Group / ungroup"],
  ["[ and ]", "Send backward / bring forward"],
  ["Space + drag", "Pan; wheel zooms"],
  ["S", "Smooth or corner point"],
  ["Enter / Esc", "Finish / cancel"],
];

export default function VectorEditor({ assetId, onDone }: { assetId: string; onDone: () => void }) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const nodeSelection = useEditor((s) => s.selection);
  const stored = doc.assets[assetId] as VectorAsset | undefined;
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
  const [point, setPoint] = useState<PointRef | null>(null);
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

  const preview = (next: VectorAsset | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const commit = (next: VectorAsset, label = "Edit shape", coalesce?: string) => {
    preview(null);
    run(
      store,
      [{ type: "asset.replace", params: { asset: next } }],
      label,
      coalesce && `vector:${assetId}:${coalesce}`,
    );
  };

  // Ids can disappear through undo, ungrouping or deleting.
  const selected = picked.filter((id) => asset?.nodes[id]);
  const scopeId = scope && asset?.nodes[scope] ? scope : null;
  const editable =
    selected.length === 1 ? (asset?.nodes[selected[0]!] as VectorNode | undefined) : undefined;
  const pathNode = tool === "points" && editable?.type === "path" ? (editable as PathNode) : null;
  const subpaths = useMemo(() => (pathNode ? anchorsOf(pathNode) : []), [pathNode]);

  const fit = (target = asset, box = size) => {
    if (!target) return;
    const [x, y, w, h] = target.viewBox;
    const zoom = Math.min((box.w - 64) / (w || 1), (box.h - 64) / (h || 1));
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: fit once the stage has been measured
  useEffect(() => {
    if (!camera) fit();
  }, [size]);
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
    setCamera({ zoom, x: p.x + (view.x - p.x) * k, y: p.y + (view.y - p.y) * k });
  };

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

  if (!asset || !stored) return null;

  const newStyle = () => {
    const accent =
      Object.entries(doc.dna.color).find(([, c]) => c.role === "accent")?.[0] ??
      Object.keys(doc.dna.color)[0] ??
      "accent";
    return { token: `color.${accent}` };
  };
  const [, , boxW, boxH] = asset.viewBox;
  const strokeDefault = round(Math.max(boxW, boxH) / 60) || 1;

  const addShape = (kind: "rect" | "ellipse" | "line", a: Point, b: Point): VectorNode => {
    const id = createId("v");
    const x = round(Math.min(a.x, b.x));
    const y = round(Math.min(a.y, b.y));
    const width = round(Math.abs(b.x - a.x));
    const height = round(Math.abs(b.y - a.y));
    if (kind === "line") {
      return {
        id,
        type: "line",
        x1: round(a.x),
        y1: round(a.y),
        x2: round(b.x),
        y2: round(b.y),
        stroke: newStyle(),
        strokeWidth: strokeDefault,
      };
    }
    return kind === "rect"
      ? { id, type: "rect", x, y, width, height, fill: newStyle() }
      : {
          id,
          type: "ellipse",
          cx: round(x + width / 2),
          cy: round(y + height / 2),
          rx: round(width / 2),
          ry: round(height / 2),
          fill: newStyle(),
        };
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
  const penPoint = (p: Point): boolean => {
    const reach = 8 * unit;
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

  const cancel = () => {
    if (gesture.current || draftRef.current) {
      gesture.current = null;
      preview(null);
      setMarquee(null);
      setSnapLines([]);
    } else if (pen.length > 0) {
      setExtending(null);
      setPen([]);
      setCursor(null);
    } else if (point) setPoint(null);
    else if (selected.length > 0) setPicked([]);
    else if (scopeId) {
      setPicked([scopeId]);
      setScope(parentOf(asset, scopeId));
    } else onDone();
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
    return { candidates: [{ x, y, width, height }, ...others], threshold: 6 * unit };
  };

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

  const pointGesture = (ref: PointRef): Gesture => ({
    move(p) {
      const local = toLocal(stored, pathNode!.id, p);
      const to = { x: round(local.x), y: round(local.y) };
      const next = ref.side
        ? moveHandle(subpaths, ref, ref.side, to)
        : movePoint(subpaths, ref, to);
      preview(withAnchors(stored, pathNode!.id, next));
    },
    end() {
      if (draftRef.current) commit(draftRef.current, ref.side ? "Curve path" : "Move point");
    },
  });

  const begin = (e: React.PointerEvent, next: Gesture) => {
    gesture.current = next;
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = toArt(e);
    svgRef.current?.focus();
    if (e.button === 1 || tool === "hand" || space.current) {
      e.preventDefault();
      const from = { x: e.clientX, y: e.clientY };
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
      if (!penPoint(p)) return;
      const placed: Anchor = { x: round(p.x), y: round(p.y), smooth: false };
      return begin(e, {
        move(q) {
          if (Math.hypot(q.x - p.x, q.y - p.y) < 3 * unit) return;
          // Dragging pulls a pair of mirrored curve handles out of the new point.
          const anchor = {
            ...placed,
            smooth: true,
            out: { x: round(q.x), y: round(q.y) },
            in: { x: round(2 * p.x - q.x), y: round(2 * p.y - q.y) },
          };
          setPen((list) => [...list.slice(0, -1), anchor]);
        },
        end() {},
      });
    }

    if (tool === "rect" || tool === "ellipse" || tool === "line") {
      let shape: VectorNode | null = null;
      return begin(e, {
        move(q, ev) {
          const to = ev.shiftKey
            ? {
                x: p.x + Math.sign(q.x - p.x) * Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)),
                y: p.y + Math.sign(q.y - p.y) * Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)),
              }
            : q;
          shape = addShape(tool, p, to);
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
      setPoint(ref);
      return begin(e, pointGesture(ref));
    }

    const hit = memberAt(target);
    if (hit) {
      if (tool === "points") {
        setPicked([hit]);
        setPoint(null);
        return;
      }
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

    // Empty space: drag a box to select.
    const keep = e.shiftKey ? selected : [];
    setPicked(keep);
    setPoint(null);
    let area: Rect | null = null;
    begin(e, {
      move(q) {
        area = {
          x: Math.min(p.x, q.x),
          y: Math.min(p.y, q.y),
          width: Math.abs(q.x - p.x),
          height: Math.abs(q.y - p.y),
        };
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
    else if (tool === "pen" && pen.length > 0) setCursor(toArt(e));
  };
  const onPointerUp = () => {
    const done = gesture.current;
    gesture.current = null;
    done?.end();
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool === "pen") return finishPen(pen.slice(0, -1), false);
    if (tool === "points" && pathNode) {
      const local = toLocal(asset, pathNode.id, toArt(e));
      const near = nearestOnPath(subpaths, local);
      if (near && near.distance <= 8 * unit) {
        commit(
          withAnchors(stored, pathNode.id, addPointAfter(subpaths, near.subpath, near.segment)),
          "Add point",
        );
      }
      return;
    }
    const hit = memberAt(e.target);
    const node = hit ? asset.nodes[hit] : undefined;
    if (node?.type === "group") {
      setScope(hit);
      setPicked([]);
    } else if (node?.type === "path") {
      setPicked([node.id]);
      setTool("points");
    }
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

  const combine = async (kind: BooleanKind) => {
    setNotice(null);
    // The geometry library is only fetched when shapes are first combined.
    const { booleanShapes } = await import("@rune/graphics/boolean");
    const latest = store.getState().doc.assets[assetId] as VectorAsset;
    const result = booleanShapes(latest, selected, kind);
    if (!result.ok) return setNotice(result.reason);
    commit(result.asset, `${BOOLEANS.find((b) => b[0] === kind)![1]} shapes`);
    setPicked([result.id]);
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
    if ((tool === "rect" || tool === "ellipse" || tool === "line") && e.key === "Enter") {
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
      if (pathNode && point && !point.side) {
        commit(withAnchors(stored, pathNode.id, deletePoint(subpaths, point)), "Delete point");
        return setPoint(null);
      }
      if (selected.length) remove();
      return;
    }
    if (key === "s" && pathNode && point) {
      handled();
      return commit(
        withAnchors(stored, pathNode.id, toggleSmooth(subpaths, point)),
        "Change point",
      );
    }
    if (step && selected.length) {
      handled();
      const by = (e.shiftKey ? 10 : 1) * round(Math.max(boxW, boxH) / 200 || 1);
      if (pathNode && point) {
        const path = subpaths[point.subpath];
        const anchor = path?.anchors[point.anchor];
        const from = point.side ? anchor?.[point.side] : anchor;
        if (!from) return;
        const art = toArtwork(stored, pathNode.id, from);
        const local = toLocal(stored, pathNode.id, {
          x: art.x + step.x * by,
          y: art.y + step.y * by,
        });
        const moved = point.side
          ? moveHandle(subpaths, point, point.side, local)
          : movePoint(subpaths, point, local);
        return commit(withAnchors(stored, pathNode.id, moved), "Move point", "point");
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
    setPoint(null);
    setPen([]);
    setExtending(null);
    setCursor(null);
    svgRef.current?.focus();
  };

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
        <Button onPress={onDone}>
          <ArrowLeft size={14} aria-hidden /> Done
        </Button>
        <strong className="ve-name" title={stored.name}>
          {stored.name}
        </strong>
        <span className="ve-divider" />
        <Button variant="ghost" onPress={() => setLibrary(true)}>
          <Shapes size={15} aria-hidden /> Add shape or icon
        </Button>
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
        {selected.length > 1 ? (
          <span className="ve-zoomgroup">
            {BOOLEANS.map(([kind, text, icon]) => (
              <IconButton key={kind} icon={icon} label={text} onPress={() => combine(kind)} />
            ))}
          </span>
        ) : null}
        {tool === "select" && joinPaths(stored, selected) ? (
          <Button variant="ghost" onPress={join}>
            <Spline size={15} aria-hidden /> {openPaths === 1 ? "Close path" : "Join paths"}
          </Button>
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
        <Button variant="ghost" aria-pressed={snapping} onPress={() => setSnapping((v) => !v)}>
          <Magnet size={15} aria-hidden /> Snap {snapping ? "on" : "off"}
        </Button>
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
                <kbd className="ve-kbd">{keys}</kbd>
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
          <span>This shape is used in {uses} places. Changes apply to all of them.</span>
          {canSplit ? <Button onPress={makeUnique}>Make a unique copy</Button> : null}
        </div>
      ) : null}
      <div className="ve-body">
        <ToolRail tool={tool} onChange={pickTool} />
        <div className="ve-stage" ref={stageRef}>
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
          >
            <rect className="ve-paper" x={vx} y={vy} width={vw} height={vh} />
            <Artwork asset={asset} dna={doc.dna} hitWidth={10} />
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
                    const chosen = point?.subpath === s && point.anchor === a;
                    const name = `Point ${a + 1} of ${path.anchors.length}${
                      anchor.smooth ? ", smooth" : ""
                    }`;
                    return (
                      // biome-ignore lint/suspicious/noArrayIndexKey: anchors are identified by position
                      <g key={`${s}:${a}`}>
                        {(["in", "out"] as const).map((side) => {
                          const h = anchor[side];
                          if (!h || !chosen) return null;
                          const to = toArtwork(asset, pathNode.id, h);
                          return (
                            <g key={side}>
                              <line className="ve-arm" x1={at.x} y1={at.y} x2={to.x} y2={to.y} />
                              {/* biome-ignore lint/a11y/useSemanticElements: an SVG shape cannot be a button element */}
                              <circle
                                className="ve-handle"
                                data-point={`${s}:${a}:${side}`}
                                tabIndex={0}
                                role="button"
                                aria-label={`Curve handle ${side === "in" ? "before" : "after"} ${name}`}
                                onFocus={() => setPoint({ subpath: s, anchor: a, side })}
                                cx={to.x}
                                cy={to.y}
                                r={4 * unit}
                              />
                            </g>
                          );
                        })}
                        {/* biome-ignore lint/a11y/useSemanticElements: an SVG shape cannot be a button element */}
                        <rect
                          className="ve-anchor"
                          data-point={`${s}:${a}`}
                          data-chosen={chosen || undefined}
                          tabIndex={0}
                          role="button"
                          aria-label={name}
                          onFocus={() => setPoint({ subpath: s, anchor: a })}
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
            {pen.length > 0 ? (
              <>
                <path
                  className="ve-pen"
                  d={penPath(
                    cursor ? [...pen, { ...cursor, smooth: false }] : [...pen, pen.at(-1)!],
                    false,
                  )}
                />
                {pen.map((a, i) => (
                  <circle
                    // biome-ignore lint/suspicious/noArrayIndexKey: points are only appended
                    key={i}
                    className="ve-anchor"
                    cx={a.x}
                    cy={a.y}
                    r={4 * unit}
                  />
                ))}
              </>
            ) : null}
            {cursorLabel && cursor ? (
              <circle className="ve-cursor" cx={cursor.x} cy={cursor.y} r={6 * unit} />
            ) : null}
          </svg>
          {asset.rootIds.length === 0 && pen.length === 0 && !draft ? (
            <div className="ve-start">
              <h2>Start drawing</h2>
              <p>Pick a way to begin. You can change colours and shapes afterwards.</p>
              <div>
                <Button onPress={() => pickTool("pen")}>
                  <PenTool size={18} aria-hidden /> Draw with the pen
                </Button>
                <Button onPress={() => pickTool("rect")}>
                  <Square size={18} aria-hidden /> Rectangle
                </Button>
                <Button onPress={() => pickTool("ellipse")}>
                  <Circle size={18} aria-hidden /> Ellipse
                </Button>
                <Button onPress={() => setLibrary(true)}>
                  <Shapes size={18} aria-hidden /> Shapes and icons
                </Button>
              </div>
            </div>
          ) : null}
          <p className="ve-hint">
            {tool === "pen"
              ? "Click to add points, drag for curves. Click the end of an open path to carry it on. Enter finishes."
              : tool === "points"
                ? pathNode
                  ? "Drag points and handles. Double-click the line to add a point; Delete removes; S smooths."
                  : "Pick a path to edit its points. Other shapes can be converted in the panel."
                : scopeId
                  ? "Editing inside a group. Escape leaves it."
                  : selected.length > 0
                    ? "Drag to move, handles to resize, the round handle to turn."
                    : "Click a shape to change it. Double-click a path to edit its points."}
          </p>
        </div>
        <SidePanel
          asset={asset}
          selected={selected}
          scopeId={scopeId}
          point={point}
          subpaths={subpaths}
          pathId={pathNode?.id ?? null}
          onSelect={(ids, parent) => {
            setScope(parent);
            setPicked(ids);
            setPoint(null);
          }}
          commit={commit}
          onEditPoints={() => pickTool("points")}
          onSplit={() => {
            if (!pathNode || !point) return;
            const cut = splitPath(stored, pathNode.id, point);
            if (!cut) return setNotice("Pick a point between the two ends to split there");
            commit(cut.asset, "Split path");
            setPicked(cut.ids);
            setPoint(null);
            if (cut.ids.length > 1) setTool("select");
          }}
        />
      </div>
    </div>
  );
}
