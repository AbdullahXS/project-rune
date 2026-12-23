/** Shows a picture differently on the canvas for a moment, without changing the document. */
import type { Filter } from "./picture-model.ts";
import { filterCss } from "./picture-model.ts";

function parts(nodeId: string): { frame: HTMLElement; image: HTMLImageElement }[] {
  const pages = document.querySelectorAll<HTMLIFrameElement>('iframe[title="Page preview"]');
  return [...pages].flatMap((page) =>
    [
      ...(page.contentDocument?.querySelectorAll<HTMLElement>(`[data-rune-id="${nodeId}"]`) ?? []),
    ].flatMap((frame) => {
      const image = frame.matches("img") ? (frame as HTMLImageElement) : frame.querySelector("img");
      return image ? [{ frame, image }] : [];
    }),
  );
}

const real = new WeakMap<HTMLImageElement, string>();

/** `url` null keeps the picture; `filter` undefined keeps the filter it has. */
export function showOnPage(nodeId: string, url: string | null, filter?: Filter | null): void {
  for (const { frame, image } of parts(nodeId)) {
    if (url) {
      if (!real.has(image)) real.set(image, image.src);
      image.src = url;
    }
    // A shadow follows the outline and needs the page's own colours, so it is left alone.
    if (filter !== undefined && !filter?.dropShadow) frame.style.filter = filterCss(filter ?? {});
  }
}

/** Back to what the document says. After a change the page has already set the new picture. */
export function showDocument(nodeId: string, changed = false): void {
  for (const { frame, image } of parts(nodeId)) {
    frame.style.removeProperty("filter");
    const src = real.get(image);
    real.delete(image);
    if (src && !changed) image.src = src;
  }
}
