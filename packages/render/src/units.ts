/**
 * Text as separate pieces, for letter and word animators and text on a path. Laying out needs a 2D
 * context; placing the pieces at one moment is pure.
 */
import { bidiLevels, bidiRuns, type Direction, hasRtl, visualIndices } from "@rune/graphics";
import {
  type FrameContent,
  type Matrix,
  mixColor,
  multiply,
  type Rgba,
  unitWeights,
} from "@rune/motion";
import { type Box, pathSubpath, pointAt, type Subpath } from "./geometry.ts";
import {
  applyFont,
  clusters,
  LETTER_SIZE,
  layoutText,
  letterPlaces,
  type TextContent,
} from "./text.ts";

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
type Animator = Extract<FrameContent, { type: "text" }>["animators"][number];

/** The smallest piece that may move by itself: a letter, or a whole word of a joined script. */
export interface Atom {
  text: string;
  /** Left end and baseline in layer pixels, before any animator. */
  x: number;
  y: number;
  width: number;
  line: number;
  word: number;
  /** A whole word, drawn with its own letter spacing. */
  joined: boolean;
  /** Drawn right to left, which also mirrors brackets. */
  rtl?: boolean;
  emoji: boolean;
  /** What the glyphs cover, at `LETTER_SIZE` from the left end of the baseline. */
  ink: Box;
}

export interface AtomLayout {
  atoms: Atom[];
  /** Cap height in layer pixels. */
  cap: number;
  /** Width of each line, for text on a path. */
  lines: { x: number; width: number; y: number }[];
}

const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;
/** Marks and emoji stay with their grapheme; they do not decide whether letters join. */
const UNSHAPED = /[\p{M}\p{Cf}\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}]/gu;
const SEPARATE =
  /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Armenian}\p{Script=Georgian}\p{N}\p{P}\p{S}\s]*$/u;
/** Whether a word's letters keep their shape on their own. */
export const separable = (word: string) => SEPARATE.test(word.replace(UNSHAPED, ""));

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** A line cut into words and the spaces between them, in reading order. */
export function tokens(line: string): { text: string; space: boolean }[] {
  return (line.match(/\s+|\S+/gu) ?? []).flatMap((text): { text: string; space: boolean }[] => {
    if (/^\s/u.test(text)) return [{ text, space: true }];
    // Chinese and Japanese put no spaces between words.
    const words = CJK.test(text)
      ? [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)].map(
          (s) => s.segment,
        )
      : [text];
    return words.map((word) => ({ text: word, space: false }));
  });
}

export interface LinePiece {
  text: string;
  space: boolean;
  /** Which word of the line, counted in reading order. */
  word: number;
  /** Odd levels read from the right. */
  level: number;
}

/** The words and spaces of a line, cut again wherever the writing direction changes. */
export function linePieces(line: string, base: Direction): LinePiece[] {
  const runs = bidiRuns(line, bidiLevels(line, base), base);
  const out: LinePiece[] = [];
  let at = 0;
  let word = 0;
  for (const token of tokens(line)) {
    const end = at + token.text.length;
    for (const run of runs) {
      const from = Math.max(at, run.start);
      const to = Math.min(end, run.end);
      if (from < to) out.push({ ...token, text: line.slice(from, to), word, level: run.level });
    }
    if (!token.space) word++;
    at = end;
  }
  return out;
}

const cache = new Map<string, AtomLayout>();

