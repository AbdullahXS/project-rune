/**
 * Puts text together again. Files hold letters in pieces with a place each; a person wants words,
 * lines and paragraphs. Pieces on one base line become a line, lines below each other a text.
 */
import type { TextPart, TextRunPart } from "./parts.ts";
import { estimate, type Measure } from "./widths.ts";

export interface Letters {
  text: string;
  /** Start of the base line on the page. */
  x: number;
  y: number;
  /** Degrees the line is turned, clockwise. */
  angle: number;
  /** As the file has it; otherwise it is estimated. */
  width?: number | undefined;
  size: number;
  family: string;
  hint?: { serif?: boolean; mono?: boolean } | undefined;
  weight: number;
  italic: boolean;
  color: string;
  opacity: number;
  stroke?: { width: number; color: string } | undefined;
  /** In em. */
  spacing: number;
  /** What `x` is of the line. */
  anchor?: "start" | "middle" | "end" | undefined;
  /** Follows the letters before it wherever they end. */
  follows?: boolean | undefined;
  underline?: boolean | undefined;
  strike?: boolean | undefined;
  script?: "super" | "sub" | undefined;
  href?: string | undefined;
  name?: string | undefined;
  /** Letters of different groups are never put together. */
  group?: string | number | undefined;
}

interface Line {
  letters: Letters[];
  /** Along and across the direction of the text. */
  from: number;
  to: number;
  base: number;
  size: number;
  anchor: "start" | "middle" | "end";
  /** Every width in it is the file's own. */
  known: boolean;
  /** What its gaps are wider than a space, as behind the number of a list. */
  wide: number;
}

const turn = (x: number, y: number, degrees: number) => {
  const a = (degrees * Math.PI) / 180;
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) };
};
const SPACE_AT_END = /[\s\u00a0]$/;
const SPACE_AT_START = /^[\s\u00a0]/;

/** The look most letters of a line or a text have. */
function usual(letters: readonly Letters[]): Letters {
  const count = new Map<string, { n: number; one: Letters }>();
  for (const l of letters) {
    const key = [l.family, l.size.toFixed(1), l.weight, l.italic, l.color, l.spacing].join("|");
    const found = count.get(key) ?? { n: 0, one: l };
    found.n += l.text.trim().length + (l.script ? 0 : 0.5);
    count.set(key, found);
  }
  return [...count.values()].reduce((a, b) => (b.n > a.n ? b : a)).one;
}

function linesOf(all: readonly Letters[], measure: Measure): Line[] {
  const lines: Line[] = [];
  let line: Line | null = null;
  const widthOf = (l: Letters) =>
    l.width ?? measure(l.text, l) + [...l.text].length * l.spacing * l.size;
  for (let i = 0; i < all.length; i++) {
    const l = all[i] as Letters;
    const at = turn(l.x, l.y, -l.angle);
    const width = widthOf(l);
    if (line && l.follows) {
      line.letters.push(l);
      line.to += width;
      line.known &&= l.width !== undefined;
      continue;
    }
    // Everything up to the next place of its own hangs on the same anchor.
    let whole = width;
    for (let j = i + 1; all[j]?.follows; j++) whole += widthOf(all[j] as Letters);
    const from =
      l.anchor === "middle" ? at.x - whole / 2 : l.anchor === "end" ? at.x - whole : at.x;
    if (line) {
      const last = line.letters.at(-1) as Letters;
      const size = Math.max(line.size, l.size);
      const small = Math.min(line.size, l.size);
      const off = Math.abs(at.y - line.base);
      const gap = from - line.to;
      const near = off < 0.12 * size || (small < 0.8 * size && off < 0.55 * size);
      const same =
        l.angle === last.angle &&
        l.group === last.group &&
        l.opacity === last.opacity &&
        near &&
        gap > -0.4 * small &&
        gap < 1.1 * size;
      if (same) {
        const apart =
          gap > 0.14 * size && !SPACE_AT_END.test(last.text) && !SPACE_AT_START.test(l.text);
        let { script } = l;
        if (!script && l.size < 0.8 * line.size && off > 0.12 * size) {
          script = at.y < line.base ? "super" : "sub";
        }
        // A space of the file is only there if the letters did not bring one.
        line.letters.push({ ...l, script, text: apart ? ` ${l.text}` : l.text });
        line.to = Math.max(line.to, from + width);
        if (gap > 0.5 * size) line.wide += gap - 0.28 * size;
        line.size = script ? line.size : size;
        line.known &&= l.width !== undefined;
        continue;
      }
    }
    line = {
      letters: [l],
      from,
      to: from + width,
      base: at.y,
      size: l.size,
      anchor: l.anchor ?? "start",
      known: l.width !== undefined,
      wide: 0,
    };
    lines.push(line);
  }
  return lines.filter((one) => one.letters.some((l) => l.text.trim()));
}

