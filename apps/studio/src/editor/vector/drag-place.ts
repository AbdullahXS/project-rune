/** Dragging something from a panel or dialog onto the page. */
import type { Asset } from "@rune/document";
import { type PointerEvent as ReactPointerEvent, useRef } from "react";
import type { EditorStore } from "../../store/editor-store.ts";
import { containerAt, flowPlace, flows, type GestureEnv } from "../canvas/gestures.ts";
import { insertNode } from "../insert.ts";

const pageFrame = () =>
  document.querySelector<HTMLIFrameElement>('iframe[title="Page preview"]') ?? null;

/** Pixels this artwork takes when it is placed. Icons are drawn on a small grid. */
export function placedSize(asset: Asset): { w: number; h: number } {
  const [w, h] =
    asset.kind === "vector"
      ? [asset.viewBox[2], asset.viewBox[3]]
      : asset.kind === "image"
        ? [asset.storage.width, asset.storage.height]
        : [0, 0];
  const longest = Math.max(w, h, 1);
  const k =
    asset.kind === "vector"
      ? Math.min(1, 320 / longest) * (longest <= 48 ? 4 : 1)
      : Math.min(1, 480 / longest);
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** Puts an asset where the pointer was let go. Returns false when that is not on the page. */
export function dropOnPage(
  store: EditorStore,
  at: { clientX: number; clientY: number },
  asset: Asset,
): boolean {
  const iframe = pageFrame();
  const frame = iframe?.contentDocument;
  if (!iframe || !frame) return false;
  const r = iframe.getBoundingClientRect();
  if (at.clientX < r.left || at.clientX > r.right || at.clientY < r.top || at.clientY > r.bottom) {
    return false;
  }
  const scale = r.width / (iframe.offsetWidth || r.width);
  const point = { x: (at.clientX - r.left) / scale, y: (at.clientY - r.top) / scale };
  const env = { store, frame } as GestureEnv;
  const kind = asset.kind === "image" ? "image" : "rectangle";
  const containerId = containerAt(env, point, [asset.kind === "image" ? "image" : "vector"]);
  const size = placedSize(asset);
  const index =
    containerId && flows(store, containerId)
      ? flowPlace(env, containerId, point)?.index
      : undefined;
  const place = {
    containerId,
    ...(index !== undefined && { index }),
    at: { x: Math.round(point.x - size.w / 2), y: Math.round(point.y - size.h / 2) },
    size,
  };
  if (asset.kind === "image") {
    return Boolean(insertNode(store, kind, place, { assetId: asset.id }));
  }
  return Boolean(insertNode(store, kind, place, { vector: asset }));
}

/**
 * Press and drag anywhere on a tile. A short press stays a click. `onDrag` tells the owner to get
 * out of the way; a picture of the tile follows the pointer.
 */
export function useDragOntoPage(onDrag: (dragging: boolean) => void) {
  const dragged = useRef(false);
  const begin = (
    e: ReactPointerEvent<HTMLElement>,
    drop: (at: { clientX: number; clientY: number }) => void,
  ) => {
    dragged.current = false;
    if (e.button !== 0 || e.pointerType === "touch" || !pageFrame()) return;
    const tile = e.currentTarget;
    const start = { x: e.clientX, y: e.clientY };
    let ghost: HTMLElement | null = null;
    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
        dragged.current = true;
        const picture = tile.querySelector(".ve-art, .ve-thumb, img") ?? tile;
        const size = picture.getBoundingClientRect();
        ghost = picture.cloneNode(true) as HTMLElement;
        ghost.classList.add("drag-ghost");
        ghost.style.width = `${size.width}px`;
        ghost.style.height = `${size.height}px`;
        document.body.append(ghost);
        onDrag(true);
      }
      ghost.style.translate = `${ev.clientX}px ${ev.clientY}px`;
    };
    const stop = (ev: PointerEvent | KeyboardEvent) => {
      if (ev instanceof KeyboardEvent && ev.key !== "Escape") return;
      if (ev instanceof KeyboardEvent) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", stop, true);
      if (!ghost) return;
      ghost.remove();
      if (ev instanceof PointerEvent && ev.type === "pointerup") drop(ev);
      onDrag(false);
    };
    // Captured, so that the page inside the canvas frame cannot swallow the moves.
    tile.setPointerCapture(e.pointerId);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", stop, true);
  };
  /** True once after a drag, so that the click ending it does nothing. */
  const wasDrag = () => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  };
  return { begin, wasDrag };
}
