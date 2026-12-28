/**
 * Real font files, read for their outlines: text is shaped as the browser shapes it, and only the
 * glyphs that are used go into the file.
 */
import { create, type Font, type Glyph as FontGlyph } from "fontkit";
import type { FontProgram, Glyph, PathOp } from "./pdf/scene.ts";

export interface FaceSource {
  family: string;
  bytes: Uint8Array;
  /** A weight, or the range of a variable font. */
  weight?: readonly [number, number] | undefined;
  italic?: boolean | undefined;
  /** As in CSS, for families split by script. */
  unicodeRange?: string | undefined;
}

export interface TextStyle {
  /** Family names, the wanted one first. */
  families: readonly string[];
  weight: number;
  italic: boolean;
  size: number;
  letterSpacing?: number;
  features?: Record<string, boolean>;
  /** The piece reads from the right. It must run one way throughout. */
  rtl?: boolean;
}

/** Letters of scripts written from the right, which would otherwise be shaped that way. */
const FROM_RIGHT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** Brackets and quotes that turn round right to left, which fontkit leaves to its caller. */
const PAIRS = "()[]{}<>«»‹›⟨⟩⁅⁆≤≥（）［］｛｝「」『』【】《》〈〉";
const MIRRORED = new Map([...PAIRS].map((c, i) => [c, PAIRS[i % 2 ? i - 1 : i + 1]!]));
/** Keeps a mirrored shape apart from the same shape read as itself. */
const TURNED = 0x20000;

export interface Shaped {
  font: string;
  glyphs: Glyph[];
  /** How far right the outlines lean, for a family without an italic. */
  skew: number;
}