const textOf = (line: Line) =>
  line.letters
    .map((l) => l.text)
    .join("")
    .replace(/\s+$/, "");

const BULLET = /^\s*[\u2022\u2023\u25e6\u25aa\u25cf\u25cb\u25a0\u2013\u2014*-]\s/;
const NUMBER = /^\s*\(?(?:\d{1,3}|[a-z]|[ivx]{1,4})[.)]\s/i;
/** Which lines begin an item of a list. A number alone at the start of a line is only a number. */
function marked(block: readonly Line[]): boolean[] {
  const texts = block.map(textOf);
  const numbered = texts.filter((t) => NUMBER.test(t)).length > 1;
  return texts.map((t) => BULLET.test(t) || (numbered && NUMBER.test(t)));
}

/** Whether a line goes on with the text of the lines above it. */
function joins(block: readonly Line[], next: Line): boolean {
  const last = block.at(-1) as Line;
  const first = block[0] as Line;
  const a = last.letters[0] as Letters;
  const b = next.letters[0] as Letters;
  const step = next.base - last.base;
  const { size } = last;
  if (a.angle !== b.angle || a.group !== b.group || a.opacity !== b.opacity) return false;
  if (Math.abs(size - next.size) > 0.06 * size || last.anchor !== next.anchor) return false;
  if (step < 0.75 * size || step > 2.1 * size) return false;
  if (block.length > 1) {
    const before = last.base - (block.at(-2) as Line).base;
    if (Math.abs(step - before) > 0.12 * size) return false;
  }
  const [ua, ub] = [usual(last.letters), usual(next.letters)];
  // A heading and its text are two things, a bold word in a text is not.
  if (ua.family !== ub.family || Boolean(ua.stroke) !== Boolean(ub.stroke)) return false;
  if (ua.weight !== ub.weight && block.length === 1) return false;
  const slack = 0.35 * size;
  const left = Math.abs(first.from - next.from) < slack;
  const right = Math.abs(first.to - next.to) < slack;
  const middle = Math.abs((first.from + first.to) / 2 - (next.from + next.to) / 2) < slack;
  if (next.anchor === "middle") return middle;
  if (next.anchor === "end") return right;
  // The first line of a paragraph may stand in.
  const indented =
    block.length === 1 && first.from > next.from && first.from - next.from < 3 * size;
  return left || middle || right || indented;
}

