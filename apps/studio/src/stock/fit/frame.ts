/** The picture frame that is selected, read from the page as the canvas shows it. */
import { parseColor } from "@rune/graphics";
import type { EditorStore } from "../../store/editor-store.ts";
import type { FrameSpec, Rgb, TextSpot } from "./measure.ts";

export interface Target {
  nodeId: string;
  /** A picture element shows the picture itself; a frame or section takes it as background. */
  kind: "picture" | "background";
}

/** The selected element, if a picture can go into it. */
export function targetOf(store: EditorStore): Target | null {
  const { doc, selection, componentId } = store.getState();
  const node = selection && !componentId ? doc.nodes[selection] : undefined;
  if (!node) return null;
  if (node.type === "image") return { nodeId: node.id, kind: "picture" };
  return node.type === "frame" || node.type === "section"
    ? { nodeId: node.id, kind: "background" }
    : null;
}

export function elementOf(nodeId: string): HTMLElement | null {
  for (const frame of document.querySelectorAll<HTMLIFrameElement>("iframe.canvas-frame")) {
    const found = frame.contentDocument?.querySelector<HTMLElement>(
      `[data-rune-id="${CSS.escape(nodeId)}"]`,
    );
    if (found) return found;
  }
  return null;
}

const rgb = (value: string): Rgb | null => {
  const c = parseColor(value);
  return c ? ([c.r, c.g, c.b].map((v) => Math.round(Math.max(0, Math.min(255, v)))) as Rgb) : null;
};

/** Whether something solid lies between the text and the picture behind it. */
function covered(text: Element, target: Element, view: Window): boolean {
  for (let at: Element | null = text; at && !at.contains(target); at = at.parentElement) {
    if (at === target) break;
    const style = view.getComputedStyle(at);
    if (style.backgroundImage !== "none") return true;
    if ((parseColor(style.backgroundColor)?.a ?? 0) > 0.9) return true;
  }
  return false;
}

/** Every text lying over the element, with where and in what colour. */
function textsOver(target: HTMLElement): TextSpot[] {
  const view = target.ownerDocument.defaultView;
  if (!view) return [];
  const frame = target.getBoundingClientRect();
  const spots: TextSpot[] = [];
  const over = Node.DOCUMENT_POSITION_FOLLOWING | Node.DOCUMENT_POSITION_CONTAINED_BY;
  for (const el of target.ownerDocument.body.querySelectorAll("*")) {
    if (el === target || !(target.compareDocumentPosition(el) & over)) continue;
    const words = [...el.childNodes].filter((c) => c.nodeType === 3 && c.textContent?.trim());
    if (!words.length) continue;
    const style = view.getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") {
      continue;
    }
    const range = target.ownerDocument.createRange();
    range.selectNodeContents(el);
    const box = range.getBoundingClientRect();
    const x0 = Math.max(box.left, frame.left);
    const y0 = Math.max(box.top, frame.top);
    const x1 = Math.min(box.right, frame.right);
    const y1 = Math.min(box.bottom, frame.bottom);
    const colour = rgb(style.color);
    if (x1 - x0 < 2 || y1 - y0 < 2 || !colour || covered(el, target, view)) continue;
    const size = Number.parseFloat(style.fontSize);
    spots.push({
      box: {
        x: (x0 - frame.left) / frame.width,
        y: (y0 - frame.top) / frame.height,
        width: (x1 - x0) / frame.width,
        height: (y1 - y0) / frame.height,
      },
      colour,
      need: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5,
    });
  }
  return spots.slice(0, 40);
}

const share = (value: string | undefined) => {
  const n = Number.parseFloat(value ?? "");
  return value?.endsWith("%") && Number.isFinite(n) ? Math.max(0, Math.min(1, n / 100)) : 0.5;
};

export function frameSpec(store: EditorStore, target: Target): FrameSpec | null {
  const el = elementOf(target.nodeId);
  const view = el?.ownerDocument.defaultView;
  if (!el || !view) return null;
  const { width, height } = el.getBoundingClientRect();
  if (width < 1 || height < 1) return null;
  const at = view.getComputedStyle(el).objectPosition.split(" ");
  const colours = Object.values(store.getState().doc.dna.color)
    .map((c) => rgb(c.value))
    .filter((c): c is Rgb => c !== null);
  return {
    width,
    height,
    at: target.kind === "picture" ? { x: share(at[0]), y: share(at[1]) } : { x: 0.5, y: 0.5 },
    texts: textsOver(el),
    colours,
  };
}
