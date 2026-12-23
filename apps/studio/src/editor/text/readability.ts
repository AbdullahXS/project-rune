/** How easily a text reads: letters per line and contrast with what is really behind it. */
import type { RuneDocument, StyleProps } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { getBridge } from "../bridge.ts";
import { coloursBehind } from "../colour/behind.ts";
import {
  type Against,
  contrastOf,
  hexOf,
  nearestPassing,
  parseAny,
  toOklch,
} from "../colour/maths.ts";
import { toHex } from "../inspector/effective.ts";
import { liveElement } from "../inspector/live-element.ts";

type Rgba = NonNullable<ReturnType<typeof parseAny>>;

export interface Reading {
  nodeId: string;
  /** Letters on an average full line; null for a text of one or two lines. */
  perLine: number | null;
  contrast: number | null;
  need: number;
  problems: ("contrast" | "long" | "small")[];
  /** What puts it right. */
  fix: StyleProps;
  /** The contrast after the fix. */
  after: number | null;
}

export const LONG = 80;
const IDEAL = 66;
const SMALL = 12;

/** Lines as the browser broke them: letters and the width they take. */
function lines(el: HTMLElement): { letters: number; width: number }[] {
  const doc = el.ownerDocument;
  const range = doc.createRange();
  const out: { letters: number; width: number; top: number; left: number }[] = [];
  const walker = doc.createTreeWalker(el, 4);
  let count = 0;
  for (let t = walker.nextNode(); t && count < 6000; t = walker.nextNode()) {
    const text = t.nodeValue ?? "";
    for (const m of text.matchAll(/\S+\s*/g)) {
      count += m[0].length;
      if (count > 6000) break;
      range.setStart(t, m.index);
      range.setEnd(t, m.index + m[0].trimEnd().length);
      const box = range.getClientRects()[0];
      if (!box) continue;
      const last = out.at(-1);
      if (last && Math.abs(last.top - box.top) < box.height / 2) {
        last.letters += m[0].length;
        last.width = box.right - last.left;
      } else {
        out.push({ letters: m[0].length, width: box.width, top: box.top, left: box.left });
      }
    }
  }
  return out;
}

/** The colours of the picture under a text, from a small grid of its pixels. */
function pictureBehind(el: HTMLElement): Rgba[] | null {
  const doc = el.ownerDocument;
  const view = doc.defaultView!;
  const box = el.getBoundingClientRect();
  const canvas = document.createElement("canvas");
  const [across, down] = [6, 4];
  const under = (x: number, y: number) =>
    doc
      .elementsFromPoint(x, y)
      .find((e): e is HTMLImageElement => e instanceof view.HTMLImageElement && e.naturalWidth > 0);
  const found: Rgba[] = [];
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (!pen) return null;
  for (let i = 0; i < across * down; i++) {
    const x = box.left + (box.width * ((i % across) + 0.5)) / across;
    const y = box.top + (box.height * (Math.floor(i / across) + 0.5)) / down;
    const img = under(x, y);
    if (!img) continue;
    const r = img.getBoundingClientRect();
    const fit = view.getComputedStyle(img).objectFit;
    let kx = r.width / img.naturalWidth;
    let ky = r.height / img.naturalHeight;
    if (fit === "cover") kx = ky = Math.max(kx, ky);
    if (fit === "contain") kx = ky = Math.min(kx, ky);
    const left = r.left + (r.width - img.naturalWidth * kx) / 2;
    const top = r.top + (r.height - img.naturalHeight * ky) / 2;
    try {
      pen.clearRect(0, 0, 1, 1);
      // An area, not one pixel, so that grain in a photo does not decide.
      pen.drawImage(img, (x - left) / kx - 4, (y - top) / ky - 4, 8, 8, 0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = pen.getImageData(0, 0, 1, 1).data;
      if (alpha > 250) found.push({ r: red, g: green, b: blue, a: 1 });
    } catch {
      return null;
    }
  }
  return found.length > 0 ? found : null;
}

/** The design's own colour closest to the one there is, or the nearest shade that passes. */
function readableColour(doc: RuneDocument, now: Rgba, against: Against) {
  const ok = toOklch(now);
  const far = (c: Rgba) => {
    const o = toOklch(c);
    const angle = ((o.h - ok.h) * Math.PI) / 180;
    const chroma = o.c * o.c + ok.c * ok.c - 2 * o.c * ok.c * Math.cos(angle);
    return (o.l - ok.l) ** 2 + chroma;
  };
  const own = Object.entries(doc.dna.color)
    .flatMap(([key, { value }]) => {
      const c = parseAny(value);
      return c && c.a === 1 && contrastOf(c, against) >= against.need
        ? [{ paint: { token: `color.${key}` } as string | { token: string }, colour: c }]
        : [];
    })
    .sort((a, b) => far(a.colour) - far(b.colour))[0];
  if (own) return own;
  const shade = nearestPassing(now, against);
  return shade && { paint: hexOf(shade) as string | { token: string }, colour: shade };
}

export function readingOf(store: EditorStore, nodeId: string): Reading | null {
  const { doc } = store.getState();
  const bridge = getBridge(store);
  const css = bridge?.style(nodeId);
  const el = liveElement(nodeId);
  if (!bridge || !css || !el || !el.textContent?.trim()) return null;
  const size = Number.parseFloat(css.fontSize) || 16;
  const need = size >= 24 || (size >= 18.66 && Number(css.fontWeight) >= 700) ? 3 : 4.5;
  const problems: Reading["problems"] = [];
  const fix: StyleProps = {};

  const all = lines(el);
  const full = all.slice(0, -1);
  const perLine =
    all.length > 2 ? Math.round(full.reduce((n, l) => n + l.letters, 0) / full.length) : null;
  if (perLine !== null && perLine > LONG) {
    problems.push("long");
    const width = full.reduce((n, l) => n + l.width, 0) / full.length;
    fix.maxWidth = Math.round((width / perLine) * IDEAL);
  }
  if (size < SMALL) {
    problems.push("small");
    fix.fontSize = SMALL;
  }

  let contrast: number | null = null;
  let after: number | null = null;
  const letters = parseAny(toHex(css.color) ?? "");
  const painted = css.backgroundClip.includes("text");
  if (letters && !painted) {
    const behind = coloursBehind(doc, nodeId, bridge, true) ?? pictureBehind(el);
    if (behind) {
      const against: Against = { role: "text", behind, need };
      contrast = contrastOf(letters, against);
      after = contrast;
      if (contrast < need) {
        problems.push("contrast");
        const better = readableColour(doc, letters, against);
        if (better) {
          fix.color = better.paint as NonNullable<StyleProps["color"]>;
          after = contrastOf(better.colour, against);
        }
      }
    }
  }
  return { nodeId, perLine, contrast, need, problems, fix, after };
}
