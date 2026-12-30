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
  /** Added to every letter to fit a measured width. Unlike spacing it leaves ligatures alone. */
  tracking?: number;
  features?: Record<string, boolean>;
  /** Axes of a variable font other than its weight. */
  axes?: Record<string, number>;
  /** The piece reads from the right. It must run one way throughout. */
  rtl?: boolean;
}

/** Letters of scripts written from the right, which would otherwise be shaped that way. */
const FROM_RIGHT =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** Brackets and quotes that turn round right to left, which fontkit leaves to its caller. */
const PAIRS = "()[]{}<>«»‹›⟨⟩⁅⁆≤≥（）［］｛｝「」『』【】《》〈〉";
const MIRRORED = new Map([...PAIRS].map((c, i) => [c, PAIRS[i % 2 ? i - 1 : i + 1]!]));
/** The characters to shape for a piece that reads from the right. */
export const mirrored = (text: string) => [...text].map((c) => MIRRORED.get(c) ?? c).join("");
/** More than any font has glyphs, so numbers above it are free. */
const GLYPHS = 0x10000;

/**
 * The number of a shape that stands for these characters. Several can share one shape: a mirrored
 * bracket is the other one, and in the middle of an Arabic word teh and yeh are the same tooth with
 * dots of their own. A file says one thing per number, so every meaning gets its own.
 */
function numberOf(glyphs: FontProgram["glyphs"], id: number, unicode: string): number {
  let number = id;
  while (glyphs.has(number) && glyphs.get(number)!.unicode !== unicode) number += GLYPHS;
  return number;
}

export interface Shaped {
  font: string;
  glyphs: Glyph[];
  /** How far right the outlines lean, for a family without an italic. */
  skew: number;
  /** For a family without a bold: how much wider the letters are drawn, in design pixels. */
  bolder?: number;
}

/** What browsers add to letters whose family has no bold, as a share of their size. */
const fakeBold = (size: number) =>
  size * (1 / 24 + (1 / 32 - 1 / 24) * Math.min(1, Math.max(0, (size - 9) / 27)));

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

/**
 * Whether the maker of a font lets it be put into a document, as the file itself says. Rune always
 * writes the letters in use as outlines, so files that must stay whole or be drawn as dots are out.
 */
function mayEmbed(font: Font): boolean {
  const says = (font as unknown as { "OS/2"?: { fsType?: Record<string, boolean> } })["OS/2"];
  const { noEmbedding, viewOnly, editable, noSubsetting, bitmapOnly } = says?.fsType ?? {};
  // Of several permissions the widest counts.
  return !(noEmbedding && !viewOnly && !editable) && !noSubsetting && !bitmapOnly;
}

export interface FileAxis {
  tag: string;
  min: number;
  max: number;
  usual: number;
}

function axesOf(font: Font): FileAxis[] {
  const axes = (font.variationAxes ?? {}) as Record<
    string,
    { min: number; max: number; default: number }
  >;
  return Object.entries(axes).map(([tag, a]) => ({
    tag,
    min: a.min,
    max: a.max,
    usual: a.default,
  }));
}

/** The axes of a font file; empty when it is not variable or cannot be read. */
export function axesOfFile(bytes: Uint8Array): FileAxis[] {
  try {
    const made = create(bytes as Buffer);
    return axesOf("fonts" in made ? (made.fonts[0] as Font) : made);
  } catch {
    return [];
  }
}

interface Face {
  key: string;
  font: Font;
  italic: boolean;
  /** The heaviest it can be. */
  heaviest: number;
  covers(code: number): boolean;
}

export class FontBook {
  private readonly sources: (FaceSource & {
    id: number;
    parsed?: Font | null;
    allowed?: boolean;
  })[] = [];
  private readonly faces = new Map<string, Face>();
  private readonly used = new Map<string, FontProgram>();

  add(source: FaceSource): void {
    this.sources.push({ ...source, id: this.sources.length });
  }

  /** Whether a family may not be put into a file: forbidden by its maker, or not readable. */
  refuses(families: readonly string[]): "forbidden" | "unreadable" | null {
    const family = families.map(plain).find((f) => this.has(f));
    for (const source of this.sources) {
      if (plain(source.family) !== family) continue;
      if (!this.allowed(source)) return this.parse(source) ? "forbidden" : "unreadable";
    }
    return null;
  }

