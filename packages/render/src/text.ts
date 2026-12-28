import { firstStrong, hasRtl } from "@rune/graphics";
import type { FrameContent } from "@rune/motion";

export type TextContent = Extract<FrameContent, { type: "text" }>;

export interface TextLine {
  text: string;
  /** Left end of the line in layer pixels. */
  x: number;
  /** Baseline. */
  y: number;
  width: number;
  /** Its paragraph reads from the right. */
  rtl?: boolean;
}

const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}";
/** Where a line may break: at spaces, after hyphens and between CJK characters. */
const UNITS = new RegExp(`\\s+|[${CJK}]|[^\\s\\-${CJK}]+-*|-+`, "gu");

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

const graphemes = (s: string) => [...new Intl.Segmenter().segment(s)].map((part) => part.segment);

/** Greedy wrapping. `measure` gives the width of a string as it would be drawn. */
export function wrapText(
  text: string,
  width: number | undefined,
  measure: (s: string) => number,
): string[] {
  const paragraphs = text.split(/\r\n|\r|\n/);
  if (width === undefined) return paragraphs;
  const fits = (s: string) => measure(s.trimEnd()) <= width + 0.01;
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    let line = "";
    for (const unit of paragraph.match(UNITS) ?? []) {
      if (fits(line + unit)) {
        line += unit;
        continue;
      }
      if (/^\s+$/.test(unit)) {
        line += unit;
        continue;
      }
      if (line.trim()) {
        lines.push(line.trimEnd());
        line = "";
      }
      if (fits(unit)) {
        line = unit;
        continue;
      }
      // A word wider than the box is broken between letters.
      for (const letter of graphemes(unit)) {
        if (line && !fits(line + letter)) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/** `align` is relative to x = 0, or to the box from 0 to `width` when one is set. */
export function placeLines(
  content: Pick<TextContent, "size" | "leading" | "align" | "width" | "fromBottom">,
  lines: string[],
  measure: (s: string) => number,
): TextLine[] {
  const first = content.fromBottom ? 1 - lines.length : 0;
  const share = content.align === "center" ? 0.5 : content.align === "right" ? 1 : 0;
  return lines.map((text, i) => {
    const width = text ? measure(text) : 0;
    return {
      text,
      width,
      x:
        ((content.width ?? 0) - width) * share +
        (content.fromBottom ? -(content.width ?? 0) / 2 : 0),
      y: (first + i) * content.size * content.leading,
    };
  });
}

/** Sets a 2D context up for a text layer; the caller's transform gives the output size. */
export function applyFont(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  content: TextContent,
  family: string,
) {
  ctx.font = `${content.italic ? "italic " : ""}${content.weight} ${content.size}px ${family}`;
  ctx.letterSpacing = `${content.tracking * content.size}px`;
  ctx.textAlign = "left";
  // Lines of right-to-left paragraphs set this for themselves.
  ctx.direction = "ltr";
  ctx.textBaseline = "alphabetic";
  ctx.fontKerning = "normal";
  ctx.textRendering = "geometricPrecision";
}

/** Size letters are measured and drawn at when they move by themselves. */
export const LETTER_SIZE = 100;
const letterCache = new Map<string, { text: string; x: number }[]>();

const ASCII = /^[!-~]+$/;
const ligatures = new Map<string, boolean>();

/** Whether the font draws two letters as one shape, which spacing them apart would undo. */
function ligates(ctx: Context, pair: string, key: string): boolean {
  if (!ASCII.test(pair)) return false;
  const id = `${key}|${pair}`;
  let known = ligatures.get(id);
  if (known === undefined) {
    const read = (spacing: string) => {
      ctx.letterSpacing = spacing;
      const m = ctx.measureText(pair);
      return [
        m.width,
        m.actualBoundingBoxRight,
        m.actualBoundingBoxAscent,
        m.actualBoundingBoxDescent,
      ];
    };
    const joined = read("0px");
    const apart = read("0.001px");
    known = joined.some((v, i) => Math.abs((v ?? 0) - (apart[i] ?? 0)) > 0.05);
    if (ligatures.size > 5000) ligatures.clear();
    ligatures.set(id, known);
  }
  return known;
}

/**
 * The letters of a line: its graphemes, with those the font joins kept together. Spaced-out text
 * has no ligatures, so only text without tracking joins any.
 */
export function clusters(
  ctx: Context,
  line: string,
  content: TextContent,
  family: string,
): string[] {
  const letters = graphemes(line);
  if (content.tracking !== 0 || letters.length < 2) return letters;
  const key = `${content.italic}|${content.weight}|${family}`;
  applyFont(ctx, { ...content, size: LETTER_SIZE, tracking: 0 }, family);
  const out = [letters[0] as string];
  for (let i = 1; i < letters.length; i++) {
    const letter = letters[i] as string;
    if (ligates(ctx, `${letters[i - 1]}${letter}`, key)) out[out.length - 1] += letter;
    else out.push(letter);
  }
  return out;
}

/** The letters of a line with their kerned places at `LETTER_SIZE`, without letter spacing. */
export function letterPlaces(
  ctx: Context,
  line: string,
  content: TextContent,
  family: string,
): { text: string; x: number }[] {
  const key = `${content.italic}|${content.weight}|${family}|${content.tracking === 0}|${line}`;
  let places = letterCache.get(key);
  if (!places) {
    if (letterCache.size > 2000) letterCache.clear();
    const letters = clusters(ctx, line, content, family);
    applyFont(ctx, { ...content, size: LETTER_SIZE, tracking: 0 }, family);
    // Spaced letters never join into ligatures, so a line without any is measured spaced.
    const joins = letters.some((l) => l.length > 1 && graphemes(l).length > 1);
    ctx.letterSpacing = joins ? "0px" : "0.001px";
    let before = "";
    places = letters.map((text) => {
      before += text;
      return { text, x: ctx.measureText(before).width - ctx.measureText(text).width };
    });
    letterCache.set(key, places);
  }
  return places;
}

/** Every paragraph wraps by itself and keeps the direction of its first letter. */
function directedLines(content: TextContent, measure: (s: string) => number): TextLine[] {
  const rtl: boolean[] = [];
  const lines = content.text.split(/\r\n|\r|\n/).flatMap((paragraph) => {
    const own = wrapText(paragraph, content.width, measure);
    const right = firstStrong(paragraph) === "rtl";
    for (const _ of own) rtl.push(right);
    return own;
  });
  return placeLines(content, lines, measure).map((l, i) => (rtl[i] ? { ...l, rtl: true } : l));
}

export interface TextLayout {
  lines: TextLine[];
  /** The layout box: advance widths and the font's ascent and descent. */
  box: { x: number; y: number; width: number; height: number };
  /** Everything the glyphs can touch, for sizing a texture. */
  ink: { x: number; y: number; width: number; height: number };
}

export function layoutText(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  content: TextContent,
  family: string,
): TextLayout {
  applyFont(ctx, content, family);
  // Canvas counts the letter spacing after the last letter too; it takes no room.
  const spacing = content.tracking * content.size;
  const measure = (s: string) => Math.max(0, ctx.measureText(s).width - (s ? spacing : 0));
  const lines = hasRtl(content.text)
    ? directedLines(content, measure)
    : placeLines(content, wrapText(content.text, content.width, measure), measure);
  const metrics = ctx.measureText("Hg");
  const ascent = metrics.fontBoundingBoxAscent || content.size * 0.9;
  const descent = metrics.fontBoundingBoxDescent || content.size * 0.25;
  const top = lines[0]?.y ?? 0;
  const last = lines.at(-1)?.y ?? 0;
  const side = content.fromBottom ? -(content.width ?? 0) / 2 : 0;
  const left = content.width !== undefined ? side : Math.min(0, ...lines.map((l) => l.x));
  const right =
    content.width !== undefined
      ? side + content.width
      : Math.max(0, ...lines.map((l) => l.x + l.width));
  const box = {
    x: left,
    y: top - ascent,
    width: right - left,
    height: last - top + ascent + descent,
  };
  let [x0, y0, x1, y1] = [box.x, box.y, box.x + box.width, box.y + box.height];
  for (const l of lines) {
    ctx.direction = l.rtl ? "rtl" : "ltr";
    const m = ctx.measureText(l.text);
    x0 = Math.min(x0, l.x - m.actualBoundingBoxLeft);
    x1 = Math.max(x1, l.x + m.actualBoundingBoxRight);
    y0 = Math.min(y0, l.y - m.actualBoundingBoxAscent);
    y1 = Math.max(y1, l.y + m.actualBoundingBoxDescent);
  }
  ctx.direction = "ltr";
  return { lines, box, ink: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } };
}