export function layoutAtoms(ctx: Context, content: TextContent, family: string): AtomLayout {
  const { text, weight, italic, size, tracking, leading, align, width } = content;
  const key = JSON.stringify([
    text,
    family,
    weight,
    italic,
    size,
    tracking,
    leading,
    align,
    width,
    Boolean(content.path),
  ]);
  const known = cache.get(key);
  if (known) return known;
  const lines = layoutText(ctx, content, family).lines.slice(0, content.path ? 1 : undefined);
  const ratio = size / LETTER_SIZE;
  const spacing = tracking * size;
  const share = align === "center" ? 0.5 : align === "right" ? 1 : 0;
  const unit = { ...content, size: LETTER_SIZE, tracking: 0 };
  const font = (track: number) => {
    applyFont(ctx, unit, family);
    // Spaced letters never join into ligatures.
    ctx.letterSpacing = `${track * LETTER_SIZE || 0.001}px`;
  };
  font(0);
  const cap = (ctx.measureText("H").actualBoundingBoxAscent || LETTER_SIZE * 0.7) * ratio;
  const ink = (piece: string, track: number, direction: Direction = "ltr"): Box => {
    font(track);
    ctx.direction = direction;
    // A ligature, and a whole word as it is drawn, keep the shapes unspaced text has.
    if (!track && (direction === "rtl" || [...piece].length > 1)) ctx.letterSpacing = "0px";
    const m = ctx.measureText(piece);
    return {
      x: -m.actualBoundingBoxLeft,
      y: -m.actualBoundingBoxAscent,
      width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
      height: m.actualBoundingBoxAscent + m.actualBoundingBoxDescent,
    };
  };
  const atoms: Atom[] = [];
  const placedLines: AtomLayout["lines"] = [];
  let word = 0;

  /**
   * A line with right-to-left text. Its atoms are listed in reading order, so that animators go
   * through them that way, and placed where the Unicode bidirectional order puts them.
   */
  const directedLine = (line: { text: string; y: number; rtl?: boolean }, index: number) => {
    const pieces = linePieces(line.text, line.rtl ? "rtl" : "ltr");
    const inside: { atoms: Omit<Atom, "x">[]; places: number[]; width: number }[] = [];
    let words = word;
    for (const piece of pieces) {
      const rtl = piece.level % 2 === 1;
      const direction = rtl ? "rtl" : "ltr";
      const own: (typeof inside)[number] = { atoms: [], places: [], width: 0 };
      inside.push(own);
      const number = word + piece.word;
      if (!piece.space) words = Math.max(words, number + 1);
      const atom = (text: string, width: number, joined: boolean): Omit<Atom, "x"> => {
        ctx.direction = direction;
        const box = ink(text, joined ? tracking : 0, direction);
        return {
          text,
          y: line.y,
          width,
          line: index,
          word: number,
          joined,
          emoji: EMOJI.test(text),
          ink: box,
          ...(rtl && { rtl }),
        };
      };
      if (piece.space || !separable(piece.text)) {
        font(tracking);
        ctx.direction = direction;
        if (!tracking) ctx.letterSpacing = "0px";
        own.width = ctx.measureText(piece.text).width * ratio;
        if (!piece.space) {
          own.atoms.push(atom(piece.text, own.width - spacing, true));
          own.places.push(0);
        }
        continue;
      }
      const letters = letterPlaces(ctx, piece.text, content, family);
      font(0);
      const total = ctx.measureText(piece.text).width;
      const count = letters.length;
      letters.forEach((letter, i) => {
        const next = letters[i + 1]?.x ?? total;
        own.atoms.push(atom(letter.text, (next - letter.x) * ratio, false));
        // Right to left, a letter lies as far from the right as it would from the left.
        own.places.push(
          rtl ? (total - next) * ratio + (count - 1 - i) * spacing : letter.x * ratio + i * spacing,
        );
      });
      own.width = total * ratio + count * spacing;
    }
    const total = inside.reduce((sum, p) => sum + p.width, 0) - spacing;
    const left = ((width ?? 0) - total) * share;
    const starts: number[] = [];
    let x = left;
    for (const i of visualIndices(pieces.map((p) => p.level))) {
      starts[i] = x;
      x += (inside[i] as (typeof inside)[number]).width;
    }
    inside.forEach((piece, p) => {
      piece.atoms.forEach((own, i) => {
        atoms.push({ ...own, x: (starts[p] as number) + (piece.places[i] as number) });
      });
    });
    placedLines.push({ x: left, width: total, y: line.y });
    return words;
  };
  lines.forEach((line, index) => {
    if (line.rtl || hasRtl(line.text)) {
      word = directedLine(line, index);
      return;
    }
    const list = tokens(line.text);
    const plain = list.every((t) => t.space || separable(t.text));
    // Each token's pieces with their places measured from the token's own left end.
    let whole: { text: string; x: number }[] = [];
    if (plain) whole = letterPlaces(ctx, line.text, content, family);
    const pieces: Omit<Atom, "x">[][] = [];
    const offsets: number[][] = [];
    const widths: number[] = [];
    let at = 0;
    for (const token of list) {
      const inside: Omit<Atom, "x">[] = [];
      const places: number[] = [];
      const joined = !token.space && !separable(token.text);
      let advance = 0;
      if (joined) {
        font(tracking);
        advance = ctx.measureText(token.text).width * ratio;
        inside.push({
          text: token.text,
          y: line.y,
          width: advance - spacing,
          line: index,
          word,
          joined,
          emoji: EMOJI.test(token.text),
          ink: ink(token.text, tracking),
        });
        places.push(0);
      } else {
        const letters = plain ? [] : letterPlaces(ctx, token.text, content, family);
        const count = plain ? clusters(ctx, token.text, content, family).length : letters.length;
        const own = plain ? whole.slice(at, at + count) : letters;
        const start = own[0]?.x ?? 0;
        font(0);
        const next = plain ? whole[at + count] : undefined;
        const end = next
          ? next.x - start
          : ctx.measureText(plain ? line.text : token.text).width - start;
        advance = end * ratio + count * spacing;
        own.forEach((letter, i) => {
          const behind = (own[i + 1]?.x ?? start + end) - letter.x;
          if (token.space) return;
          inside.push({
            text: letter.text,
            y: line.y,
            width: behind * ratio,
            line: index,
            word,
            joined: false,
            emoji: EMOJI.test(letter.text),
            ink: ink(letter.text, 0),
          });
          places.push((letter.x - start) * ratio + i * spacing);
        });
        at += count;
      }
      if (!token.space) word++;
      pieces.push(inside);
      offsets.push(places);
      widths.push(advance);
    }
    const total = widths.reduce((sum, w) => sum + w, 0) - (line.text ? spacing : 0);
    const left = ((width ?? 0) - total) * share;
    const starts: number[] = [];
    let x = left;
    widths.forEach((w, i) => {
      starts[i] = x;
      x += w;
    });
    pieces.forEach((inside, t) => {
      inside.forEach((atom, i) => {
        atoms.push({ ...atom, x: (starts[t] as number) + (offsets[t]?.[i] as number) });
      });
    });
    placedLines.push({ x: left, width: total, y: line.y });
  });
  const layout = { atoms, cap, lines: placedLines };
  if (cache.size > 500) cache.clear();
  cache.set(key, layout);
  return layout;
}

