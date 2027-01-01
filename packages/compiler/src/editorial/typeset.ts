/** Sets text in a column: paragraph by paragraph, so that a change costs one paragraph. */
import type { RuneDocument, RuneNode, TextRun } from "@rune/document";
import { below, freeStrip, type Rect } from "./around.ts";
import { hyphenatorFor } from "./hyphenate.ts";
import { advancesOf, measureVersion, typeSize } from "./measure.ts";
import {
  type BreakPoint,
  breakOffsets,
  breakParagraph,
  fillLine,
  type SetLine,
} from "./paragraph.ts";

export interface PlacedLine extends SetLine {
  height: number;
}
export interface SetParagraph {
  /** Offsets of the paragraph in the whole text. */
  start: number;
  end: number;
  lines: PlacedLine[];
}

export interface Story {
  text: string;
  runs: readonly TextRun[] | undefined;
}

export interface Around {
  width: number;
  rects: readonly Rect[];
  /** Where the first line begins. */
  top: number;
  rtl: boolean;
  step: number | undefined;
}

/** A place beside a picture narrower than this, in sizes of the type, stays empty. */
export const LEAST = 3;

interface Measured {
  points: BreakPoint[];
  hyphen: number;
  widths: Map<string, SetLine[]>;
}

const LIMIT = 4000;
const paragraphs = new Map<string, Measured>();
let known = { version: -1, dna: null as RuneDocument["dna"] | null };

/** The part of the look that decides how wide words are. */
export const WIDTH_KEYS = [
  "direction",
  "fontFamily",
  "textStyle",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
  "textTransform",
  "fontCaps",
  "fontFeatures",
  "fontAxes",
] as const;

export class Typesetter {
  private readonly key: string;
  private readonly size: number;
  private readonly line: number;
  private readonly justify: boolean;
  private readonly doc: RuneDocument;
  private readonly node: RuneNode;
  private readonly hyphenate: boolean | undefined;
  private readonly gives: boolean;

  constructor(
    doc: RuneDocument,
    node: RuneNode,
    hyphenate: boolean | undefined,
    /** The text has to give way to something, so its lines have to be where the browser has them. */
    gives = false,
  ) {
    this.doc = doc;
    this.node = node;
    this.hyphenate = hyphenate;
    this.gives = gives;
    const version = measureVersion();
    if (known.version !== version || known.dna !== doc.dna) {
      paragraphs.clear();
      known = { version, dna: doc.dna };
    }
    const { base } = node.style;
    this.key = JSON.stringify([node.type, doc.meta.lang, WIDTH_KEYS.map((k) => base[k] ?? null)]);
    const { size, line } = typeSize(doc, node);
    this.size = size;
    this.line = line;
    if (gives && base.lineHeight === undefined && !base.textStyle) {
      // What a browser makes of a line without a height of its own: the height of its font.
      const { ascent, descent } = advancesOf(doc, node, [0]);
      this.line = Math.round(ascent) + Math.round(descent);
    }
    this.justify = base.textAlign === "justify";
  }

  /** Divides words by itself where that helps: in justified text and in narrow columns. */
  private divides(width: number): boolean {
    return this.hyphenate ?? (this.justify || width < this.size * 20);
  }

  /** A paragraph, or the rest of one, measured. */
  private paragraph(story: Story, from: number, width: number) {
    const stop = story.text.indexOf("\n", from);
    const end = stop < 0 ? story.text.length : stop;
    const runs = story.runs
      ?.filter((r) => r.end > from && r.start < end)
      .map((r) => ({ ...r, start: Math.max(0, r.start - from), end: Math.min(end, r.end) - from }));
    const text = story.text.slice(from, end);
    const divide = this.divides(width);
    const key = `${this.key}${divide ? 1 : 0}${this.gives ? 1 : 0}${runs?.length ? JSON.stringify(runs) : ""}|${text}`;
    let own = paragraphs.get(key);
    if (own) {
      // The oldest are dropped first; one in use moves to the end.
      paragraphs.delete(key);
    } else own = this.measure(text, runs, divide);
    paragraphs.set(key, own);
    if (paragraphs.size > LIMIT) paragraphs.delete(paragraphs.keys().next().value!);
    return { own, end, large: runs?.filter((r) => (r.scale ?? 1) > 1 && !r.script) ?? [] };
  }

