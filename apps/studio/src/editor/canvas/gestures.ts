/**
 * Direct manipulation. A gesture previews by writing inline styles on the frame's elements and
 * commits once on release (one undo step). Cancelling removes the preview and commits nothing.
 */
import { canContain, type NodeType, type Operation } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import type { LayoutBox } from "../bridge.ts";
import { run, styleOp, styleTarget } from "../commands.ts";
import { insertionAt } from "../geometry/flow.ts";
import { intersects, type Point, type Rect, rectFromPoints, union } from "../geometry/rect.ts";
import { type Handle, resizeRect, rotation } from "../geometry/resize.ts";
import { type SnapLines, snapAxis, snapRect, snapTargets } from "../geometry/snap.ts";
import { DEFAULT_SIZE, type InsertKind, insertNode } from "../insert.ts";
import { isFree, topLevel, viewArtboard, viewRootId } from "../selection.ts";
import { elementRect, layoutBox, nodeElement } from "./dom.ts";

export interface Modifiers {
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
}

/** What the overlay should draw while a gesture runs. */
export interface Preview {
  lines: SnapLines;
  marquee?: Rect | undefined;
  draft?: Rect | undefined;
  bar?: Rect | undefined;
}
export const NO_PREVIEW: Preview = { lines: { x: [], y: [] } };

export interface Gesture {
  move(point: Point, mods: Modifiers): Preview;
  end(point: Point, mods: Modifiers): void;
  cancel(): void;
}

export interface GestureEnv {
  store: EditorStore;
  frame: Document;
  pageRect(): Rect;
  /** Snapping distance in page pixels (constant on screen). */
  snapDistance(): number;
}

const round = (n: number) => Math.round(n);

function guidesOf(env: GestureEnv) {
  const { doc, activePageId, componentId } = env.store.getState();
  return componentId ? undefined : doc.pages[activePageId]?.guides;
}

function targetsFor(env: GestureEnv, ids: readonly string[]): SnapLines {
  const { doc } = env.store.getState();
  const moving = new Set(ids);
  const siblings = new Set<string>();
  for (const id of ids) {
    const parentId = doc.nodes[id]?.parentId;
    if (!parentId) continue;
    if (parentId !== viewRootId(env.store.getState())) siblings.add(parentId);
    for (const child of doc.nodes[parentId]?.children ?? []) {
      if (!moving.has(child)) siblings.add(child);
    }
  }
  const rects = [...siblings].flatMap((id) => {
    const el = nodeElement(env.frame, id);
    return el ? [elementRect(el)] : [];
  });
  return snapTargets(rects, env.pageRect(), guidesOf(env));
}

/** Records inline styles so a preview can be undone exactly. */
function inline(el: HTMLElement) {
  const before = el.getAttribute("style");
  return () => {
    if (before === null) el.removeAttribute("style");
    else el.setAttribute("style", before);
  };
}

function writeBox(el: HTMLElement, box: Partial<LayoutBox>) {
  if (box.left !== undefined) {
    el.style.left = `${box.left}px`;
    el.style.right = "auto";
  }
  if (box.top !== undefined) {
    el.style.top = `${box.top}px`;
    el.style.bottom = "auto";
  }
  if (box.width !== undefined) el.style.width = `${box.width}px`;
  if (box.height !== undefined) el.style.height = `${box.height}px`;
}