/** One atom at one moment. */
export interface PlacedAtom {
  atom: Atom;
  /** Atom pixels (`LETTER_SIZE`, from the left end of the baseline) to layer pixels. */
  matrix: Matrix;
  /** The same without any movement: gradients stay with the layout. */
  home: Matrix;
  opacity: number;
  /** Layer pixels. */
  blur: number;
  /** The animators' colour and how much of it shows. */
  tint: { color: Rgba; amount: number } | null;
  /** Fill and stroke of plain colours, already mixed. */
  fill: Rgba | null;
}

const LEVELS = ["letter", "word", "line"] as const;

function around(
  cx: number,
  cy: number,
  x: number,
  y: number,
  deg: number,
  sx: number,
  sy: number,
): Matrix {
  const r = (deg * Math.PI) / 180;
  const a = Math.cos(r) * sx;
  const b = Math.sin(r) * sx;
  const c = -Math.sin(r) * sy;
  const d = Math.cos(r) * sy;
  return [a, b, c, d, cx + x - a * cx - c * cy, cy + y - b * cx - d * cy];
}

export function placeAtoms(content: TextContent, layout: AtomLayout): PlacedAtom[] {
  const { atoms, cap } = layout;
  const ratio = content.size / LETTER_SIZE;
  const lineNumbers = [...new Set(atoms.map((a) => a.line))];
  const wordNumbers = [...new Set(atoms.map((a) => a.word))];
  const index = {
    letter: atoms.map((_, i) => i),
    word: atoms.map((a) => wordNumbers.indexOf(a.word)),
    line: atoms.map((a) => lineNumbers.indexOf(a.line)),
  };
  const counts = { letter: atoms.length, word: wordNumbers.length, line: lineNumbers.length };
  const animators = content.animators.map((a) => ({
    a,
    weights: unitWeights(a.selector, counts[a.selector.unit]),
  }));
  const weightOf = (entry: { a: Animator; weights: number[] }, i: number) =>
    entry.weights[index[entry.a.selector.unit][i] as number] ?? 0;

  // Extra tracking pushes what follows along, and the line stays aligned.
  const shift = new Array<number>(atoms.length).fill(0);
  const share = content.align === "center" ? 0.5 : content.align === "right" ? 1 : 0;
  for (const line of lineNumbers) {
    const order = atoms
      .map((_, i) => i)
      .filter((i) => atoms[i]?.line === line)
      .sort((i, j) => (atoms[i] as Atom).x - (atoms[j] as Atom).x);
    let pushed = 0;
    let last = 0;
    order.forEach((i, at) => {
      const next = order[at + 1];
      let extra = 0;
      for (const entry of animators) {
        const unit = entry.a.selector.unit;
        // A word gets its space once, after its last letter; a line spreads all of its letters.
        const ends = next === undefined || atoms[next]?.word !== atoms[i]?.word;
        if (unit === "word" && !ends) continue;
        extra += entry.a.tracking * weightOf(entry, i) * content.size;
      }
      shift[i] = pushed;
      pushed += extra;
      last = extra;
    });
    for (const i of order) shift[i] = (shift[i] as number) - (pushed - last) * share;
  }

  // The middle of every unit, from the baseline to the height of the capitals.
  const extents = LEVELS.map((level) => {
    const map = new Map<number, [number, number, number]>();
    atoms.forEach((atom, i) => {
      const key = index[level][i] as number;
      const x0 = atom.x + (shift[i] as number);
      const [a, b] = map.get(key) ?? [x0, x0 + atom.width];
      map.set(key, [Math.min(a, x0), Math.max(b, x0 + atom.width), atom.y - cap / 2]);
    });
    return map;
  });

  const table = content.path ? pathTable(pathSubpath(content.path)) : null;

  return atoms.map((atom, i) => {
    let unit: Matrix = [1, 0, 0, 1, 0, 0];
    let opacity = 1;
    let blur = 0;
    let fill = content.paint.fill;
    let tint: PlacedAtom["tint"] = null;
    LEVELS.forEach((level, l) => {
      let [x, y, rotation, sx, sy] = [0, 0, 0, 1, 1];
      let used = false;
      for (const entry of animators) {
        if (entry.a.selector.unit !== level) continue;
        const w = weightOf(entry, i);
        if (w === 0) continue;
        used = true;
        const a = entry.a;
        x += a.position[0] * w;
        y += a.position[1] * w;
        rotation += a.rotation * w;
        sx *= 1 + (a.scale[0] - 1) * w;
        sy *= 1 + (a.scale[1] - 1) * w;
        opacity *= Math.min(1, Math.max(0, 1 + (a.opacity - 1) * w));
        // There is no negative blur or colour; a turned-around weight blurs and colours as much.
        blur += a.blur * Math.abs(w);
        if (a.fill) {
          const k = Math.abs(w);
          if (fill) fill = mixColor(fill, a.fill, k);
          const amount = 1 - (1 - (tint?.amount ?? 0)) * (1 - k);
          tint = { color: tint ? mixColor(tint.color, a.fill, k / amount) : a.fill, amount };
        }
      }
      if (!used) return;
      const extent = extents[l]?.get(index[level][i] as number) as [number, number, number];
      const [x0, x1, cy] = extent;
      unit = multiply(around((x0 + x1) / 2, cy, x, y, rotation, sx, sy), unit);
    });
    const left = atom.x + (shift[i] as number);
    const home: Matrix = [ratio, 0, 0, ratio, left, atom.y];
    // Where the atom's own foot (middle of its baseline) ends up, and how it is turned there.
    const [a, b, c, d, e, f] = unit;
    const footX = a * (left + atom.width / 2) + c * atom.y + e;
    const footY = b * (left + atom.width / 2) + d * atom.y + f;
    let place: Matrix = [1, 0, 0, 1, footX, atom.y];
    if (table) {
      const line = layout.lines[0] as AtomLayout["lines"][number];
      const along =
        content.pathOffset * table.length + share * (table.length - line.width) + footX - line.x;
      const { point, angle } = pathFrame(table, along);
      place = [
        Math.cos(angle),
        Math.sin(angle),
        -Math.sin(angle),
        Math.cos(angle),
        point[0],
        point[1],
      ];
    }
    const body: Matrix = [a * ratio, b * ratio, c * ratio, d * ratio, 0, footY - atom.y];
    const matrix = multiply(multiply(place, body), [1, 0, 0, 1, -atom.width / ratio / 2, 0]);
    return { atom, matrix, home, opacity, blur, fill, tint };
  });
}

