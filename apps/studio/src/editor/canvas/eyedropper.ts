/** The eyedropper: takes the colour under the pointer, as a design token when it is one. */
import type { RuneDocument } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { run, styleOp, targetsOf } from "../commands.ts";
import type { Point } from "../geometry/rect.ts";
import { toHex } from "../inspector/effective.ts";
import type { Paint } from "./live-shape.ts";
import { paintShapes, vectorOf } from "./shape-ops.ts";
import { toolState } from "./tool-state.ts";

export interface Sample {
  paint: Paint;
  hex: string;
  label: string;
  /** The element it came from. */
  nodeId: string | null;
}

const WORDS = ["text", "heading", "link"];

/** One pixel of a picture, or null when it cannot be read. */
function pixel(img: HTMLImageElement, p: Point): string | null {
  const r = img.getBoundingClientRect();
  const { naturalWidth: nw, naturalHeight: nh } = img;
  if (!nw || !nh || r.width < 1 || r.height < 1) return null;
  const css = img.ownerDocument.defaultView!.getComputedStyle(img);
  let kx = r.width / nw;
  let ky = r.height / nh;
  if (css.objectFit === "cover") kx = ky = Math.max(kx, ky);
  else if (css.objectFit === "contain") kx = ky = Math.min(kx, ky);
  const [ox = 50, oy = 50] = css.objectPosition.split(" ").map((v) => Number.parseFloat(v));
  const x = (p.x - r.left - ((r.width - nw * kx) * ox) / 100) / kx;
  const y = (p.y - r.top - ((r.height - nh * ky) * oy) / 100) / ky;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  try {
    ctx.drawImage(img, x, y, 1, 1, 0, 0, 1, 1);
    const [red = 0, green = 0, blue = 0, alpha = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return alpha < 8 ? null : (toHex(`rgb(${red} ${green} ${blue})`) ?? null);
  } catch {
    return null;
  }
}

function hexAt(frame: Document, p: Point): { hex: string; el: Element } | null {
  const view = frame.defaultView!;
  for (const el of frame.elementsFromPoint(p.x, p.y)) {
    const css = view.getComputedStyle(el);
    if (el instanceof view.SVGGeometryElement) {
      const hex = toHex(css.fill) ?? toHex(css.stroke);
      if (hex && hex !== "transparent") return { hex: hex.slice(0, 7), el };
      continue;
    }
    if (el instanceof view.HTMLImageElement) {
      const hex = pixel(el, p);
      if (hex) return { hex, el };
      continue;
    }
    // On a letter the letter's colour is meant, not what is behind it.
    const words = [...el.childNodes].some((n) => {
      if (n.nodeType !== 3) return false;
      const range = frame.createRange();
      range.selectNodeContents(n);
      return [...range.getClientRects()].some(
        (r) => p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom,
      );
    });
    const ink = words ? toHex(css.color) : undefined;
    if (ink && ink !== "transparent") return { hex: ink.slice(0, 7), el };
    const back = toHex(css.backgroundColor);
    if (back && back !== "transparent") return { hex: back.slice(0, 7), el };
  }
  return null;
}

export function sampleAt(doc: RuneDocument, frame: Document, p: Point): Sample | null {
  const hit = hexAt(frame, p);
  if (!hit) return null;
  const same = Object.entries(doc.dna.color).find(
    ([, c]) => c.value.toLowerCase() === hit.hex.toLowerCase(),
  );
  return {
    hex: hit.hex,
    paint: same ? { token: `color.${same[0]}` } : hit.hex,
    label: same ? same[0] : hit.hex,
    nodeId: hit.el.closest("[data-rune-id]")?.getAttribute("data-rune-id") ?? null,
  };
}

/** Gives a paint to the selection: the letters of a text, the fill of everything else. */
export function applyPaint(
  store: EditorStore,
  paint: Paint,
  part: "fill" | "stroke" = "fill",
  coalesceKey?: string,
): void {
  const { doc } = store.getState();
  const ids = targetsOf(store);
  if (ids.length === 0) {
    toolState.setState(part === "fill" ? { fill: paint } : { stroke: paint });
    return;
  }
  const label = part === "fill" ? "Fill" : "Stroke";
  const shapes = ids.filter((id) => vectorOf(doc, id));
  const others = ids.filter((id) => !shapes.includes(id));
  const color = paint === "none" ? "transparent" : paint;
  const width = toolState.getState().strokeWidth || 2;
  // Two kinds of change; the shared key makes them one step.
  const key = shapes.length && others.length ? (coalesceKey ?? `paint:${Date.now()}`) : coalesceKey;
  if (shapes.length > 0) {
    paintShapes(
      store,
      shapes,
      (node) => {
        const outline = node.fill === "none" && node.stroke !== undefined;
        if (part === "stroke" || outline) {
          return { ...node, stroke: paint, strokeWidth: node.strokeWidth || width };
        }
        const { fillGradient: _, ...rest } = node;
        return { ...rest, fill: paint };
      },
      label,
      key,
    );
  }
  run(
    store,
    others.map((id) => {
      const words = WORDS.includes(doc.nodes[id]?.type ?? "");
      if (part === "stroke") {
        const has = doc.nodes[id]?.style.base.borderWidth;
        return styleOp(store, id, {
          borderColor: color,
          ...(!has && { borderWidth: width, borderStyle: "solid" }),
        });
      }
      return words
        ? styleOp(store, id, { color }, ["textGradient"])
        : styleOp(store, id, { backgroundColor: color });
    }),
    label,
    key,
  );
}