const plain = (family: string) =>
  family
    .trim()
    .replace(/^["']|["']$/g, "")
    .toLowerCase();

function ranges(css: string): [number, number][] {
  return css.split(",").flatMap((part): [number, number][] => {
    const found = /^\s*U\+([0-9A-F?]+)(?:-([0-9A-F]+))?\s*$/i.exec(part);
    if (!found?.[1]) return [];
    const low = Number.parseInt(found[1].replaceAll("?", "0"), 16);
    return [[low, Number.parseInt(found[2] ?? found[1].replaceAll("?", "F"), 16)]];
  });
}

export function outline(glyph: FontGlyph): PathOp[] {
  const out: PathOp[] = [];
  let x = 0;
  let y = 0;
  for (const { command, args } of glyph.path.commands as { command: string; args: number[] }[]) {
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = args;
    if (command === "moveTo") out.push(["M", a, b]);
    else if (command === "lineTo") out.push(["L", a, b]);
    else if (command === "quadraticCurveTo") {
      // A square curve written as a cubic one, exactly.
      out.push([
        "C",
        x + ((a - x) * 2) / 3,
        y + ((b - y) * 2) / 3,
        c + ((a - c) * 2) / 3,
        d + ((b - d) * 2) / 3,
        c,
        d,
      ]);
    } else if (command === "bezierCurveTo") out.push(["C", a, b, c, d, e, f]);
    else out.push(["Z"]);
    if (command === "quadraticCurveTo") [x, y] = [c, d];
    else if (command === "bezierCurveTo") [x, y] = [e, f];
    else if (command !== "closePath") [x, y] = [a, b];
  }
  return out;
}

interface Face {
  key: string;
  font: Font;
  italic: boolean;
  covers(code: number): boolean;
}

export class FontBook {
  private readonly sources: (FaceSource & { id: number; parsed?: Font })[] = [];
  private readonly faces = new Map<string, Face>();
  private readonly used = new Map<string, FontProgram>();

  add(source: FaceSource): void {
    this.sources.push({ ...source, id: this.sources.length });
  }

  has(family: string): boolean {
    const name = plain(family);
    return this.sources.some((s) => plain(s.family) === name);
  }

  /** The faces of the first family that is known, best weight and slant first. */
  private facesFor({ families, weight, italic }: TextStyle): Face[] {
    const family = families.map(plain).find((f) => this.has(f));
    if (!family) return [];
    const all = this.sources.filter((s) => plain(s.family) === family);
    const slanted = all.filter((s) => Boolean(s.italic) === italic);
    const usable = slanted.length ? slanted : all;
    const far = (s: FaceSource) =>
      s.weight ? Math.max(s.weight[0] - weight, weight - s.weight[1], 0) : 0;
    const nearest = Math.min(...usable.map(far));
    return usable
      .filter((s) => far(s) === nearest)
      .map((source) => {
        if (!source.parsed) {
          const made = create(source.bytes as Buffer);
          source.parsed = "fonts" in made ? (made.fonts[0] as Font) : made;
        }
        let font = source.parsed;
        const axis = (font.variationAxes as Record<string, { min: number; max: number }>)?.wght;
        const at = axis ? Math.min(axis.max, Math.max(axis.min, weight)) : 0;
        const key = `${source.id}@${at}`;
        let face = this.faces.get(key);
        if (!face) {
          if (axis) font = font.getVariation({ wght: at });
          const allowed = source.unicodeRange ? ranges(source.unicodeRange) : null;
          const real = font;
          face = {
            key,
            font,
            italic: Boolean(source.italic),
            covers: (code) =>
              (!allowed || allowed.some(([low, high]) => code >= low && code <= high)) &&
              real.hasGlyphForCodePoint(code),
          };
          this.faces.set(key, face);
        }
        return face;
      });
  }

  /**
   * One line of text from its left end on the baseline. Null when a character has no shape in
   * these fonts: the caller then keeps the text as a picture instead of showing another letter.
   */
  shape(
    text: string,
    x: number,
    y: number,
    style: TextStyle,
  ): { runs: Shaped[]; width: number } | null {
    const faces = this.facesFor(style);
    if (!faces.length) return null;
    const pieces: { face: Face; text: string }[] = [];
    for (const char of text) {
      const code = char.codePointAt(0)!;
      const last = pieces.at(-1);
      const face = /\s|\p{Cf}/u.test(char)
        ? (last?.face ?? faces[0]!)
        : faces.find((f) => f.covers(code));
      if (!face) return null;
      if (last?.face === face) last.text += char;
      else pieces.push({ face, text: char });
    }
    let pen = x;
    // Right to left, the first piece lies furthest right.
    if (style.rtl) pieces.reverse();
    const runs = pieces.map(({ face, text: part }): Shaped => {
      const { font } = face;
      const em = style.size / font.unitsPerEm;
      const spacing = style.letterSpacing ?? 0;
      const turned = new Set<number>();
      const drawn = style.rtl
        ? [...part]
            .map((c) => {
              const other = MIRRORED.get(c);
              if (other) turned.add(other.codePointAt(0)!);
              return other ?? c;
            })
            .join("")
        : part;
      const shaped = font.layout(
        drawn,
        { ...(spacing !== 0 && { liga: false, clig: false }), ...style.features },
        undefined,
        undefined,
        style.rtl ? "rtl" : FROM_RIGHT.test(part) ? "ltr" : undefined,
      );
      const program = this.program(face);
      const glyphs = shaped.glyphs.map((glyph, i) => {
        const at = shaped.positions[i]!;
        // A turned shape still stands for the character that was typed.
        const [code] = glyph.codePoints;
        const mirror = glyph.codePoints.length === 1 && turned.has(code!);
        const id = mirror ? glyph.id + TURNED : glyph.id;
        if (!program.glyphs.has(id)) {
          program.glyphs.set(id, {
            advance: glyph.advanceWidth,
            path: outline(glyph),
            unicode: mirror
              ? MIRRORED.get(String.fromCodePoint(code!))!
              : String.fromCodePoint(...glyph.codePoints),
          });
        }
        const placed = { id, x: pen + at.xOffset * em, y: y - at.yOffset * em };
        pen += at.xAdvance * em + spacing;
        return placed;
      });
      return { font: face.key, glyphs, skew: style.italic && !face.italic ? 0.21 : 0 };
    });
    return { runs, width: pen - x };
  }

  private program(face: Face): FontProgram {
    let program = this.used.get(face.key);
    if (!program) {
      const { font } = face;
      program = {
        name: font.postscriptName || font.familyName || "Font",
        unitsPerEm: font.unitsPerEm,
        ascent: font.ascent,
        descent: font.descent,
        glyphs: new Map(),
      };
      this.used.set(face.key, program);
    }
    return program;
  }

  /** What the pages drew with, for the writer. */
  programs(): Map<string, FontProgram> {
    return this.used;
  }
}