  private allowed(source: FaceSource & { parsed?: Font | null; allowed?: boolean }): boolean {
    if (source.allowed === undefined) {
      const font = this.parse(source);
      source.allowed = Boolean(font && mayEmbed(font));
    }
    return source.allowed;
  }

  private parse(source: FaceSource & { parsed?: Font | null }): Font | null {
    if (source.parsed === undefined) {
      try {
        const made = create(source.bytes as Buffer);
        source.parsed = "fonts" in made ? (made.fonts[0] as Font) : made;
      } catch {
        source.parsed = null;
      }
    }
    return source.parsed ?? null;
  }

  has(family: string): boolean {
    const name = plain(family);
    return this.sources.some((s) => plain(s.family) === name);
  }

  /** The faces of the first family that is known, best weight and slant first. */
  private facesFor({ families, weight, italic, size, axes }: TextStyle): Face[] {
    const family = families.map(plain).find((f) => this.has(f));
    if (!family) return [];
    const all = this.sources.filter((s) => plain(s.family) === family);
    const slanted = all.filter((s) => Boolean(s.italic) === italic);
    const usable = slanted.length ? slanted : all;
    const far = (s: FaceSource) =>
      s.weight ? Math.max(s.weight[0] - weight, weight - s.weight[1], 0) : 0;
    const nearest = Math.min(...usable.map(far));
    const chosen = usable.filter((s) => far(s) === nearest);
    // The caller asks `refuses` for the reason.
    if (chosen.some((s) => !this.allowed(s))) return [];
    return chosen.map((source) => {
      let font = this.parse(source) as Font;
      // As in the browser, letters follow their size where the font can.
      const wanted: Record<string, number> = { opsz: size, ...axes, wght: weight };
      const at = Object.fromEntries(
        axesOf(font).flatMap(({ tag, min, max }) =>
          wanted[tag] === undefined ? [] : [[tag, Math.min(max, Math.max(min, wanted[tag]))]],
        ),
      );
      const key = `${source.id}@${Object.values(at).join()}`;
      let face = this.faces.get(key);
      if (!face) {
        if (Object.keys(at).length > 0) font = font.getVariation(at);
        const allowed = source.unicodeRange ? ranges(source.unicodeRange) : null;
        const real = font;
        face = {
          key,
          font,
          italic: Boolean(source.italic),
          heaviest: source.weight?.[1] ?? 1000,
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
      const tracking = style.tracking ?? 0;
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
        const unicode = mirror
          ? MIRRORED.get(String.fromCodePoint(code!))!
          : String.fromCodePoint(...glyph.codePoints);
        const id = numberOf(program.glyphs, glyph.id, unicode);
        if (!program.glyphs.has(id)) {
          program.glyphs.set(id, { advance: glyph.advanceWidth, path: outline(glyph), unicode });
        }
        const placed = { id, x: pen + at.xOffset * em, y: y - at.yOffset * em };
        // A joined pair takes the share of both letters.
        pen += at.xAdvance * em + spacing + tracking * Math.max(1, glyph.codePoints.length);
        return placed;
      });
      // Readers turn the letters of a run round by themselves, but not signs without a letter.
      if (style.rtl && !/[\p{L}\p{N}]/u.test(part)) glyphs.reverse();
      return {
        font: face.key,
        glyphs,
        skew: style.italic && !face.italic ? 0.21 : 0,
        ...(style.weight >= 600 && face.heaviest < 600 && { bolder: fakeBold(style.size) }),
      };
    });
    // Readers take runs in the order of the file, wherever they lie, so the first one read is first.
    if (style.rtl) runs.reverse();
    return { runs, width: pen - x };
  }

  /** Where the letters of a run lie, as outlines. */
  outlines(run: Pick<Shaped, "font" | "glyphs">, size: number): PathOp[][] {
    const program = this.used.get(run.font);
    if (!program) return [];
    const s = size / program.unitsPerEm;
    return run.glyphs.map((g) =>
      (program.glyphs.get(g.id)?.path ?? []).map(
        (op) =>
          (op[0] === "Z"
            ? op
            : [
                op[0],
                ...(op.slice(1) as number[]).map((v, i) => (i % 2 ? g.y - v * s : g.x + v * s)),
              ]) as PathOp,
      ),
    );
  }

  /** How far letters reach above the baseline, as a share of their size. */
  ascent(style: TextStyle): number {
    const font = this.facesFor(style)[0]?.font;
    return font ? font.ascent / font.unitsPerEm : 0.9;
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