export function moveGesture(env: GestureEnv, ids: readonly string[], start: Point): Gesture {
  const items = ids.flatMap((id) => {
    const el = nodeElement(env.frame, id);
    return el ? [{ id, el, box: layoutBox(el), rect: elementRect(el), restore: inline(el) }] : [];
  });
  const bounds = union(items.map((i) => i.rect));
  const targets = targetsFor(env, ids);
  let delta = { x: 0, y: 0 };
  return {
    move(p, mods) {
      let dx = p.x - start.x;
      let dy = p.y - start.y;
      // Shift keeps the movement on one axis.
      if (mods.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const snap = mods.ctrlKey
        ? { dx: 0, dy: 0, lines: { x: [], y: [] } }
        : snapRect({ ...bounds, x: bounds.x + dx, y: bounds.y + dy }, targets, env.snapDistance());
      delta = { x: dx + snap.dx, y: dy + snap.dy };
      for (const i of items) {
        writeBox(i.el, {
          left: round(i.box.left + delta.x),
          top: round(i.box.top + delta.y),
        });
      }
      return { lines: snap.lines };
    },
    end() {
      for (const i of items) i.restore();
      if (delta.x === 0 && delta.y === 0) return;
      run(
        env.store,
        items.map((i) =>
          styleOp(
            env.store,
            i.id,
            { left: round(i.box.left + delta.x), top: round(i.box.top + delta.y) },
            ["right", "bottom"],
          ),
        ),
        "Move",
      );
    },
    cancel() {
      for (const i of items) i.restore();
    },
  };
}

export function resizeGesture(
  env: GestureEnv,
  id: string,
  handle: Handle,
  start: Point,
): Gesture | null {
  const el = nodeElement(env.frame, id);
  const node = env.store.getState().doc.nodes[id];
  if (!el || !node) return null;
  const restore = inline(el);
  const box = layoutBox(el);
  const rect = elementRect(el);
  const free = isFree(node);
  const degrees =
    { ...node.style.base, ...node.style[styleTarget(env.store)] }.transform?.rotate ?? 0;
  const angle = (degrees * Math.PI) / 180;
  const targets = targetsFor(env, [id]);
  let next: Partial<LayoutBox> = {};
  return {
    move(p, mods) {
      let dx = p.x - start.x;
      let dy = p.y - start.y;
      const lines: SnapLines = { x: [], y: [] };
      if (!degrees && !mods.ctrlKey && !mods.shiftKey) {
        if (/[ew]/.test(handle)) {
          const edge = handle.includes("e") ? rect.x + rect.w : rect.x;
          const s = snapAxis([edge + dx], targets.x, env.snapDistance());
          dx += s.delta;
          if (s.line !== null) lines.x.push(s.line);
        }
        if (/[ns]/.test(handle)) {
          const edge = handle.includes("s") ? rect.y + rect.h : rect.y;
          const s = snapAxis([edge + dy], targets.y, env.snapDistance());
          dy += s.delta;
          if (s.line !== null) lines.y.push(s.line);
        }
      }
      // Work in the element's own (unrotated) axes.
      const lx = dx * Math.cos(angle) + dy * Math.sin(angle);
      const ly = -dx * Math.sin(angle) + dy * Math.cos(angle);
      const local = resizeRect(
        { x: -box.width / 2, y: -box.height / 2, w: box.width, h: box.height },
        handle,
        lx,
        ly,
        { keepRatio: mods.shiftKey, fromCentre: mods.altKey },
      );
      const cx = local.x + local.w / 2;
      const cy = local.y + local.h / 2;
      const centre = {
        x: box.left + box.width / 2 + cx * Math.cos(angle) - cy * Math.sin(angle),
        y: box.top + box.height / 2 + cx * Math.sin(angle) + cy * Math.cos(angle),
      };
      next = {};
      if (round(local.w) !== box.width) next.width = round(local.w);
      if (round(local.h) !== box.height) next.height = round(local.h);
      if (free) {
        next.left = round(centre.x - local.w / 2);
        next.top = round(centre.y - local.h / 2);
      }
      restore();
      writeBox(el, next);
      if (node.type === "section" && next.height !== undefined) {
        el.style.minHeight = `${next.height}px`;
      }
      return { lines };
    },
    end() {
      restore();
      if (next.width === undefined && next.height === undefined) return;
      const set: Record<string, unknown> = { ...next };
      if (node.type === "section" && set.height !== undefined) {
        set.minHeight = set.height;
        delete set.height;
      }
      run(
        env.store,
        [styleOp(env.store, id, set, free ? ["right", "bottom"] : undefined)],
        "Resize",
      );
    },
    cancel: restore,
  };
}

export function rotateGesture(env: GestureEnv, id: string, start: Point): Gesture | null {
  const el = nodeElement(env.frame, id);
  const node = env.store.getState().doc.nodes[id];
  if (!el || !node) return null;
  const restore = inline(el);
  const rect = elementRect(el);
  const centre = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
  const transform = {
    ...{ ...node.style.base, ...node.style[styleTarget(env.store)] }.transform,
  };
  const from = transform.rotate ?? 0;
  let degrees = from;
  return {
    move(p, mods) {
      degrees = rotation(centre, start, p, from, mods.shiftKey ? 15 : 1);
      const length = (v: number | string | undefined) =>
        typeof v === "number" ? `${v}px` : (v ?? "0px");
      el.style.transform = `translate(${length(transform.translateX)}, ${length(transform.translateY)}) rotate(${degrees}deg) scale(${transform.scale ?? 1})`;
      return NO_PREVIEW;
    },
    end() {
      restore();
      if (degrees === from) return;
      run(
        env.store,
        [styleOp(env.store, id, { transform: { ...transform, rotate: degrees } })],
        "Rotate",
      );
    },
    cancel: restore,
  };
}

export function marqueeGesture(
  env: GestureEnv,
  start: Point,
  additive: boolean,
  clicked: string | null,
): Gesture {
  const { store } = env;
  const before = additive ? store.getState().selected : [];
  let dragged = false;
  return {
    move(p) {
      dragged = true;
      const marquee = rectFromPoints(start, p);
      const { doc } = store.getState();
      const sections = doc.nodes[viewRootId(store.getState())]?.children ?? [];
      const hits = sections
        .flatMap((s) => doc.nodes[s]?.children ?? [])
        .filter((id) => {
          const el = nodeElement(env.frame, id);
          return el && intersects(marquee, elementRect(el));
        });
      store.getState().selectMany([...new Set([...before, ...hits])]);
      return { lines: { x: [], y: [] }, marquee };
    },
    end() {
      if (!dragged) store.getState().select(clicked);
    },
    cancel() {
      store.getState().selectMany(before);
    },
  };
}

/** The deepest section or frame under the point that may hold `types`. */
export function containerAt(
  env: GestureEnv,
  point: Point,
  types: readonly NodeType[],
  exclude: ReadonlySet<string> = new Set(),
): string | null {
  const { doc } = env.store.getState();
  const viewRoot = viewRootId(env.store.getState());
  const fits = (id: string) => types.every((t) => canContain(doc.nodes[id]!.type, t));
  let el = env.frame.elementFromPoint(point.x, point.y)?.closest("[data-rune-id]");
  while (el) {
    let id: string | null | undefined = el.getAttribute("data-rune-id");
    const excluded = id && [...exclude].some((x) => nodeElement(env.frame, x)?.contains(el!));
    if (id && !excluded && doc.nodes[id] && fits(id)) return id;
    id = undefined;
    el = el.parentElement?.closest("[data-rune-id]");
  }
  return doc.nodes[viewRoot] && fits(viewRoot) ? viewRoot : null;
}

/** Flow position for a point inside `containerId`. */
export function flowPlace(
  env: GestureEnv,
  containerId: string,
  point: Point,
  exclude: ReadonlySet<string> = new Set(),
) {
  const { doc } = env.store.getState();
  const isRoot =
    containerId === viewRootId(env.store.getState()) && !nodeElement(env.frame, containerId);
  const el = isRoot ? env.frame.body : nodeElement(env.frame, containerId)!;
  const style = env.frame.defaultView!.getComputedStyle(el);
  const row =
    (style.display.includes("flex") && style.flexDirection.startsWith("row")) ||
    style.display.includes("grid");
  const rects = (doc.nodes[containerId]?.children ?? [])
    .filter((id) => !exclude.has(id))
    .flatMap((id) => {
      const child = nodeElement(env.frame, id);
      return child ? [elementRect(child)] : [];
    });
  return insertionAt(point, rects, elementRect(el), row);
}

export function reorderGesture(env: GestureEnv, id: string): Gesture {
  const exclude = new Set([id]);
  let drop: { parentId: string; index: number } | null = null;
  const el = nodeElement(env.frame, id);
  const restore = el ? inline(el) : () => {};
  return {
    move(p) {
      const node = env.store.getState().doc.nodes[id];
      const parentId = node ? containerAt(env, p, [node.type], exclude) : null;
      if (el) el.style.opacity = "0.4";
      if (!parentId) {
        drop = null;
        return NO_PREVIEW;
      }
      const { index, bar } = flowPlace(env, parentId, p, exclude);
      drop = { parentId, index };
      return { lines: { x: [], y: [] }, bar };
    },
    end() {
      restore();
      if (!drop) return;
      const { doc } = env.store.getState();
      const node = doc.nodes[id];
      const at = doc.nodes[node?.parentId ?? ""]?.children.indexOf(id);
      if (!node || (node.parentId === drop.parentId && at === drop.index)) return;
      const op: Operation = { type: "node.move", params: { nodeId: id, ...drop } };
      run(env.store, [op], "Move");
    },
    cancel: restore,
  };
}

/** Click for the default size, or drag to size the new element. */
export function drawGesture(env: GestureEnv, kind: InsertKind, start: Point): Gesture {
  const freeform = Boolean(viewArtboard(env.store.getState()));
  let draft: Rect | undefined;
  return {
    move(p, mods) {
      const q = { ...p };
      if (mods.shiftKey && kind !== "line") {
        const side = Math.max(Math.abs(p.x - start.x), Math.abs(p.y - start.y));
        q.x = start.x + side * Math.sign(p.x - start.x || 1);
        q.y = start.y + side * Math.sign(p.y - start.y || 1);
      }
      draft = rectFromPoints(start, q);
      return { lines: { x: [], y: [] }, draft };
    },
    end() {
      const dragged = draft && (draft.w > 4 || draft.h > 4) ? draft : undefined;
      const containerId = containerAt(env, start, [
        kind === "rectangle" || kind === "ellipse" || kind === "line" || kind === "shape"
          ? "vector"
          : kind,
      ]);
      const isRoot =
        containerId === viewRootId(env.store.getState()) &&
        env.store.getState().componentId === null;
      const inside = isRoot ? null : containerId;
      const size = dragged
        ? { w: dragged.w, h: kind === "line" ? DEFAULT_SIZE.line.h : Math.max(1, dragged.h) }
        : undefined;
      insertNode(env.store, kind, {
        containerId: inside,
        at: dragged ? { x: dragged.x, y: dragged.y } : start,
        ...(size && { size }),
        ...(!freeform && inside && { index: flowPlace(env, inside, start).index }),
      });
    },
    cancel() {},
  };
}

export const selectedTopLevel = (store: EditorStore) =>
  topLevel(store.getState().doc, store.getState().selected);
