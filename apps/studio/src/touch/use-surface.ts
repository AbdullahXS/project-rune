import { type RefObject, useEffect, useRef } from "react";
import { type Surface, touchSurface } from "./surface.ts";

/** Fingers for a canvas that is one element of the window. */
export function useTouchSurface(ref: RefObject<HTMLElement | null>, surface: Surface): void {
  const latest = useRef(surface);
  latest.current = surface;
  const now = useRef<{ el: HTMLElement; off(): void } | null>(null);
  // After every render: a dialog brings its content a moment later.
  useEffect(() => {
    const el = ref.current;
    if (now.current?.el === el) return;
    now.current?.off();
    now.current = el && { el, off: touchSurface(() => latest.current).attach(el) };
  });
  useEffect(
    () => () => {
      now.current?.off();
      now.current = null;
    },
    [],
  );
}