interface PathTable {
  closed: boolean;
  /** Arc length at each of `STEPS` points of every segment. */
  lengths: number[];
  points: [number, number][];
  length: number;
}

const STEPS = 48;
export function pathTable(path: Subpath): PathTable | null {
  const points: [number, number][] = [];
  const lengths: number[] = [];
  let length = 0;
  for (const segment of path.segments) {
    for (let i = points.length ? 1 : 0; i <= STEPS; i++) {
      const [x, y] = pointAt(segment, i / STEPS);
      const last = points.at(-1);
      if (last) length += Math.hypot(x - last[0], y - last[1]);
      points.push([x, y]);
      lengths.push(length);
    }
  }
  return length > 0 ? { closed: path.closed, lengths, points, length } : null;
}

/** Point and direction `along` a path: round again when closed, straight on past an open end. */
export function pathFrame(
  table: PathTable,
  along: number,
): { point: [number, number]; angle: number } {
  const { lengths, points, length, closed } = table;
  const s = closed ? ((along % length) + length) % length : along;
  let lo = 1;
  let hi = lengths.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((lengths[mid] as number) < s) lo = mid + 1;
    else hi = mid;
  }
  // Skip repeated points, which have no direction.
  while (lo > 1 && lengths[lo] === lengths[lo - 1]) lo--;
  while (lo < lengths.length - 1 && lengths[lo] === lengths[lo - 1]) lo++;
  const a = points[lo - 1] as [number, number];
  const b = points[lo] as [number, number];
  const span = (lengths[lo] as number) - (lengths[lo - 1] as number);
  const t = (s - (lengths[lo - 1] as number)) / span;
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], angle };
}