  /** The words from `from` to the end of their paragraph, in lines of `width` pixels. */
  set(story: Story, from: number, width: number): SetParagraph {
    const { own, end, large } = this.paragraph(story, from, width);
    const setting = `${width}:${this.justify}`;
    let lines = own.widths.get(setting);
    if (!lines) {
      lines = breakParagraph(own.points, {
        width,
        justify: this.justify,
        hyphen: own.hyphen,
        size: this.size,
      });
      if (own.widths.size > 8) own.widths.clear();
      own.widths.set(setting, lines);
    }
    return {
      start: from,
      end,
      lines: lines.map((l) => ({
        ...l,
        start: l.start + from,
        end: l.end + from,
        height: this.line * this.tallest(large, l),
      })),
    };
  }

  /** Width of the longest paragraph on one endless line. */
  widest(story: Story, width: number): number {
    let most = 0;
    for (let at = 0; at <= story.text.length; ) {
      const { own, end } = this.paragraph(story, at, width);
      most = Math.max(most, own.points.at(-1)?.xEnd ?? 0);
      at = end + 1;
    }
    return most;
  }

  /**
   * The same words in lines that each take the room `rects` leave them, line by line from `top`.
   * Where there is not enough of it a line goes on below what is in its way. With `step` every
   * line stays on the baseline grid.
   */
  around(story: Story, from: number, { width, rects, top, rtl, step }: Around): SetParagraph {
    const { own, end, large } = this.paragraph(story, from, width);
    const least = Math.min(width, this.size * LEAST);
    const lines: PlacedLine[] = [];
    let y = top;
    for (let at = -1; at < own.points.length - 1; ) {
      const start = y;
      let height = step ?? this.line;
      for (;;) {
        const strip = freeStrip(rects, y, height, width, least, rtl);
        const next =
          strip &&
          fillLine(own.points, at, {
            width: width - strip.left - strip.right,
            justify: this.justify,
            hyphen: own.hyphen,
            size: this.size,
          });
        const tall = next && !step ? this.line * this.tallest(large, next.line) : height;
        if (tall > height + 0.01) {
          // Larger letters make the line higher, so that it may reach the next picture.
          height = tall;
          continue;
        }
        if (strip && next && (next.fits || (!strip.left && !strip.right))) {
          lines.push({
            ...next.line,
            start: next.line.start + from,
            end: next.line.end + from,
            height: y - start + height,
            ...(strip.left && { left: strip.left }),
            ...(strip.right && { right: strip.right }),
            ...(y > start && { above: y - start }),
          });
          at = next.to;
          y += height;
          break;
        }
        const free = below(rects, y, height);
        y = step ? Math.max(y + step, top + Math.ceil((free - top) / step - 0.001) * step) : free;
        height = step ?? this.line;
      }
    }
    return { start: from, end, lines };
  }

  private tallest(runs: readonly TextRun[], line: SetLine): number {
    let scale = 1;
    for (const r of runs)
      if (r.start < line.end && r.end > line.start) scale = Math.max(scale, r.scale!);
    return scale;
  }

  private measure(text: string, runs: TextRun[] | undefined, divide: boolean): Measured {
    const places = breakOffsets(text, divide ? hyphenatorFor(this.doc.meta.lang) : null);
    const offsets = [...new Set(places.flatMap((p) => [p.end, p.next]))].sort((a, b) => a - b);
    const node = { ...this.node, props: { text, ...(runs?.length && { runs }) } } as RuneNode;
    const { x, hyphen } = advancesOf(this.doc, node, offsets, this.gives);
    const at = new Map(offsets.map((o, i) => [o, x[i] ?? 0]));
    let spaces = 0;
    let spaceWidth = 0;
    const points = places.map((p) => {
      const xEnd = at.get(p.end)!;
      const xNext = at.get(p.next)!;
      const point = { ...p, xEnd, xNext, spaces, spaceWidth };
      if (p.next > p.end) {
        spaces++;
        spaceWidth += xNext - xEnd;
      }
      return point;
    });
    return { points, hyphen, widths: new Map() };
  }

  /** Height of a whole text without spacing between paragraphs. */
  height(story: Story, width: number): number {
    let height = 0;
    for (const p of this.all(story, width)) for (const l of p.lines) height += l.height;
    return height;
  }

  all(story: Story, width: number): SetParagraph[] {
    const out: SetParagraph[] = [];
    for (let at = 0; at <= story.text.length; ) {
      const paragraph = this.set(story, at, width);
      out.push(paragraph);
      at = paragraph.end + 1;
    }
    return out;
  }
}
