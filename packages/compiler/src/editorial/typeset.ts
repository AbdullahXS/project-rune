/** Sets text in a column: paragraph by paragraph, so that a change costs one paragraph. */
import type { RuneDocument, RuneNode, TextRun } from "@rune/document";
import { hyphenatorFor } from "./hyphenate.ts";
import { advancesOf, measureVersion, typeSize } from "./measure.ts";
import { type BreakPoint, breakOffsets, breakParagraph, type SetLine } from "./paragraph.ts";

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

interface Measured {
  points: BreakPoint[];
  hyphen: number;
  widths: Map<string, SetLine[]>;
}

const LIMIT = 4000;
const paragraphs = new Map<string, Measured>();
let known = { version: -1, dna: null as RuneDocument["dna"] | null };

/** The part of the look that decides how wide words are. */
const WIDTH_KEYS = [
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

  constructor(doc: RuneDocument, node: RuneNode, hyphenate: boolean | undefined) {
    this.doc = doc;
    this.node = node;
    this.hyphenate = hyphenate;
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
    this.justify = base.textAlign === "justify";
  }

  /** Divides words by itself where that helps: in justified text and in narrow columns. */
  private divides(width: number): boolean {
    return this.hyphenate ?? (this.justify || width < this.size * 20);
  }

  /** The words from `from` to the end of their paragraph, in lines of `width` pixels. */
  set(story: Story, from: number, width: number): SetParagraph {
    const stop = story.text.indexOf("\n", from);
    const end = stop < 0 ? story.text.length : stop;
    const runs = story.runs
      ?.filter((r) => r.end > from && r.start < end)
      .map((r) => ({ ...r, start: Math.max(0, r.start - from), end: Math.min(end, r.end) - from }));
    const text = story.text.slice(from, end);
    const divide = this.divides(width);
    const key = `${this.key}${divide ? 1 : 0}${runs?.length ? JSON.stringify(runs) : ""}|${text}`;
    let own = paragraphs.get(key);
    if (own) {
      // The oldest are dropped first; one in use moves to the end.
      paragraphs.delete(key);
    } else own = this.measure(text, runs, divide);
    paragraphs.set(key, own);
    if (paragraphs.size > LIMIT) paragraphs.delete(paragraphs.keys().next().value!);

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
    const large = runs?.filter((r) => (r.scale ?? 1) > 1 && !r.script) ?? [];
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
    const { x, hyphen } = advancesOf(this.doc, node, offsets);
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
