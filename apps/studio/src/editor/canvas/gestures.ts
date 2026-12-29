/**
 * Direct manipulation. A gesture previews by writing inline styles on the frame's elements and
 * commits once on release (one undo step). Cancelling removes the preview and commits nothing.
 * While any of them runs, a number can be typed: `mods.typed` then decides instead of the pointer.
 */
import {
  baselineOf,
  createId,
  isContainerType,
  type NodeType,
  type Operation,
  placeFor,
  type RuneNode,
  type StyleProps,
  slotContents,
  slotsOf,
} from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import type { LayoutBox } from "../bridge.ts";
import { run, styleOp, styleTarget } from "../commands.ts";
import { insertionAt } from "../geometry/flow.ts";
import type { Distance } from "../geometry/measure.ts";
import { intersects, type Point, type Rect, rectFromPoints, union } from "../geometry/rect.ts";
import { type Handle, resizeRect, rotation } from "../geometry/resize.ts";
import { type SnapLines, snapAxis, snapRect, snapTargets } from "../geometry/snap.ts";
import { snapSpacing } from "../geometry/spacing.ts";
import { typedNumber, typedPair } from "../geometry/typed.ts";
import { isFree, topLevel, viewArtboard, viewRootId } from "../selection.ts";
import { elementRect, layoutBox, nodeElement, nodeIndex } from "./dom.ts";
import { rememberCopy } from "./duplicates.ts";
import { previewAsset, refit } from "./live-shape.ts";
import { assetOps, vectorOf } from "./shape-ops.ts";

export interface Modifiers {
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  /** Command on a Mac, which means the same. */
  metaKey?: boolean;
  /** Characters typed since the gesture began. */
  typed?: string;
  /** Space held: move what is being drawn. */
  space?: boolean;
}

/** What the overlay should draw while a gesture runs. */
export interface Preview {
  lines: SnapLines;
  marquee?: Rect | undefined;
  draft?: Rect | undefined;
  bar?: Rect | undefined;
  /** Gaps that are equal, with their size. */
  hints?: readonly Distance[] | undefined;
  /** Outlines of what will be added. */
  ghosts?: readonly Rect[] | undefined;
  /** The value being changed, shown under the element. */
  label?: string | undefined;
  /** The shape being drawn, as markup built by our own serialiser. */
  art?: { svg: string; rect: Rect } | undefined;
  /** A free line, as path data. */
  path?: { d: string; width: number; color: string } | undefined;
  /** The colour under the eyedropper. */
  sample?: { point: Point; color: string; label: string } | undefined;
}
export const NO_LINES: SnapLines = { x: [], y: [] };
export const NO_PREVIEW: Preview = { lines: NO_LINES };

export interface Gesture {
  move(point: Point, mods: Modifiers): Preview;
  end(point: Point, mods: Modifiers): void;
  cancel(): void;
  /** Keys with a meaning of their own while this runs. True when used. */
  key?(key: string): boolean;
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
  const { doc, activePageId, componentId, layoutGrid } = env.store.getState();
  if (componentId) return undefined;
  const guides = doc.pages[activePageId]?.guides;
  const grid = layoutGrid && baselineOf(doc, activePageId);
  if (!grid) return guides;
  const count = Math.max(0, Math.floor((env.pageRect().h - grid.start) / grid.step) + 1);
  const lines = Array.from({ length: Math.min(count, 5000) }, (_, i) => grid.start + i * grid.step);
  return { x: guides?.x ?? [], y: [...(guides?.y ?? []), ...lines] };
}

/** Boxes a dragged element may line up with: its siblings, and its container when nested. */
function neighbours(
  env: GestureEnv,
  ids: readonly string[],
): { siblings: Rect[]; parents: Rect[] } {
  const { doc } = env.store.getState();
  const moving = new Set(ids);
  const siblings = new Set<string>();
  const parents = new Set<string>();
  for (const id of ids) {
    const parentId = doc.nodes[id]?.parentId;
    if (!parentId || parents.has(parentId)) continue;
    parents.add(parentId);
    for (const child of doc.nodes[parentId]?.children ?? []) {
      if (!moving.has(child)) siblings.add(child);
    }
  }
  parents.delete(viewRootId(env.store.getState()));
  const index = nodeIndex(env.frame);
  const rects = (set: ReadonlySet<string>) =>
    [...set].flatMap((id) => {
      const el = index.get(id);
      return el ? [elementRect(el)] : [];
    });
  return { siblings: rects(siblings), parents: rects(parents) };
}

