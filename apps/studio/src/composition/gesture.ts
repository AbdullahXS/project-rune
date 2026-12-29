import type { PointerEvent as ReactPointerEvent } from "react";

/** Escape gives a drag up; so do undo and redo, which must not change what is under it. */
export const givesUp = (ev: KeyboardEvent) =>
  ev.key === "Escape" || ((ev.ctrlKey || ev.metaKey) && /^[zy]$/i.test(ev.key));

/**
 * Whether a drag shall not snap: Control, or Command on Apple's devices. The Windows key is no such
 * key: it belongs to the system and may be down by accident.
 */
export const isFree = (ev: { ctrlKey: boolean; metaKey: boolean }) =>
  ev.ctrlKey || (ev.metaKey && /Mac|iP(hone|ad|od)/.test(navigator.platform));

/** One pointer drag: moves, release, and the keys above to give it up. */
export function drag(
  e: ReactPointerEvent | PointerEvent,
  handlers: {
    move(ev: PointerEvent, dx: number, dy: number): void;
    /** `moved` is false for a plain click. */
    end(moved: boolean): void;
    cancel?(): void;
  },
  threshold = 3,
): void {
  const { clientX: x0, clientY: y0, pointerId } = e;
  const target = e.target as Element;
  const win = target.ownerDocument.defaultView ?? window;
  let moved = false;
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    const dx = ev.clientX - x0;
    const dy = ev.clientY - y0;
    if (!moved && Math.hypot(dx, dy) < threshold) return;
    moved = true;
    handlers.move(ev, dx, dy);
  };
  const off = () => {
    win.removeEventListener("pointermove", move);
    win.removeEventListener("pointerup", up);
    win.removeEventListener("pointercancel", cancel);
    win.removeEventListener("keydown", key, true);
  };
  const up = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    off();
    handlers.end(moved);
  };
  const cancel = () => {
    off();
    (handlers.cancel ?? (() => handlers.end(false)))();
  };
  const key = (ev: KeyboardEvent) => {
    if (!givesUp(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    cancel();
  };
  win.addEventListener("pointermove", move);
  win.addEventListener("pointerup", up);
  win.addEventListener("pointercancel", cancel);
  win.addEventListener("keydown", key, true);
}
