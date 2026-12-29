import { hold } from "../../touch/state.ts";

/**
 * A drag in the editor window; Escape cancels. Measured in the page's own pixels: those of the
 * screen are others when the browser is zoomed.
 */
export function drag(
  e: React.PointerEvent,
  on: {
    move(dx: number, dy: number): void;
    end(): void;
    cancel(): void;
    /** Call `end` even when the pointer never moved. */
    click?: boolean;
  },
): void {
  const start = { x: e.clientX, y: e.clientY };
  const target = e.currentTarget;
  hold(target, e.pointerId);
  let moved = false;
  const move = (event: PointerEvent) => {
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 3) return;
    moved = true;
    on.move(dx, dy);
  };
  const done = (commit: boolean) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", lost);
    window.removeEventListener("keydown", key, true);
    if (commit && (moved || on.click)) on.end();
    else on.cancel();
  };
  const up = () => done(true);
  const lost = () => done(false);
  const key = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    done(false);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", lost);
  window.addEventListener("keydown", key, true);
}
