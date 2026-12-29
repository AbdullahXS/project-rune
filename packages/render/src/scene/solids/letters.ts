import type { Vec2, Vec3 } from "@rune/document";
import { firstStrong, hasRtl, visualIndices } from "@rune/graphics";
import { type FrameShape3D, type Matrix4, multiply4, placeMatrix, unitWeights } from "@rune/motion";
import { mirrored } from "@rune/print";
import { create, type Font, type Glyph } from "fontkit";
import type { FontFile } from "../../types.ts";
import { linePieces, separable, tokens } from "../../units.ts";
import { flatten, merge, type Ring } from "./outline.ts";

export type SolidText = Extract<FrameShape3D, { type: "text" }>;

/** A font file read once, at one weight. */
export interface Face {
  id: string;
  font: Font;
  /** Leans letters over when the family has no italic, as browsers do. */
  slant: number;
  covers(code: number): boolean;
}

const parsed = new Map<string, Font>();
function read(file: FontFile): Font {
  let font = parsed.get(file.id);
  if (!font) {
    const made = create(file.bytes as Buffer);
    font = "fonts" in made ? (made.fonts[0] as Font) : made;
    if (parsed.size >= 64) parsed.delete(parsed.keys().next().value as string);
    parsed.set(file.id, font);
  }
  return font;
}

/** `U+0-FF, U+4??` as ranges of code points. */
export function parseRanges(css: string): [number, number][] {
  return css.split(",").flatMap((part): [number, number][] => {
    const found = /^\s*U\+([0-9A-F?]+)(?:-([0-9A-F]+))?\s*$/i.exec(part);
    if (!found?.[1]) return [];
    const low = Number.parseInt(found[1].replaceAll("?", "0"), 16);
    const high = Number.parseInt(found[2] ?? found[1].replaceAll("?", "F"), 16);
    return [[low, high]];
  });
}

const off = ([low, high]: readonly [number, number], w: number) => Math.max(low - w, w - high, 0);

/** The files to look for a character in, best match first. */
export function facesFor(files: FontFile[], weight: number, italic: boolean): Face[] {
  const usable = files.some((f) => Boolean(f.italic) === italic)
    ? files.filter((f) => Boolean(f.italic) === italic)
    : files;
  const far = (f: FontFile) => (f.weight ? off(f.weight, weight) : 0);
  const nearest = Math.min(...usable.map(far));
  return usable
    .filter((f) => far(f) === nearest)
    .map((file) => {
      let font = read(file);
      const axis = (font.variationAxes as Record<string, { min: number; max: number }>)?.wght;
      let id = file.id;
      if (axis) {
        const wght = Math.min(axis.max, Math.max(axis.min, weight));
        font = font.getVariation({ wght });
        id += `@${wght}`;
      }
      const ranges = file.unicodeRange ? parseRanges(file.unicodeRange) : null;
      const slant = italic && !file.italic && !font.italicAngle ? 0.25 : 0;
      return {
        id,
        font,
        slant,
        covers: (code) =>
          (!ranges || ranges.some(([low, high]) => code >= low && code <= high)) &&
          font.hasGlyphForCodePoint(code),
      };
    });
}

/** Something that moves by itself: a letter with its marks, a ligature, a word of joined script. */
export interface Unit {
  face: Face;
  /** Glyphs with their places from the unit's origin, in em. */
  glyphs: { glyph: Glyph; x: number; y: number }[];
  /** From the left end of the line, in em, without letter spacing. */
  x: number;
  width: number;
  /** Letters before it in the line, each followed by the letter spacing. */
  spaces: number;
  line: number;
  word: number;
}
export interface Lettering {
  units: Unit[];
  lines: { width: number; spaces: number }[];
  /** Height of capitals in em. */
  cap: number;
  /** Characters no font file has a shape for. */
  missing: string[];
}

/** Spaces, controls and the sign that asks for an emoji have no shape of their own. */
const IGNORED = /\s|\p{Cf}|\p{Cc}|\uFE0F/u;

