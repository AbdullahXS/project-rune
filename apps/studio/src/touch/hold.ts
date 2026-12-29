/**
 * A held finger opens what a right click opens, everywhere outside the canvases (surface.ts).
 * Android and Windows send that event by themselves; iPhone and iPad do not.
 */
const PRESS = 500;
const STILL = 8;

export function watchHeldFingers(): void {
  let timer = 0;
  let from: PointerEvent | null = null;
  let opened = false;
  const stop = () => {
    clearTimeout(timer);
    from = null;
  };
  document.addEventListener("pointerdown", (e) => {
    stop();
    opened = false;
    if (e.pointerType !== "touch" || !e.isPrimary || !(e.target instanceof Element)) return;
    // Text that can be selected keeps the phone's own menu.
    if (e.target.closest("input, textarea, [contenteditable='true']")) return;
    from = e;
    const { target } = e;
    timer = window.setTimeout(() => {
      if (!from) return;
      const menu = new PointerEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        composed: true,
        clientX: e.clientX,
        clientY: e.clientY,
        screenX: e.screenX,
        screenY: e.screenY,
        button: 2,
        pointerType: "touch",
        pointerId: e.pointerId,
      });
      target.dispatchEvent(menu);
      opened = menu.defaultPrevented;
      from = null;
      // What was pressed is no longer being pressed.
      if (opened) {
        const { pointerId, pointerType, isPrimary } = e;
        const off = { bubbles: true, pointerId, pointerType, isPrimary };
        target.dispatchEvent(new PointerEvent("pointercancel", off));
      }
    }, PRESS);
  });
  document.addEventListener("pointermove", (e) => {
    if (from && Math.hypot(e.clientX - from.clientX, e.clientY - from.clientY) > STILL) stop();
  });
  document.addEventListener("pointercancel", stop);
  document.addEventListener("pointerup", stop);
  document.addEventListener("scroll", stop, { capture: true, passive: true });
  // The browser did it itself.
  document.addEventListener(
    "contextmenu",
    (e) => {
      if (e.isTrusted) stop();
      if (e.isTrusted && opened) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
  // Lifting the finger is not a press on what lies under it.
  document.addEventListener(
    "click",
    (e) => {
      if (!opened || !e.isTrusted) return;
      opened = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}
