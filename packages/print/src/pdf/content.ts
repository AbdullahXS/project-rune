/** Turns a list of things into drawing commands and the resources they name. */
import { writeJpeg } from "../jpeg.ts";
import { writeCff } from "./cff.ts";
import type { ToCmyk } from "./colour.ts";
import type {
  FontProgram,
  GlyphShape,
  Item,
  Matrix,
  Paint,
  PathOp,
  PdfImage,
  Rgba,
  Spot,
  Stop,
  Stroke,
} from "./scene.ts";
import type { Structure } from "./structure.ts";
import { oneSurface } from "./surface.ts";
import { n, type PdfWriter, pdfName, utf16 } from "./writer.ts";

export interface Ink {
  convert: ToCmyk;
  /** The ICC profile the numbers belong to. The file names it once, for all of its colours. */
  profile?: Uint8Array | undefined;
  /** What the profile calls itself. */
  name?: string | undefined;
  overprintBlack: boolean;
}

/** Inks of their own by name. A colour with a name that is not here is printed with the others. */
export type Spots = Readonly<Record<string, Spot>>;

const BLENDS: Record<string, string> = {
  multiply: "Multiply",
  screen: "Screen",
  overlay: "Overlay",
  darken: "Darken",
  lighten: "Lighten",
  "color-dodge": "ColorDodge",
  "color-burn": "ColorBurn",
  "hard-light": "HardLight",
  "soft-light": "SoftLight",
  difference: "Difference",
  exclusion: "Exclusion",
  hue: "Hue",
  saturation: "Saturation",
  color: "Color",
  luminosity: "Luminosity",
};

export const pathData = (path: readonly PathOp[]) =>
  path
    .map((op) =>
      op[0] === "Z"
        ? "h"
        : `${(op.slice(1) as number[]).map(n).join(" ")} ${op[0] === "M" ? "m" : op[0] === "L" ? "l" : "c"}`,
    )
    .join("\n");

const same = (a: Rgba, b: Rgba) =>
  a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a && a.spot === b.spot;

const isBlack = (c: Rgba) => c.r < 0.06 && c.g < 0.06 && c.b < 0.06;

const STILL: Matrix = [1, 0, 0, 1, 0, 0];
const times = ([a, b, c, d, e, f]: Matrix, [A, B, C, D, E, F]: Matrix): Matrix => [
  a * A + b * C,
  a * B + b * D,
  c * A + d * C,
  c * B + d * D,
  e * A + f * C + E,
  e * B + f * D + F,
];

/** An outline as it lies on the page, so that a line along it is not stretched with it. */
const placePath = (path: readonly PathOp[], [a, b, c, d, e, f]: Matrix) =>
  pathData(
    path.map((op): PathOp => {
      if (op[0] === "Z") return op;
      const v = op.slice(1) as number[];
      return [
        op[0],
        ...v.map((_, i) => (i % 2 ? b * v[i - 1]! + d * v[i]! + f : a * v[i]! + c * v[i + 1]! + e)),
      ] as unknown as PathOp;
    }),
  );

type TagOwner = NonNullable<ReturnType<Structure["owner"]>>;

/** Whether a group is drawn by itself first and then laid down as one. */
const standsAlone = (item: Extract<Item, { type: "group" }>): boolean =>
  (item.opacity ?? 1) < 1 || Boolean(item.blend && BLENDS[item.blend]) || Boolean(item.isolate);

/** The font of words that lie unseen over a picture. */
const UNSEEN = "\0unseen";
/**
 * How wide an unseen letter is. Spaces are narrow: readers take a wide one for the gap between two
 * columns, and then words that run from the right come out in the wrong order.
 */
const roomOf = (char: string) => (char === " " ? 100 : 500);
const blankFont = (): FontProgram => ({
  name: "RuneText",
  unitsPerEm: 1000,
  ascent: 800,
  descent: -200,
  glyphs: new Map(),
});

interface UsedFont {
  name: string;
  id: number;
  program: FontProgram;
  /** Glyph number in the font, with the room it was given, to number in the file. */
  map: Map<string, number>;
  /** The letters in the file, from number 1 on. */
  used: GlyphShape[];
  /** Overlapping parts of its letters stay apart, for outlines. */
  raw: boolean;
}