/** Shapes the text once; sizes and spacing are applied when it is placed. */
export function letter(text: string, faces: Face[], spaced: boolean): Lettering {
  const [main] = faces;
  const units: Unit[] = [];
  const missing = new Set<string>();
  let word = 0;
  const lines = text.split(/\r\n|\r|\n/).map((line, index) => {
    const list = tokens(line);
    let x = 0;
    let spaces = 0;
    const words = list.map((t) => (t.space ? word : word++));
    // Left-to-right text is shaped as a whole, so kerning across spaces is kept.
    const directed = hasRtl(line);
    const straight = !directed && list.every((t) => separable(t.text));
    interface Part {
      text: string;
      word: number;
      rtl?: boolean;
      /** Where it comes in reading order. */
      at: number;
    }
    let parts: Part[] = straight
      ? [{ text: line, word: words[0] ?? word, at: 0 }]
      : list.map((t, i) => ({ text: t.text, word: words[i] ?? word, at: i }));
    if (directed) {
      const first = words[0] ?? word;
      const pieces = linePieces(line, firstStrong(line) ?? "ltr");
      parts = visualIndices(pieces.map((p) => p.level)).map((i) => {
        const p = pieces[i] as (typeof pieces)[number];
        return { text: p.text, word: first + p.word, rtl: p.level % 2 === 1, at: i };
      });
    }
    const from = units.length;
    /** Reading order of each unit of this line. */
    const reading: [number, number][] = [];
    for (const part of parts) {
      let current = part.word;
      let fresh = true;
      const runs = runsOf(part.text, faces, missing);
      let seq = 0;
      // Right to left, the first font run is the one furthest right.
      for (const run of part.rtl ? runs.reverse() : runs) {
        const { font } = run.face;
        const em = 1 / font.unitsPerEm;
        const joined = !separable(run.text);
        // Spaced letters never join into ligatures.
        const shaped = font.layout(
          part.rtl ? mirrored(run.text) : run.text,
          spaced && !joined ? { liga: false, clig: false } : {},
          undefined,
          undefined,
          // Said only where it differs from what the script of the run would give.
          part.rtl === undefined ? undefined : part.rtl ? "rtl" : "ltr",
        );
        let open: Unit | undefined;
        shaped.glyphs.forEach((glyph, i) => {
          const at = shaped.positions[i];
          const advance = (at?.xAdvance ?? 0) * em;
          const blank = glyph.codePoints.every((c) => /\s/u.test(String.fromCodePoint(c)));
          if (blank && glyph.codePoints.length) {
            if (!fresh && straight) current++;
            fresh = true;
            x += advance;
            spaces++;
            open = undefined;
            return;
          }
          fresh = false;
          if (!open || (!joined && !glyph.isMark)) {
            open = { face: run.face, glyphs: [], x, width: 0, spaces, line: index, word: current };
            units.push(open);
            reading.push([part.at, part.rtl ? -seq++ : seq++]);
            spaces++;
          }
          open.glyphs.push({
            glyph,
            x: x - open.x + (at?.xOffset ?? 0) * em,
            y: (at?.yOffset ?? 0) * em,
          });
          x += advance;
          open.width = x - open.x;
        });
      }
    }
    if (directed) {
      const own = units.splice(from).map((unit, i) => ({ unit, at: reading[i]! }));
      own.sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
      units.push(...own.map((o) => o.unit));
    }
    return { width: x, spaces: Math.max(0, spaces - 1) };
  });
  const cap = main ? (main.font.capHeight || main.font.unitsPerEm * 0.7) / main.font.unitsPerEm : 0;
  return { units, lines, cap, missing: [...missing] };
}

/** Pieces of a text that one font file can draw. Marks stay with their letter. */
function runsOf(text: string, faces: Face[], missing: Set<string>) {
  const runs: { face: Face; text: string }[] = [];
  for (const { segment } of new Intl.Segmenter().segment(text)) {
    const codes = [...segment].filter((c) => !IGNORED.test(c)).map((c) => c.codePointAt(0) ?? 0);
    const last = runs.at(-1);
    const face = codes.length
      ? faces.find((f) => codes.every((c) => f.covers(c)))
      : (last?.face ?? faces[0]);
    if (!face) {
      missing.add(segment);
      continue;
    }
    if (last?.face === face) last.text += segment;
    else runs.push({ face, text: segment });
  }
  return runs;
}

const TYPES = { moveTo: "M", lineTo: "L", quadraticCurveTo: "Q", bezierCurveTo: "C" } as const;

