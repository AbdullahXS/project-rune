/**
 * Shows a picture in a frame of the canvas without storing anything: only the page on screen is
 * changed, so its crop rules, mask and effects apply to it as they will when it is placed.
 */
import { elementOf, type Target } from "../fit/frame.ts";

type Undo = () => void;

/** Sets styles and attributes, and remembers how to take them back. */
function change(
  el: HTMLElement,
  styles: Record<string, string>,
  attributes: Record<string, string> = {},
): Undo {
  const style = el.getAttribute("style");
  const before = Object.keys(attributes).map((k) => [k, el.getAttribute(k)] as const);
  for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
  return () => {
    for (const [k, v] of [...before, ["style", style] as const]) {
      if (v === null) el.removeAttribute(k);
      else el.setAttribute(k, v);
    }
  };
}

/** Shows `url` (a picture of the given size) there; the answer takes it away again. */
export function tryIn(
  target: Target,
  url: string,
  size: { width: number; height: number },
): Undo | null {
  const el = elementOf(target.nodeId);
  if (!el) return null;
  const cover = {
    "background-image": `url("${url}")`,
    "background-size": "cover",
    "background-repeat": "no-repeat",
  };
  if (target.kind === "background")
    return change(el, { ...cover, "background-position": "center" });
  const natural = { src: url, width: String(size.width), height: String(size.height) };
  if (el instanceof (el.ownerDocument.defaultView?.HTMLImageElement ?? HTMLImageElement)) {
    return change(el, {}, natural);
  }
  const image = el.querySelector("img");
  if (!image) {
    // An empty frame: its box says "No image", which gives way to the picture.
    const at = el.ownerDocument.defaultView?.getComputedStyle(el).objectPosition || "50% 50%";
    return change(el, { ...cover, "background-position": at, color: "transparent" });
  }
  // A cropped or turned picture: placing drops the crop, which belonged to the old one.
  const whole = { left: "0", top: "0", width: "100%", height: "100%" };
  const undo = [
    change(image, whole, natural),
    change(el, { "--rp-r": String(size.width / size.height) }),
  ];
  return () => {
    for (const one of undo) one();
  };
}
