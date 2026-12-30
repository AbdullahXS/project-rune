/** Folds the toolbar by the room it really has: large text, names and long titles take some too. */
import { type RefObject, useLayoutEffect } from "react";

/** 0 shows everything; each step in topbar.css gives way a little more. */
const LAST = 5;

export function useFold(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return;
    const fit = () => {
      let step = 0;
      delete bar.dataset.least;
      delete bar.dataset.full;
      do bar.dataset.fold = String(step);
      while (bar.scrollWidth > bar.clientWidth && step++ < LAST);
      // On a phone there may be one button more than fits, such as a request for a review.
      if (bar.scrollWidth > bar.clientWidth) bar.dataset.least = "";
      // Signed in there are two more: the bell gives way, which the start page has as well.
      if (bar.scrollWidth > bar.clientWidth) bar.dataset.full = "";
    };
    fit();
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver === "undefined") return;
    const size = new ResizeObserver(fit);
    size.observe(bar);
    const content = new MutationObserver(fit);
    content.observe(bar, { subtree: true, childList: true, characterData: true });
    // Settings > Appearance writes on the root.
    content.observe(document.documentElement, { attributes: true });
    return () => {
      size.disconnect();
      content.disconnect();
    };
  }, [ref]);
}
