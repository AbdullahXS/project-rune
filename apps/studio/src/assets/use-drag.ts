/**
 * Pressing and dragging an asset out of a list: onto the page, the timeline or the picture of a
 * film. A short press stays a click. Not with a finger, which scrolls the list; there a press puts
 * the asset in.
 */
import type { Asset } from "@rune/document";
import { type PointerEvent as ReactPointerEvent, useRef } from "react";
import type { Session } from "../composition/session.ts";
import { clampLeft, fitPps, toTime, toX } from "../composition/timeline-math.ts";
import { dropOnPage } from "../editor/vector/drag-place.ts";
import type { EditorStore } from "../store/editor-store.ts";
import type { FilmSpot } from "./film-place.ts";
import "./assets.css";

type Point = { clientX: number; clientY: number };

const inside = (r: DOMRect, { clientX: x, clientY: y }: Point) =>
  x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

export interface Target extends FilmSpot {
  /** Marks the place while the pointer is over it. */
  mark: { left: number; top: number; width: number; height: number };
}

/** What of a film lies under the pointer. */
export function filmTarget(session: Session, doc: Document, point: Point): Target | null {
  const comp = session.comp();
  const line = doc.querySelector(".comp-timeline");
  const ruler = line?.querySelector(".tl-ruler");
  if (line && ruler && inside(line.getBoundingClientRect(), point)) {
    const [box, r] = [line.getBoundingClientRect(), ruler.getBoundingClientRect()];
    const view = session.view.getState();
    const fit = fitPps(r.width, comp.duration);
    const pps = view.pps ? Math.max(fit, view.pps) : fit;
    const left = clampLeft(view.left, pps, { width: r.width, duration: comp.duration });
    const raw = toTime(Math.max(0, point.clientX - r.left), left, pps);
    const time = Math.round(Math.min(comp.duration, Math.max(0, raw)) * comp.fps) / comp.fps;
    const x = r.left + toX(time, left, pps);
    return { time, mark: { left: x, top: r.top, width: 0, height: box.bottom - r.top } };
  }
  const stage = doc.querySelector(".comp-stage");
  const paper = stage?.querySelector(".comp-paper");
  if (stage && paper && inside(stage.getBoundingClientRect(), point)) {
    const [area, p] = [stage.getBoundingClientRect(), paper.getBoundingClientRect()];
    const { left, top, width, height } = area;
    const place = (at: number, from: number, size: number, of: number) =>
      Math.round(((at - from) / (size || 1)) * of);
    // Beside the picture it would not be seen, so there it goes to the middle.
    const at: [number, number] | undefined = inside(p, point)
      ? [
          place(point.clientX, p.left, p.width, comp.width),
          place(point.clientY, p.top, p.height, comp.height),
        ]
      : undefined;
    return { ...(at && { at }), mark: { left, top, width, height } };
  }
  return null;
}

export function useAssetDrag(store: EditorStore, session: Session | null) {
  const dragged = useRef(false);

  const begin = (e: ReactPointerEvent<HTMLElement>, asset: Asset) => {
    dragged.current = false;
    if (e.button !== 0 || e.pointerType === "touch" || e.ctrlKey || e.metaKey || e.shiftKey) return;
    // A page shows pictures and drawings; a film shows everything but fonts.
    if (session ? asset.kind === "font" : asset.kind !== "image" && asset.kind !== "vector") return;
    const tile = e.currentTarget;
    const doc = tile.ownerDocument;
    const win = doc.defaultView ?? window;
    const start = { x: e.clientX, y: e.clientY };
    let ghost: HTMLElement | null = null;
    let mark: HTMLElement | null = null;
    const move = (ev: PointerEvent) => {
      if (!ghost) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
        dragged.current = true;
        const picture = tile.querySelector("img, .ap-ink, .ap-none") ?? tile;
        const size = picture.getBoundingClientRect();
        ghost = picture.cloneNode(true) as HTMLElement;
        ghost.classList.add("drag-ghost");
        ghost.style.width = `${size.width}px`;
        ghost.style.height = `${size.height}px`;
        doc.body.append(ghost);
        mark = doc.createElement("div");
        mark.className = "drop-mark";
        doc.body.append(mark);
      }
      ghost.style.translate = `${ev.clientX}px ${ev.clientY}px`;
      const target = session ? filmTarget(session, doc, ev) : null;
      if (!mark) return;
      mark.hidden = !target;
      if (!target) return;
      mark.dataset.line = String(target.mark.width === 0);
      for (const side of ["left", "top", "width", "height"] as const) {
        mark.style[side] = `${target.mark[side]}px`;
      }
    };
    const stop = (ev: PointerEvent | KeyboardEvent) => {
      const key = "key" in ev;
      if (key && ev.key !== "Escape") return;
      if (key) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      win.removeEventListener("pointermove", move);
      win.removeEventListener("pointerup", stop);
      win.removeEventListener("pointercancel", stop);
      win.removeEventListener("keydown", stop, true);
      if (!ghost) return;
      ghost.remove();
      mark?.remove();
      if (key || ev.type !== "pointerup") return;
      if (!session) return void dropOnPage(store, ev, asset);
      const target = filmTarget(session, doc, ev);
      if (target) void import("./film-place.ts").then((m) => m.placeInFilm(session, asset, target));
    };
    // Captured, so that the page inside the canvas frame cannot swallow the moves.
    tile.setPointerCapture(e.pointerId);
    win.addEventListener("pointermove", move);
    win.addEventListener("pointerup", stop);
    win.addEventListener("pointercancel", stop);
    win.addEventListener("keydown", stop, true);
  };

  /** True once after a drag, so that the click ending it does nothing. */
  const wasDrag = () => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  };
  return { begin, wasDrag };
}
