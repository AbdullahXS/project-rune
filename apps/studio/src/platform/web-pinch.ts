interface Pinch extends UIEvent {
  /** How far apart the fingers are, against where they began. */
  scale: number;
  clientX: number;
  clientY: number;
}

/**
 * Safari on a Mac has events of its own for two fingers on the trackpad, and would zoom the whole
 * window. Every other browser sends a wheel with Ctrl held, which all stages of Rune understand,
 * so it is turned into that. Where fingers touch the screen itself, nothing is done here.
 */
export function pinchAsWheel(target: Document): () => void {
  if (!("GestureEvent" in window) || navigator.maxTouchPoints > 0) return () => {};
  let before = 1;
  const start = (e: Event) => {
    e.preventDefault();
    before = 1;
  };
  const change = (e: Event) => {
    e.preventDefault();
    const { scale, clientX, clientY } = e as Pinch;
    if (!(scale > 0) || scale === before) return;
    // As Chromium tells it: the picture grows by e^(-deltaY / 100).
    const deltaY = -100 * Math.log(scale / before);
    before = scale;
    e.target?.dispatchEvent(
      new WheelEvent("wheel", {
        bubbles: true,
        cancelable: true,
        ctrlKey: true,
        deltaY,
        clientX,
        clientY,
      }),
    );
  };
  target.addEventListener("gesturestart", start, { passive: false });
  target.addEventListener("gesturechange", change, { passive: false });
  return () => {
    target.removeEventListener("gesturestart", start);
    target.removeEventListener("gesturechange", change);
  };
}