/** The area of a unit at `size`, around its own origin on the baseline. */
export function unitArea({ face, glyphs }: Unit, size: number): Ring[] {
  const scale = size / face.font.unitsPerEm;
  const rings = glyphs.flatMap(({ glyph, x, y }) => {
    const segments = glyph.path.commands.flatMap((c): Parameters<typeof flatten>[0][number][] => {
      if (c.command === "closePath") return [{ type: "Z" }];
      const type = TYPES[c.command as keyof typeof TYPES];
      const [a = 0, b = 0, d = 0, e = 0, f = 0, g = 0] = c.args;
      if (type === "Q") return [{ type, x1: a, y1: b, x: d, y: e }];
      if (type === "C") return [{ type, x1: a, y1: b, x2: d, y2: e, x: f, y: g }];
      return [{ type, x: a, y: b }];
    });
    const place = (px: number, py: number): Vec2 => [
      (px + py * face.slant) * scale + x * size,
      py * scale + y * size,
    ];
    return flatten(segments, place).map((f) => f.points);
  });
  return merge(rings);
}

export interface PlacedUnit {
  unit: Unit;
  matrix: Matrix4;
  opacity: number;
}

const LEVELS = ["letter", "word", "line"] as const;

/**
 * Where every unit stands. x = 0 is the edge the lines are aligned to; y = 0 is halfway between the
 * top of the first line's capitals and the last baseline, so a title turns around its middle.
 */
export function placeUnits(text: SolidText, lettering: Lettering): PlacedUnit[] {
  const { size, tracking } = text;
  const { units, lines } = lettering;
  const cap = lettering.cap * size;
  const leading = size * text.leading;
  const share = text.align === "center" ? 0.5 : text.align === "right" ? 1 : 0;
  const top = ((lines.length - 1) * leading - cap) / 2;
  const placed = units.map((u) => {
    const line = lines[u.line] ?? { width: 0, spaces: 0 };
    const width = (line.width + line.spaces * tracking) * size;
    return {
      x: (u.x + u.spaces * tracking) * size - width * share,
      y: top - u.line * leading,
      width: u.width * size,
    };
  });
  const ranks = (of: (u: Unit) => number) => {
    const known = [...new Set(units.map(of))].sort((a, b) => a - b);
    return units.map((u) => known.indexOf(of(u)));
  };
  // Letters count in reading order, which is not the order from left to right in every script.
  const index = {
    letter: units.map((_, i) => i),
    word: ranks((u) => u.word),
    line: ranks((u) => u.line),
  };
  const animators = text.animators.map((a) => ({
    a,
    weights: unitWeights(a.selector, new Set(index[a.selector.unit]).size),
  }));
  const middles = LEVELS.map((level) => {
    const map = new Map<number, [number, number, number]>();
    placed.forEach((p, i) => {
      const key = index[level][i] as number;
      const [a, b] = map.get(key) ?? [p.x, p.x + p.width];
      map.set(key, [Math.min(a, p.x), Math.max(b, p.x + p.width), p.y + cap / 2]);
    });
    return map;
  });
  return units.map((unit, i) => {
    const p = placed[i] as (typeof placed)[number];
    let matrix = placeMatrix([p.x, p.y, 0], [0, 0, 0], [1, 1, 1]);
    let opacity = 1;
    LEVELS.forEach((level, l) => {
      const position: Vec3 = [0, 0, 0];
      const rotation: Vec3 = [0, 0, 0];
      const scale: Vec3 = [1, 1, 1];
      let used = false;
      for (const { a, weights } of animators) {
        const w = a.selector.unit === level ? (weights[index[level][i] as number] ?? 0) : 0;
        if (w === 0) continue;
        used = true;
        for (const k of [0, 1, 2] as const) {
          position[k] += a.position[k] * w;
          rotation[k] += a.rotation[k] * w;
          scale[k] *= 1 + (a.scale[k] - 1) * w;
        }
        opacity *= Math.min(1, Math.max(0, 1 + (a.opacity - 1) * w));
      }
      if (!used) return;
      const [x0, x1, y] = (middles[l] as (typeof middles)[number]).get(
        index[level][i] as number,
      ) as [number, number, number];
      const x = (x0 + x1) / 2;
      const turned = placeMatrix([x + position[0], y + position[1], position[2]], rotation, scale);
      const home = placeMatrix([-x, -y, 0], [0, 0, 0], [1, 1, 1]);
      matrix = multiply4(multiply4(turned, home), matrix);
    });
    return { unit, matrix, opacity };
  });
}