/** Everything one file shares: fonts, pictures, graphics states, the colour space. */
export class Assembly {
  private readonly fonts = new Map<string, UsedFont>();
  private readonly unseen = new Map<string, number>();
  private readonly images = new Map<PdfImage, { name: string; id: number }>();
  private readonly states = new Map<string, { name: string; id: number }>();
  private readonly xobjects: string[] = [];
  private readonly patterns: string[] = [];
  /** From the coordinates in force to those the current drawing began with. */
  private lies: Matrix = STILL;
  private readonly shadings: string[] = [];
  /** Set while pages with a structure are drawn. */
  structure: Structure | null = null;
  /** One dictionary for every content stream of the file. */
  readonly resources: number;
  /** Colour spaces of the inks of their own, by ink and what stands in for it. */
  private readonly separations = new Map<string, { name: string; id: number }>();
  private readonly registration: number | null = null;

  readonly pdf: PdfWriter;
  readonly ink: Ink | null;
  private readonly programs: ReadonlyMap<string, FontProgram>;
  private readonly spots: Spots;

  constructor(
    pdf: PdfWriter,
    ink: Ink | null,
    programs: ReadonlyMap<string, FontProgram>,
    spots: Spots = {},
  ) {
    this.pdf = pdf;
    this.spots = spots;
    this.ink = ink;
    this.programs = programs;
    this.resources = pdf.reserve();
    // Printer's marks use the colour that every plate prints.
    if (ink) {
      this.registration = pdf.add(
        "[/Separation /All /DeviceCMYK << /FunctionType 2 /Domain [0 1] /N 1 /C0 [0 0 0 0] /C1 [1 1 1 1] >>]",
      );
    }
  }

  get space(): string {
    return this.ink ? "/DeviceCMYK" : "/DeviceRGB";
  }

  components(colour: Rgba): number[] {
    if (!this.ink) return [colour.r, colour.g, colour.b];
    const out = new Float64Array(4);
    this.ink.convert(
      Math.round(colour.r * 255),
      Math.round(colour.g * 255),
      Math.round(colour.b * 255),
      out,
    );
    return [...out];
  }

  private spotOf(colour: Rgba): Spot | undefined {
    return colour.spot !== undefined && Object.hasOwn(this.spots, colour.spot)
      ? this.spots[colour.spot]
      : undefined;
  }

  /** The colour space of one ink: a full amount of it is 1, and none leaves the paper. */
  private separation(colour: Rgba, spot: Spot): { name: string; id: number } {
    const full =
      this.ink && spot.cmyk ? [...spot.cmyk] : this.components({ ...colour, spot: undefined });
    const none = this.ink ? "0 0 0 0" : "1 1 1";
    const key = `${colour.spot} ${full.map(n).join(" ")}`;
    let found = this.separations.get(key);
    if (!found) {
      found = {
        name: `CSP${this.separations.size}`,
        id: this.pdf.add(
          `[/Separation /${pdfName(colour.spot ?? "")} ${this.space} << /FunctionType 2 /Domain [0 1] /N 1 /C0 [${none}] /C1 [${full.map(n).join(" ")}] >>]`,
        ),
      };
      this.separations.set(key, found);
    }
    return found;
  }

  /** Lets an ink lie on top of the others where it has to. */
  private overprint(colour: Rgba): string[] {
    return this.spotOf(colour)?.overprint ? [this.state("/OP true /op true /OPM 1")] : [];
  }

  colour(colour: Rgba, stroke: boolean): string {
    const spot = this.spotOf(colour);
    if (spot) {
      const { name } = this.separation(colour, spot);
      return `/${name} ${stroke ? "CS 1 SCN" : "cs 1 scn"}`;
    }
    const values = this.components(colour).map(n).join(" ");
    if (!this.ink) return `${values} ${stroke ? "RG" : "rg"}`;
    return `${values} ${stroke ? "K" : "k"}`;
  }

  state(dict: string): string {
    let found = this.states.get(dict);
    if (!found) {
      found = {
        name: `G${this.states.size}`,
        id: this.pdf.add(`<< /Type /ExtGState ${dict} >>`),
      };
      this.states.set(dict, found);
    }
    return `/${found.name} gs`;
  }