const linesOf = (env: GestureEnv, near: ReturnType<typeof neighbours>) =>
  snapTargets([...near.siblings, ...near.parents], env.pageRect(), guidesOf(env));

/** Records inline styles so a preview can be undone exactly. */
export function inline(el: HTMLElement) {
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

/** The style in effect at the screen size being edited. */
export function styleNow(env: GestureEnv, id: string): StyleProps {
  const node = env.store.getState().doc.nodes[id];
  return { ...node?.style.base, ...node?.style[styleTarget(env.store)] };
}

/** Writes a box; free elements are placed from the top left only. */
const boxOp = (env: GestureEnv, id: string, set: Record<string, unknown>, free: boolean) =>
  styleOp(env.store, id, set, free ? ["right", "bottom"] : undefined);

export const isLocked = (env: GestureEnv, id: string): boolean => {
  const { doc } = env.store.getState();
  for (let at = doc.nodes[id]; at; at = at.parentId ? doc.nodes[at.parentId] : undefined) {
    if (at.locked) return true;
  }
  return false;
};

// ── move ──────────────────────────────────────────────────────────────────────

export function moveGesture(env: GestureEnv, ids: readonly string[], start: Point): Gesture {
  const items = ids.flatMap((id) => {
    const el = nodeElement(env.frame, id);
    return el ? [{ id, el, box: layoutBox(el), rect: elementRect(el), restore: inline(el) }] : [];
  });
  const bounds = union(items.map((i) => i.rect));
  const near = neighbours(env, ids);
  const targets = linesOf(env, near);
  let delta = { x: 0, y: 0 };
  /** Stand-ins for the originals while Alt makes this a copy. */
  let stays: Element[] = [];
  const settle = (copy: boolean) => {
    if (copy === stays.length > 0) return;
    for (const el of stays) el.remove();
    stays = copy
      ? items.map((i) => {
          const twin = i.el.cloneNode(true) as HTMLElement;
          i.restore();
          twin.setAttribute("style", i.el.getAttribute("style") ?? "");
          for (const el of [twin, ...twin.querySelectorAll("[data-rune-id]")]) {
            el.removeAttribute("data-rune-id");
          }
          i.el.before(twin);
          return twin;
        })
      : [];
  };
  const restore = () => {
    settle(false);
    for (const i of items) i.restore();
  };
  return {
    move(p, mods) {
      let dx = p.x - start.x;
      let dy = p.y - start.y;
      const sideways = Math.abs(dx) > Math.abs(dy);
      let lines = NO_LINES;
      let hints: Distance[] = [];
      if (mods.typed) {
        // One number: that far in the direction of the drag. Two: exactly there.
        const [a, b] = typedPair(mods.typed, [0, 0]);
        if (/[x×]/.test(mods.typed)) {
          dx = a ?? 0;
          dy = b ?? 0;
        } else {
          const by = a ?? 0;
          dx = sideways ? by * (Math.sign(dx) || 1) : 0;
          dy = sideways ? 0 : by * (Math.sign(dy) || 1);
        }
      } else {
        // Shift keeps the movement on one axis.
        if (mods.shiftKey) {
          if (sideways) dy = 0;
          else dx = 0;
        }
        if (!mods.ctrlKey) {
          const reach = env.snapDistance();
          const at = { ...bounds, x: bounds.x + dx, y: bounds.y + dy };
          const snap = snapRect(at, targets, reach);
          lines = snap.lines;
          const alongX = lines.x.length ? null : snapSpacing(at, near.siblings, "x", reach);
          const alongY = lines.y.length ? null : snapSpacing(at, near.siblings, "y", reach);
          dx += alongX?.delta ?? snap.dx;
          dy += alongY?.delta ?? snap.dy;
          const placed = { ...bounds, x: bounds.x + dx, y: bounds.y + dy };
          // Also say so when lining up happens to make the gaps equal.
          for (const axis of ["x", "y"] as const) {
            const equal = snapSpacing(placed, near.siblings, axis, 0.5);
            if (equal && equal.hints.length > 1) hints = [...hints, ...equal.hints];
          }
        }
      }
      delta = { x: dx, y: dy };
      settle(mods.altKey);
      for (const i of items) {
        writeBox(i.el, { left: round(i.box.left + dx), top: round(i.box.top + dy) });
      }
      const first = items[0];
      return {
        lines,
        hints,
        label: mods.typed
          ? mods.typed
          : first && `${round(first.box.left + dx)}, ${round(first.box.top + dy)}`,
      };
    },
    end(_p, mods) {
      restore();
      if (round(delta.x) === 0 && round(delta.y) === 0) return;
      const copies = new Map(items.map((i) => [i.id, mods.altKey ? createId("n") : i.id]));
      const ops = items.flatMap((i): Operation[] => {
        const id = copies.get(i.id)!;
        const set = { left: round(i.box.left + delta.x), top: round(i.box.top + delta.y) };
        return mods.altKey
          ? [
              { type: "node.duplicate", params: { nodeId: i.id, newId: id } },
              styleOp(env.store, id, set, ["right", "bottom"]),
            ]
          : [boxOp(env, id, set, true)];
      });
      if (run(env.store, ops, mods.altKey ? "Duplicate" : "Move") && mods.altKey) {
        rememberCopy([...copies.keys()], [...copies.values()]);
        env.store.getState().selectMany([...copies.values()]);
      }
    },
    cancel: restore,
  };
}

// ── resize ────────────────────────────────────────────────────────────────────

const sizeLabel = (w: number, h: number) => `${round(w)} × ${round(h)}`;

export function resizeGesture(
  env: GestureEnv,
  id: string,
  handle: Handle,
  start: Point,
): Gesture | null {
  const el = nodeElement(env.frame, id);
  const { doc } = env.store.getState();
  const node = doc.nodes[id];
  if (!el || !node) return null;
  const restoreStyle = inline(el);
  const box = layoutBox(el);
  const rect = elementRect(el);
  const free = isFree(node);
  const artwork = vectorOf(doc, id);
  const degrees = styleNow(env, id).transform?.rotate ?? 0;
  const angle = (degrees * Math.PI) / 180;
  const targets = linesOf(env, neighbours(env, [id]));
  let restoreArt = () => {};
  const restore = () => {
    restoreArt();
    restoreArt = () => {};
    restoreStyle();
  };
  let next: Partial<LayoutBox> = {};
  return {
    move(p, mods) {
      let dx = p.x - start.x;
      let dy = p.y - start.y;
      const lines: SnapLines = { x: [], y: [] };
      if (!degrees && !mods.ctrlKey && !mods.shiftKey && !mods.typed) {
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
      let lx = dx * Math.cos(angle) + dy * Math.sin(angle);
      let ly = -dx * Math.sin(angle) + dy * Math.cos(angle);
      if (mods.typed) {
        const [a, b] = typedPair(mods.typed, [box.width, box.height]);
        const tall = handle === "n" || handle === "s";
        const pair = /[x×]/.test(mods.typed);
        const w = tall && !pair ? box.width : (a ?? box.width);
        let h = tall && !pair ? (a ?? box.height) : (b ?? box.height);
        // One number at a corner keeps the proportions.
        if (!pair && !tall && handle.length === 2 && box.width > 0)
          h = (box.height * w) / box.width;
        const share = mods.altKey ? 0.5 : 1;
        lx = (w - box.width) * share * (handle.includes("w") ? -1 : 1);
        ly = (h - box.height) * share * (handle.includes("n") ? -1 : 1);
      }
      const local = resizeRect(
        { x: -box.width / 2, y: -box.height / 2, w: box.width, h: box.height },
        handle,
        lx,
        ly,
        { keepRatio: mods.shiftKey && !mods.typed, fromCentre: mods.altKey },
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
      const drawn = artwork && refit(artwork, round(local.w), round(local.h));
      if (drawn) restoreArt = previewAsset(el, drawn);
      return { lines, label: mods.typed || sizeLabel(local.w, local.h) };
    },
    end() {
      restore();
      if (next.width === undefined && next.height === undefined) return;
      const set: Record<string, unknown> = { ...next };
      if (node.type === "section" && set.height !== undefined) {
        set.minHeight = set.height;
        delete set.height;
      }
      const drawn =
        artwork &&
        styleTarget(env.store) === "base" &&
        refit(artwork, next.width ?? box.width, next.height ?? box.height);
      run(
        env.store,
        [boxOp(env, id, set, free), ...(drawn ? assetOps(doc, id, drawn) : [])],
        "Resize",
      );
    },
    cancel: restore,
  };
}

/** Several free elements stretched together inside their shared box. */
export function resizeManyGesture(
  env: GestureEnv,
  ids: readonly string[],
  handle: Handle,
  start: Point,
): Gesture {
  const { doc } = env.store.getState();
  const items = ids.flatMap((id) => {
    const el = nodeElement(env.frame, id);
    return el
      ? [
          {
            id,
            el,
            box: layoutBox(el),
            rect: elementRect(el),
            restore: inline(el),
            art: vectorOf(doc, id),
          },
        ]
      : [];
  });
  const bounds = union(items.map((i) => i.rect));
  let sets = new Map<string, LayoutBox>();
  const restore = () => {
    for (const i of items) i.restore();
  };
  return {
    move(p, mods) {
      let dx = p.x - start.x;
      let dy = p.y - start.y;
      if (mods.typed) {
        const [a, b] = typedPair(mods.typed, [bounds.w, bounds.h]);
        const tall = handle === "n" || handle === "s";
        const w = tall ? bounds.w : (a ?? bounds.w);
        const h = tall
          ? (a ?? bounds.h)
          : (b ?? (handle.length === 2 ? (bounds.h * w) / bounds.w : bounds.h));
        dx = (w - bounds.w) * (handle.includes("w") ? -1 : 1);
        dy = (h - bounds.h) * (handle.includes("n") ? -1 : 1);
      }
      const next = resizeRect(bounds, handle, dx, dy, {
        keepRatio: mods.shiftKey && !mods.typed,
        fromCentre: mods.altKey,
      });
      const kx = bounds.w > 0 ? next.w / bounds.w : 1;
      const ky = bounds.h > 0 ? next.h / bounds.h : 1;
      sets = new Map(
        items.map((i) => {
          const x = next.x + (i.rect.x - bounds.x) * kx;
          const y = next.y + (i.rect.y - bounds.y) * ky;
          const box = {
            left: round(i.box.left + x - i.rect.x),
            top: round(i.box.top + y - i.rect.y),
            width: Math.max(1, round(i.box.width * kx)),
            height: Math.max(1, round(i.box.height * ky)),
          };
          writeBox(i.el, box);
          return [i.id, box];
        }),
      );
      return { lines: NO_LINES, label: mods.typed || sizeLabel(next.w, next.h) };
    },
    end() {
      restore();
      run(
        env.store,
        items.flatMap((i) => {
          const box = sets.get(i.id);
          if (!box) return [];
          const drawn = i.art && refit(i.art, box.width, box.height);
          return [boxOp(env, i.id, { ...box }, true), ...(drawn ? assetOps(doc, i.id, drawn) : [])];
        }),
        "Resize",
      );
    },
    cancel: restore,
  };
}

// ── rotate ────────────────────────────────────────────────────────────────────

const lengthCss = (v: number | string | undefined) =>
  typeof v === "number" ? `${v}px` : (v ?? "0px");

/** The transform of a node as CSS, with another angle. */
function turned(t: NonNullable<StyleProps["transform"]>, degrees: number): string {
  const by = t.scale ?? 1;
  return `translate(${lengthCss(t.translateX)}, ${lengthCss(t.translateY)}) rotate(${degrees}deg) scale(${t.flipX ? -by : by}, ${t.flipY ? -by : by})`;
}

const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

export function rotateGesture(
  env: GestureEnv,
  ids: readonly string[],
  start: Point,
): Gesture | null {
  const items = ids.flatMap((id) => {
    const el = nodeElement(env.frame, id);
    return el
      ? [
          {
            id,
            el,
            restore: inline(el),
            box: layoutBox(el),
            rect: elementRect(el),
            transform: { ...styleNow(env, id).transform },
          },
        ]
      : [];
  });
  if (items.length === 0) return null;
  const bounds = union(items.map((i) => i.rect));
  const centre = { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 };
  const { doc } = env.store.getState();
  const from = items.length === 1 ? (items[0]!.transform.rotate ?? 0) : 0;
  let by = 0;
  /** Several elements turn around their shared centre. */
  const shift = (i: (typeof items)[number]) => {
    if (items.length === 1 || !isFree(doc.nodes[i.id])) return null;
    const a = (by * Math.PI) / 180;
    const x = i.rect.x + i.rect.w / 2 - centre.x;
    const y = i.rect.y + i.rect.h / 2 - centre.y;
    return {
      left: round(i.box.left + x * Math.cos(a) - y * Math.sin(a) - x),
      top: round(i.box.top + x * Math.sin(a) + y * Math.cos(a) - y),
    };
  };
  const angleOf = (i: (typeof items)[number]) => wrap((i.transform.rotate ?? 0) + by);
  const restore = () => {
    for (const i of items) i.restore();
  };
  return {
    move(p, mods) {
      const typed = mods.typed ? typedNumber(mods.typed, from) : null;
      const degrees = mods.typed
        ? wrap(typed ?? from)
        : rotation(centre, start, p, from, mods.shiftKey ? 15 : 1);
      by = degrees - from;
      for (const i of items) {
        const at = shift(i);
        if (at) writeBox(i.el, at);
        i.el.style.transform = turned(i.transform, angleOf(i));
      }
      return { lines: NO_LINES, label: `${mods.typed || round(degrees)}°` };
    },
    end() {
      restore();
      if (by === 0) return;
      run(
        env.store,
        items.map((i) => {
          const at = shift(i);
          const set = { ...at, transform: { ...i.transform, rotate: angleOf(i) } };
          return at ? boxOp(env, i.id, set, true) : styleOp(env.store, i.id, set);
        }),
        "Rotate",
      );
    },
    cancel: restore,
  };
}

// ── select with a frame ───────────────────────────────────────────────────────

export function marqueeGesture(
  env: GestureEnv,
  start: Point,
  additive: boolean,
  clicked: string | null,
): Gesture {
  const { store } = env;
  const before = additive ? store.getState().selected : [];
  const { doc } = store.getState();
  const sections = doc.nodes[viewRootId(store.getState())]?.children ?? [];
  const index = nodeIndex(env.frame);
  const boxes = sections
    .flatMap((s) => doc.nodes[s]?.children ?? [])
    .flatMap((id) => {
      const el = index.get(id);
      return el && !doc.nodes[id]?.locked ? [{ id, rect: elementRect(el) }] : [];
    });
  let dragged = false;
  let shown = "";
  return {
    move(p) {
      dragged = true;
      const marquee = rectFromPoints(start, p);
      const hits = boxes.filter((b) => intersects(marquee, b.rect)).map((b) => b.id);
      const next = [...new Set([...before, ...hits])];
      if (next.join() !== shown) {
        shown = next.join();
        store.getState().selectMany(next);
      }
      return { lines: NO_LINES, marquee };
    },
    end() {
      if (!dragged) store.getState().select(clicked);
    },
    cancel() {
      store.getState().selectMany(before);
    },
  };
}

// ── containers and flow ───────────────────────────────────────────────────────

/** The deepest section or frame under the point that may hold `types`. */
export function containerAt(
  env: GestureEnv,
  point: Point,
  types: readonly NodeType[],
  exclude: ReadonlySet<string> = new Set(),
): string | null {
  const { doc } = env.store.getState();
  const viewRoot = viewRootId(env.store.getState());
  const fits = (id: string) =>
    !doc.nodes[id]!.locked && placeFor(doc, types, { parentId: id }, [...exclude])?.parentId === id;
  const excluded = [...exclude].flatMap((id) => nodeElement(env.frame, id) ?? []);
  let el = env.frame.elementFromPoint(point.x, point.y)?.closest("[data-rune-id]");
  while (el) {
    const id = el.getAttribute("data-rune-id");
    if (id && doc.nodes[id] && !excluded.some((x) => x.contains(el!)) && fits(id)) return id;
    el = el.parentElement?.closest("[data-rune-id]");
  }
  return doc.nodes[viewRoot] && fits(viewRoot) ? viewRoot : null;
}

export interface SlotSpot {
  instanceId: string;
  slot: string;
  el: Element;
}

/** The slot of an instance under the point, unless a container of the page lies deeper there. */
export function slotAt(
  env: GestureEnv,
  point: Point,
  types: readonly NodeType[],
  exclude: ReadonlySet<string> = new Set(),
): SlotSpot | null {
  if (types.includes("section")) return null;
  const { doc } = env.store.getState();
  const parts = "[data-rune-part], [data-rune-inner], [data-rune-id]";
  const excluded = [...exclude].flatMap((id) => nodeElement(env.frame, id) ?? []);
  let el = env.frame.elementFromPoint(point.x, point.y)?.closest(parts);
  for (; el; el = el.parentElement?.closest(parts)) {
    const at = el;
    if (excluded.some((x) => x.contains(at))) continue;
    const slot = at.getAttribute("data-rune-part") ?? at.getAttribute("data-rune-inner");
    const instanceId = at.closest("[data-rune-id]")?.getAttribute("data-rune-id") ?? "";
    const node = doc.nodes[instanceId];
    if (!slot) {
      if (node && isContainerType(node.type)) return null;
      continue;
    }
    if (node?.type !== "instance" || node.locked) continue;
    if (slotsOf(doc, node.props.componentId).some((s) => s.id === slot)) {
      return { instanceId, slot, el: at };
    }
  }
  return null;
}

/** The place in a slot for a point: an index among everything the instance holds. */
export function slotPlace(
  env: GestureEnv,
  { instanceId, slot, el }: SlotSpot,
  point: Point,
  exclude: ReadonlySet<string> = new Set(),
) {
  const { doc } = env.store.getState();
  const node = doc.nodes[instanceId] as RuneNode;
  const all = node.children.filter((id) => !exclude.has(id));
  const here = (slotContents(doc, node).get(slot) ?? []).filter((id) => !exclude.has(id));
  const { index, bar } = placeAmong(env, el, here, point);
  const next = here[index];
  return { index: next ? all.indexOf(next) : all.length, bar };
}

/** Children of auto layout take their place in the row; elsewhere on an artboard they are free. */
export function flows(store: EditorStore, containerId: string | null): boolean {
  const state = store.getState();
  if (!viewArtboard(state)) return true;
  const display = containerId ? state.doc.nodes[containerId]?.style.base.display : undefined;
  return display === "flex" || display === "grid" || display === "inline-flex";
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
  const children = (doc.nodes[containerId]?.children ?? []).filter((id) => !exclude.has(id));
  return placeAmong(env, el, children, point);
}

function placeAmong(env: GestureEnv, el: Element, children: readonly string[], point: Point) {
  const style = env.frame.defaultView!.getComputedStyle(el);
  const row =
    (style.display.includes("flex") && style.flexDirection.startsWith("row")) ||
    style.display.includes("grid");
  const index = children.length > 20 ? nodeIndex(env.frame) : null;
  const rects = children.flatMap((id) => {
    const child = index ? index.get(id) : nodeElement(env.frame, id);
    return child ? [elementRect(child)] : [];
  });
  return insertionAt(point, rects, elementRect(el), row);
}

export function reorderGesture(env: GestureEnv, id: string): Gesture {
  const exclude = new Set([id]);
  let drop: { parentId: string; index: number; fills?: string } | null = null;
  const el = nodeElement(env.frame, id);
  const restore = el ? inline(el) : () => {};
  return {
    move(p, mods) {
      const node = env.store.getState().doc.nodes[id];
      const slot = node ? slotAt(env, p, [node.type], exclude) : null;
      const parentId = node && !slot ? containerAt(env, p, [node.type], exclude) : null;
      restore();
      // Alt leaves the original where it is and drops a copy.
      if (el && !mods.altKey) el.style.opacity = "0.4";
      if (slot) {
        const { index, bar } = slotPlace(env, slot, p, mods.altKey ? undefined : exclude);
        drop = { parentId: slot.instanceId, index, fills: slot.slot };
        return { lines: NO_LINES, bar };
      }
      if (!parentId) {
        drop = null;
        return NO_PREVIEW;
      }
      const { index, bar } = flowPlace(env, parentId, p, mods.altKey ? undefined : exclude);
      drop = { parentId, index };
      return { lines: NO_LINES, bar };
    },
    end(_p, mods) {
      restore();
      if (!drop) return;
      const { doc } = env.store.getState();
      const node = doc.nodes[id];
      if (mods.altKey) {
        const newId = createId("n");
        const ops: Operation[] = [
          { type: "node.duplicate", params: { nodeId: id, newId } },
          { type: "node.move", params: { nodeId: newId, ...drop } },
        ];
        if (run(env.store, ops, "Duplicate")) {
          rememberCopy([id], [newId]);
          env.store.getState().select(newId);
        }
        return;
      }
      const at = doc.nodes[node?.parentId ?? ""]?.children.indexOf(id);
      const stays = node?.parentId === drop.parentId && node.fills === drop.fills;
      if (!node || (stays && at === drop.index)) return;
      run(env.store, [{ type: "node.move", params: { nodeId: id, ...drop } }], "Move");
    },
    cancel: restore,
  };
}

export const selectedTopLevel = (store: EditorStore) =>
  topLevel(store.getState().doc, store.getState().selected);