function partOf(block: readonly Line[], measure: Measure): TextPart {
  const first = block[0] as Line;
  const look = usual(block.flatMap((l) => l.letters));
  const from = Math.min(...block.map((l) => l.from));
  const to = Math.max(...block.map((l) => l.to));
  const slack = 0.35 * first.size;
  const all = (test: (l: Line) => boolean) => block.every(test);
  let align: TextPart["align"] = "left";
  if (first.anchor === "middle") align = "center";
  else if (first.anchor === "end") align = "right";
  else if (block.length > 1 && !all((l) => Math.abs(l.from - from) < slack)) {
    const middle = (l: Line) => (l.from + l.to) / 2;
    if (all((l) => Math.abs(middle(l) - middle(first)) < slack)) align = "center";
    else if (all((l) => Math.abs(l.to - to) < slack)) align = "right";
  }
  const steps = block.slice(1).map((l, i) => l.base - (block[i] as Line).base);
  const step = steps.length ? steps.reduce((a, b) => a + b, 0) / steps.length : 0;
  const size = first.size;
  const lineHeight = step ? Math.max(0.5, Math.min(4, step / size)) : 1.2;

  // A line that ends where the next word had no room was broken by a program, not by a person.
  const paragraph = align === "left" && block.length >= 3 && size < 40;
  const words = (l: Line) => /^\S+/.exec(textOf(l).trim())?.[0] ?? "";
  const items = marked(block);
  const soft = block.map((l, i) => {
    const next = block[i + 1];
    if (!paragraph || !next || items[i + 1]) return false;
    const need = measure(` ${words(next)}`, { ...usual(next.letters), size });
    return l.to + need > to + 0.05 * size;
  });
  const flows = soft.some(Boolean) && soft.filter(Boolean).length >= (block.length - 1) * 0.5;
  const full = block.filter((_, i) => soft[i]);
  if (flows && full.length >= 3 && full.every((l) => Math.abs(l.to - to) < 0.1 * size)) {
    align = "justify";
  }

  let text = "";
  const breaks: number[] = [];
  const runs: TextRunPart[] = [];
  block.forEach((line, i) => {
    line.letters.forEach((l, k) => {
      let letters = l.text;
      if (k === 0) letters = letters.trimStart();
      if (k === line.letters.length - 1) letters = letters.trimEnd();
      if (!letters) return;
      const start = text.length;
      text += letters;
      const scale = Math.round((l.size / look.size) * 100) / 100;
      const run: TextRunPart = {
        start,
        end: text.length,
        ...(l.weight !== look.weight && { weight: l.weight }),
        ...(l.italic !== look.italic && { italic: l.italic }),
        ...(l.underline && { underline: true }),
        ...(l.strike && { strike: true }),
        ...(l.color !== look.color && { color: l.color }),
        ...(l.script ? { script: l.script } : Math.abs(scale - 1) > 0.03 && { scale }),
        ...(l.href && { href: l.href }),
      };
      const { start: _s, end: _e, ...marks } = run;
      if (Object.keys(marks).length === 0) return;
      const before = runs.at(-1);
      if (before && before.end === start) {
        const { start: _bs, end: _be, ...same } = before;
        if (JSON.stringify(same) === JSON.stringify(marks)) {
          before.end = text.length;
          return;
        }
      }
      runs.push(run);
    });
    if (i === block.length - 1) return;
    if (flows && soft[i]) {
      // A divided word is one word again, and may be divided at the same place.
      if (/[a-z\u00df-\u00ff]-$/.test(text)) {
        text = `${text.slice(0, -1)}\u00ad`;
      } else text += " ";
      breaks.push(text.length);
    } else text += "\n";
  });

  const width = Math.max(1, to - from);
  const height = block.length * lineHeight * size;
  const above = (lineHeight / 2 + 0.34) * size;
  const top = first.base - above;
  const { angle } = first.letters[0] as Letters;
  const centre = turn(from + width / 2, top + height / 2, angle);
  const box = { x: centre.x - width / 2, y: centre.y - height / 2, width, height };
  const known = block.every((l) => l.known) && align !== "justify";
  return {
    kind: "text",
    box,
    ...(look.name && { name: look.name }),
    ...(angle && { rotate: angle }),
    ...(look.opacity < 1 && { opacity: look.opacity }),
    text,
    runs,
    family: look.family,
    hint: look.hint,
    size: look.size,
    weight: look.weight,
    italic: look.italic,
    color: look.color,
    stroke: look.stroke,
    align,
    lineHeight: (lineHeight * size) / look.size,
    spacing: look.spacing,
    baseline: box.y + above,
    ...(known && { widths: block.map((l) => l.to - l.from - l.wide) }),
    ...(flows && { flows, breaks }),
  };
}

/** `letters` in the order they are drawn. */
export function assemble(letters: readonly Letters[], measure: Measure = estimate): TextPart[] {
  const blocks: Line[][] = [];
  // A part of a font with one letter in it looks as if all its letters were equally wide.
  const varied = new Set(letters.filter((l) => !l.hint?.mono).map((l) => l.family));
  const all = letters.map((l) =>
    l.hint?.mono && varied.has(l.family) ? { ...l, hint: { ...l.hint, mono: false } } : l,
  );
  for (const line of linesOf(all, measure)) {
    const block = blocks.at(-1);
    if (block && joins(block, line)) block.push(line);
    else blocks.push([line]);
  }
  return blocks.map((block) => partOf(block, measure));
}