  form(
    content: string,
    box: string,
    extra = "",
    id = this.pdf.reserve(),
  ): { name: string; id: number } {
    this.pdf.stream(
      `/Type /XObject /Subtype /Form /BBox [${box}] /Resources ${this.resources} 0 R ${extra}`,
      content,
      id,
    );
    const name = `X${this.xobjects.length}`;
    this.xobjects.push(`/${name} ${id} 0 R`);
    return { name, id };
  }

  private image(image: PdfImage): string {
    let found = this.images.get(image);
    if (found) return found.name;
    const { raster, jpeg } = image;
    const { width, height, data } = raster;
    const count = width * height;
    const size = `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /BitsPerComponent 8`;
    let mask = "";
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] === 255) continue;
      const alpha = new Uint8Array(count);
      for (let p = 0; p < count; p++) alpha[p] = data[p * 4 + 3] as number;
      mask = ` /SMask ${this.pdf.stream(`${size} /ColorSpace /DeviceGray`, alpha)} 0 R`;
      break;
    }
    const id = this.pdf.reserve();
    if (!this.ink && (jpeg || image.photo)) {
      const bytes = jpeg ?? writeJpeg(raster, { quality: 95, chroma: "4:4:4" });
      this.pdf.stream(`${size} /ColorSpace /DeviceRGB /Filter /DCTDecode${mask}`, bytes, id);
    } else {
      const parts = this.ink ? 4 : 3;
      const pixels = new Uint8Array(count * parts);
      const out = new Float64Array(4);
      const cache = new Map<number, number[]>();
      for (let p = 0; p < count; p++) {
        const r = data[p * 4] as number;
        const g = data[p * 4 + 1] as number;
        const b = data[p * 4 + 2] as number;
        if (!this.ink) {
          pixels[p * 3] = r;
          pixels[p * 3 + 1] = g;
          pixels[p * 3 + 2] = b;
          continue;
        }
        const key = (r << 16) | (g << 8) | b;
        let inks = cache.get(key);
        if (!inks) {
          this.ink.convert(r, g, b, out);
          inks = [...out].map((v) => Math.round(v * 255));
          cache.set(key, inks);
        }
        pixels.set(inks, p * 4);
      }
      this.pdf.stream(`${size} /ColorSpace ${this.space}${mask}`, pixels, id);
    }
    found = { name: `I${this.images.size}`, id };
    this.images.set(image, found);
    this.xobjects.push(`/${found.name} ${id} 0 R`);
    return found.name;
  }

  /** `raw` keeps the parts of its letters apart. */
  private font(key: string, raw = false): UsedFont {
    const own = raw ? `${key} raw` : key;
    let used = this.fonts.get(own);
    if (!used) {
      const program = key === UNSEEN ? blankFont() : this.programs.get(key);
      if (!program) throw new Error(`The font "${key}" was not prepared.`);
      used = {
        name: `F${this.fonts.size}`,
        id: this.pdf.reserve(),
        program,
        map: new Map(),
        used: [],
        raw,
      };
      this.fonts.set(own, used);
    }
    return used;
  }

  private shadingId(paint: Exclude<Paint, { type: "solid" }>, grey: boolean): number {
    const stops = paint.stops.length ? paint.stops : [];
    // One ink from end to end, only thinner here and there, stays that ink.
    const [first] = stops;
    const spot = first && this.spotOf(first.colour);
    const own =
      spot && !grey && stops.every((s) => s.colour.spot === first.colour.spot)
        ? this.separation(first.colour, spot)
        : null;
    const value = (s: Stop) =>
      grey ? n(s.colour.a) : own ? "1" : this.components(s.colour).map(n).join(" ");
    const span = (a: Stop, b: Stop) =>
      `<< /FunctionType 2 /Domain [0 1] /N 1 /C0 [${value(a)}] /C1 [${value(b)}] >>`;
    // Stops that do not reach the ends hold their colour up to them.
    const all = [
      { at: 0, colour: stops[0]!.colour },
      ...stops.map((s) => ({ ...s, at: Math.max(0, Math.min(1, s.at)) })),
      { at: 1, colour: stops.at(-1)!.colour },
    ];
    for (let i = 1; i < all.length; i++) all[i]!.at = Math.max(all[i]!.at, all[i - 1]!.at);
    const spans: [Stop, Stop][] = [];
    for (let i = 1; i < all.length; i++) {
      if (all[i]!.at > all[i - 1]!.at) spans.push([all[i - 1]!, all[i]!]);
    }
    const fn = `<< /FunctionType 3 /Domain [0 1] /Functions [${spans.map(([a, b]) => span(a, b)).join(" ")}] /Bounds [${spans
      .slice(0, -1)
      .map(([, b]) => n(b.at))
      .join(" ")}] /Encode [${spans.map(() => "0 1").join(" ")}] >>`;
    const coords =
      paint.type === "linear"
        ? [...paint.from, ...paint.to]
        : [...paint.focus, 0, ...paint.centre, paint.radius];
    return this.pdf.add(
      `<< /ShadingType ${paint.type === "linear" ? 2 : 3} /ColorSpace ${grey ? "/DeviceGray" : own ? `${own.id} 0 R` : this.space} /Coords [${coords.map(n).join(" ")}] /Function ${fn} /Extend [true true] >>`,
    );
  }

  private shading(paint: Exclude<Paint, { type: "solid" }>, grey: boolean): string {
    const id = this.shadingId(paint, grey);
    const name = `S${this.shadings.length}`;
    this.shadings.push(`/${name} ${id} 0 R`);
    return name;
  }

  draw(items: readonly Item[]): string {
    const { structure } = this;
    if (!structure) return items.map((item) => this.one(item)).join("\n");
    const out: string[] = [];
    let run: string[] = [];
    let owner: TagOwner | null | undefined;
    const flush = () => {
      if (run.length) out.push(structure.wrap(owner ?? null, run.filter(Boolean).join("\n")));
      run = [];
    };
    const add = (to: TagOwner | null, content: string) => {
      if (owner !== to) flush();
      owner = to;
      run.push(content);
    };
    for (const item of items) {
      if (item.type === "group") {
        const owners = structure.within(item.tag, () => this.owners(item.items));
        if (standsAlone(item) && owners.size < 2) {
          // Browsers find only marks in the page itself, so the whole is marked from outside.
          this.structure = null;
          const drawn = this.one(item);
          this.structure = structure;
          add([...owners][0] ?? null, drawn);
          continue;
        }
        flush();
        out.push(structure.within(item.tag, () => this.one(item)));
      } else if (item.type === "text" && item.paint && item.stroke) {
        // The outline over a gradient is the same letters once more: said once is enough.
        const { stroke, ...filled } = item;
        add(structure.owner(item), this.one(filled));
        const { paint: _paint, ...plain } = item;
        add(null, this.one({ ...plain, stroke, colour: { ...item.colour, a: 0 } }));
      } else add(structure.owner(item), this.one(item));
    }
    flush();
    return out.filter(Boolean).join("\n");
  }

  /** The parts that something in these belongs to. */
  private owners(items: readonly Item[], out = new Set<TagOwner>()): Set<TagOwner> {
    for (const item of items) {
      if (item.type === "group") {
        this.structure?.within(item.tag, () => this.owners(item.items, out));
      } else {
        const owner = this.structure?.owner(item);
        if (owner) out.add(owner);
      }
    }
    return out;
  }

  private one(item: Item): string {
    if (item.type === "group") {
      const opacity = item.opacity ?? 1;
      const blend = item.blend ? BLENDS[item.blend] : undefined;
      const outer = this.lies;
      const own = standsAlone(item);
      // Patterns are placed in the space of the drawing they are used in, whatever moved since.
      if (own) this.lies = STILL;
      else if (item.matrix) this.lies = times(item.matrix, outer);
      const drawn = () =>
        [
          ...(item.clip ? [pathData(item.clip.path), item.clip.evenOdd ? "W* n" : "W n"] : []),
          this.draw(item.items),
        ].join("\n");
      const formId = own ? this.pdf.reserve() : 0;
      const { content: inner, extra } =
        own && this.structure
          ? this.structure.inForm(formId, drawn)
          : { content: drawn(), extra: "" };
      this.lies = outer;
      const matrix = item.matrix ? `${item.matrix.map(n).join(" ")} cm\n` : "";
      if (!own) return `q\n${matrix}${inner}\nQ`;
      // The group is drawn by itself first, then laid down as one.
      const form = this.form(
        inner,
        "-100000 -100000 200000 200000",
        `/Group << /S /Transparency /I true >> ${extra}`,
        formId,
      );
      const state = this.state(
        `/ca ${n(opacity)} /CA ${n(opacity)}${blend ? ` /BM /${blend}` : ""}`,
      );
      return `q\n${matrix}${state}\n/${form.name} Do\nQ`;
    }
    if (item.type === "image") {
      const name = this.image(item.image);
      return `q ${n(item.width)} 0 0 ${n(-item.height)} ${n(item.x)} ${n(item.y + item.height)} cm /${name} Do Q`;
    }
    if (item.type === "text") return this.text(item);
    if (item.type === "words") return this.words(item);
    return this.shape(item);
  }

  /** Colour, width and ends of a line, and whether it lets something through. */
  private line(stroke: Stroke): string[] {
    const out = this.overprint(stroke.colour);
    if (stroke.colour.a < 1) out.push(this.state(`/CA ${n(stroke.colour.a)}`));
    let ink = this.colour(stroke.colour, true);
    if (stroke.paint?.stops.length) {
      const matrix = stroke.paint.matrix ? times(stroke.paint.matrix, this.lies) : this.lies;
      const id = this.pdf.add(
        `<< /Type /Pattern /PatternType 2 /Shading ${this.shadingId(stroke.paint, false)} 0 R /Matrix [${matrix.map((v) => Number(v.toFixed(6))).join(" ")}] >>`,
      );
      this.patterns.push(`/P${this.patterns.length} ${id} 0 R`);
      ink = `/Pattern CS /P${this.patterns.length - 1} SCN`;
    }
    out.push(
      ink,
      `${n(stroke.width)} w ${stroke.cap ?? 0} J ${stroke.join ?? 0} j ${n(stroke.miter ?? 4)} M`,
    );
    if (stroke.dash?.length) {
      out.push(`[${stroke.dash.map(n).join(" ")}] ${n(stroke.dashOffset ?? 0)} d`);
    }
    return out;
  }

  /** A gradient over everything that is not cut away. */
  private flood(fill: Exclude<Paint, { type: "solid" }>): string[] {
    const cm = fill.matrix ? `${fill.matrix.map(n).join(" ")} cm` : "";
    const out: string[] = [];
    if (fill.stops.some((s) => s.colour.a < 1)) {
      // Uneven transparency is a second, grey shading used as a mask.
      const mask = this.form(
        [cm, `/${this.shading(fill, true)} sh`].filter(Boolean).join("\n"),
        "-100000 -100000 200000 200000",
        "/Group << /S /Transparency /CS /DeviceGray >>",
      );
      out.push(this.state(`/SMask << /S /Luminosity /G ${mask.id} 0 R >>`));
    }
    out.push(cm, `/${this.shading(fill, false)} sh`);
    return out;
  }

  private shape(item: Extract<Item, { type: "path" }>): string {
    const out: string[] = [];
    const data = pathData(item.path);
    const even = item.evenOdd ? "*" : "";
    const fill = item.fill;
    if (fill?.type === "solid" && fill.colour.a > 0) {
      out.push("q", ...this.overprint(fill.colour));
      if (fill.colour.a < 1) out.push(this.state(`/ca ${n(fill.colour.a)}`));
      out.push(this.colour(fill.colour, false), data, `f${even}`, "Q");
    } else if (fill && fill.type !== "solid" && fill.stops.length) {
      out.push("q", data, `W${even} n`, ...this.flood(fill), "Q");
    }
    const stroke = item.stroke;
    if (stroke && stroke.colour.a > 0 && stroke.width > 0) {
      out.push("q", ...this.line(stroke), data, "S", "Q");
    }
    return out.filter(Boolean).join("\n");
  }

  private text(item: Extract<Item, { type: "text" }>): string {
    const { paint } = item;
    const stroke = item.stroke && item.stroke.width > 0 ? item.stroke : undefined;
    const filled = Boolean(paint) || item.colour.a > 0;
    if (!item.glyphs.length || (!filled && !stroke)) return "";
    if (stroke && (paint || (filled && !same(item.colour, stroke.colour)))) {
      // The letters are filled first and outlined on top. Parts of a letter that overlap are one
      // surface when it is filled, but each has its own outline, as on the screen.
      return [
        this.text({ ...item, stroke: undefined } as typeof item),
        // Said once is enough for whoever reads the file aloud.
        "/Artifact BMC",
        this.text({ ...item, paint: undefined, colour: { ...item.colour, a: 0 } } as typeof item),
        "EMC",
      ].join("\n");
    }
    const font = this.font(item.font, !filled);
    const { unitsPerEm, glyphs } = font.program;
    const out = ["q"];
    const own = this.spotOf(item.colour);
    const overprint = !own && this.ink?.overprintBlack && isBlack(item.colour);
    if (overprint) {
      // Black text lies on top of what is below it, so no white edge shows if the plates move.
      out.push(this.state("/OP true /op true /OPM 1"));
      out.push("0 0 0 1 k");
    } else out.push(...this.overprint(item.colour), this.colour(item.colour, false));
    // Letters of an outline alone say how clear that is: some readers, and Firefox with them, draw
    // outlined words with the clearness of what fills them.
    const clear = filled ? item.colour.a : stroke!.colour.a;
    if (clear < 1) out.push(this.state(`/ca ${n(clear)}`));
    if (stroke) out.push(...this.line(stroke));
    // 0 fills, 1 draws the outline, 2 both, 7 cuts out what is painted afterwards.
    const mode = paint ? 7 : stroke ? (filled ? 2 : 1) : 0;
    out.push("BT", `/${font.name} ${n(item.size)} Tf${mode ? ` ${mode} Tr` : ""}`);
    let run = "";
    let line: number | null = null;
    let pen = 0;
    const flush = () => {
      if (run) out.push(`[${run}] TJ`);
      run = "";
    };
    // A shape that stands for no character, such as the dots an Arabic font draws by themselves,
    // is drawn as a shape: as text, readers would make up a character for it.
    const marks: string[] = [];
    for (const [index, glyph] of item.glyphs.entries()) {
      const shape = glyphs.get(glyph.id);
      if (!shape) continue;
      if (!shape.unicode) {
        const s = item.size / unitsPerEm;
        if (shape.path.length) {
          const matrix = [s, 0, (item.skew ?? 0) * s, -s, glyph.x, glyph.y].map((v) =>
            Number(v.toFixed(6)),
          );
          const placed = placePath(shape.path, matrix as Matrix);
          marks.push(
            ...(paint
              ? ["q", placed, "W n", ...this.flood(paint), "Q"]
              : [placed, mode === 2 ? "B" : mode === 1 ? "S" : "f"]),
          );
        }
        continue;
      }
      // Readers take a wide gap for a space, so the room between spaced letters belongs to them.
      const next = item.glyphs[index + 1];
      const room =
        next?.y === glyph.y ? (next.x - glyph.x) / item.size - shape.advance / unitsPerEm : 0;
      const advance =
        room > 0.06 && room < 0.6 ? Math.round(shape.advance + room * unitsPerEm) : shape.advance;
      const key = `${glyph.id} ${advance}`;
      let id = font.map.get(key);
      if (id === undefined) {
        id = font.used.push({ ...shape, advance });
        font.map.set(key, id);
      }
      // Glyphs on one line are written together, moved by the difference to where they lie.
      const move = line === glyph.y ? ((pen - glyph.x) / item.size) * 1000 : Number.NaN;
      if (!Number.isFinite(move) || Math.abs(move) > 5000) {
        flush();
        out.push(`1 0 ${n(item.skew ?? 0)} -1 ${n(glyph.x)} ${n(glyph.y)} Tm`);
        line = glyph.y;
      } else if (Math.abs(move) > 0.05) run += `${n(move)} `;
      run += `<${id.toString(16).padStart(4, "0")}>`;
      const width = Math.round((advance * 1000) / unitsPerEm);
      pen = glyph.x + (width / 1000) * item.size;
    }
    flush();
    // Cutting by letters holds until the graphics state is given back.
    if (paint) out.push("ET", ...this.flood(paint), "Q", ...marks);
    else out.push("ET", ...marks, "Q");
    return out.filter(Boolean).join("\n");
  }

  /** Letters without a shape, stretched over the words they stand for. */
  private words({ words }: Extract<Item, { type: "words" }>): string {
    const font = this.font(UNSEEN);
    const lines = words.flatMap((word) => {
      const chars = [...word.text, " "];
      if (chars.length < 2 || !(word.width > 0 && word.height > 0)) return [];
      const codes = chars.map((char) => {
        let id = this.unseen.get(char);
        if (id === undefined) {
          id = this.unseen.size + 1;
          this.unseen.set(char, id);
          font.used.push({ advance: roomOf(char), path: [], unicode: char });
        }
        return id.toString(16).padStart(4, "0");
      });
      const size = word.height * 0.8;
      const natural = chars.slice(0, -1).reduce((sum, char) => sum + roomOf(char), 0) / 1000;
      const stretch = (word.width / (natural * size)) * 100;
      return `/${font.name} ${n(size)} Tf ${n(stretch)} Tz 1 0 0 -1 ${n(word.x)} ${n(word.y + size)} Tm <${codes.join("")}> Tj`;
    });
    return lines.length ? ["q BT 3 Tr", ...lines, "ET Q"].join("\n") : "";
  }

  /** Writes the fonts, which are complete only once every page is drawn. */
  finish(): void {
    const { pdf } = this;
    for (const font of this.fonts.values()) {
      const { program, used } = font;
      const tag = `RN${font.name.slice(1).padStart(4, "0")}`.replace(/\d/g, (d) =>
        String.fromCharCode(65 + Number(d)),
      );
      const name = `${tag}+${program.name.replace(/[^A-Za-z0-9-]/g, "") || "Font"}`;
      const file = pdf.stream(
        "/Subtype /CIDFontType0C",
        writeCff(name, program.unitsPerEm, [
          { advance: 0, path: [] },
          ...(font.raw ? used : used.map((g) => ({ ...g, path: oneSurface(g.path) }))),
        ]),
      );
      const scale = 1000 / program.unitsPerEm;
      const descriptor = pdf.add(
        `<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [-500 ${n(program.descent * scale)} 1500 ${n(program.ascent * scale)}] /ItalicAngle 0 /Ascent ${n(program.ascent * scale)} /Descent ${n(program.descent * scale)} /CapHeight ${n(program.ascent * scale * 0.75)} /StemV 80 /FontFile3 ${file} 0 R >>`,
      );
      const widths = used.map((g) => Math.round(g.advance * scale)).join(" ");
      const descendant = pdf.add(
        `<< /Type /Font /Subtype /CIDFontType0 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /W [1 [${widths}]] >>`,
      );
      const rows = used.flatMap((g, i) =>
        g.unicode ? [`<${(i + 1).toString(16).padStart(4, "0")}> <${utf16(g.unicode)}>`] : [],
      );
      const blocks: string[] = [];
      for (let i = 0; i < rows.length; i += 100) {
        const part = rows.slice(i, i + 100);
        blocks.push(`${part.length} beginbfchar\n${part.join("\n")}\nendbfchar`);
      }
      const unicode = pdf.stream(
        "",
        `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`,
      );
      pdf.set(
        font.id,
        `<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${descendant} 0 R] /ToUnicode ${unicode} 0 R >>`,
      );
    }
    const list = (entries: string[]) => `<< ${entries.join(" ")} >>`;
    const spaces = [
      ...(this.registration ? [`/CSALL ${this.registration} 0 R`] : []),
      ...[...this.separations.values()].map((s) => `/${s.name} ${s.id} 0 R`),
    ];
    pdf.set(
      this.resources,
      `<< /Font ${list([...this.fonts.values()].map((f) => `/${f.name} ${f.id} 0 R`))} /XObject ${list(this.xobjects)} /ExtGState ${list([...this.states.values()].map((s) => `/${s.name} ${s.id} 0 R`))} /Shading ${list(this.shadings)} /Pattern ${list(this.patterns)}${spaces.length ? ` /ColorSpace ${list(spaces)}` : ""} >>`,
    );
  }
}
