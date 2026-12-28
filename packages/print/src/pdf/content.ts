/** Turns a list of things into drawing commands and the resources they name. */
import { writeCff } from "./cff.ts";
import type { ToCmyk } from "./colour.ts";
import type { FontProgram, Item, Matrix, Paint, PathOp, PdfImage, Rgba, Stop } from "./scene.ts";
import { n, type PdfWriter, utf16 } from "./writer.ts";

export interface Ink {
  convert: ToCmyk;
  /** The ICC profile the numbers belong to. */
  profile?: Uint8Array | undefined;
  overprintBlack: boolean;
}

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

const isBlack = (c: Rgba) => c.r < 0.06 && c.g < 0.06 && c.b < 0.06;

interface UsedFont {
  name: string;
  id: number;
  program: FontProgram;
  /** Glyph number in the font to number in the file. */
  map: Map<number, number>;
}

/** Everything one file shares: fonts, pictures, graphics states, the colour space. */
export class Assembly {
  private readonly fonts = new Map<string, UsedFont>();
  private readonly images = new Map<PdfImage, { name: string; id: number }>();
  private readonly states = new Map<string, { name: string; id: number }>();
  private readonly xobjects: string[] = [];
  private readonly shadings: string[] = [];
  /** One dictionary for every content stream of the file. */
  readonly resources: number;
  private readonly profile: number | null = null;
  private readonly registration: number | null = null;

  readonly pdf: PdfWriter;
  readonly ink: Ink | null;
  private readonly programs: ReadonlyMap<string, FontProgram>;

  constructor(pdf: PdfWriter, ink: Ink | null, programs: ReadonlyMap<string, FontProgram>) {
    this.pdf = pdf;
    this.ink = ink;
    this.programs = programs;
    this.resources = pdf.reserve();
    if (ink?.profile) this.profile = pdf.stream("/N 4 /Alternate /DeviceCMYK", ink.profile);
    // Printer's marks use the colour that every plate prints.
    if (ink) {
      this.registration = pdf.add(
        "[/Separation /All /DeviceCMYK << /FunctionType 2 /Domain [0 1] /N 1 /C0 [0 0 0 0] /C1 [1 1 1 1] >>]",
      );
    }
  }

  get space(): string {
    return this.ink
      ? this.profile
        ? `[/ICCBased ${this.profile} 0 R]`
        : "/DeviceCMYK"
      : "/DeviceRGB";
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

  colour(colour: Rgba, stroke: boolean): string {
    const values = this.components(colour).map(n).join(" ");
    if (!this.ink) return `${values} ${stroke ? "RG" : "rg"}`;
    if (this.profile) return `/CSK ${stroke ? "CS" : "cs"} ${values} ${stroke ? "SCN" : "scn"}`;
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

  form(content: string, box: string, extra = ""): { name: string; id: number } {
    const id = this.pdf.stream(
      `/Type /XObject /Subtype /Form /BBox [${box}] /Resources ${this.resources} 0 R ${extra}`,
      content,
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
    if (!this.ink && jpeg) {
      this.pdf.stream(`${size} /ColorSpace /DeviceRGB /Filter /DCTDecode${mask}`, jpeg, id);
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

  private font(key: string): UsedFont {
    let used = this.fonts.get(key);
    if (!used) {
      const program = this.programs.get(key);
      if (!program) throw new Error(`The font "${key}" was not prepared.`);
      used = { name: `F${this.fonts.size}`, id: this.pdf.reserve(), program, map: new Map() };
      this.fonts.set(key, used);
    }
    return used;
  }

  private shading(paint: Exclude<Paint, { type: "solid" }>, grey: boolean): string {
    const stops = paint.stops.length ? paint.stops : [];
    const value = (s: Stop) => (grey ? n(s.colour.a) : this.components(s.colour).map(n).join(" "));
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
    const id = this.pdf.add(
      `<< /ShadingType ${paint.type === "linear" ? 2 : 3} /ColorSpace ${grey ? "/DeviceGray" : this.space} /Coords [${coords.map(n).join(" ")}] /Function ${fn} /Extend [true true] >>`,
    );
    const name = `S${this.shadings.length}`;
    this.shadings.push(`/${name} ${id} 0 R`);
    return name;
  }

  draw(items: readonly Item[]): string {
    return items.map((item) => this.one(item)).join("\n");
  }

  private one(item: Item): string {
    if (item.type === "group") {
      const inner = [
        ...(item.clip ? [pathData(item.clip.path), item.clip.evenOdd ? "W* n" : "W n"] : []),
        this.draw(item.items),
      ].join("\n");
      const matrix = item.matrix ? `${item.matrix.map(n).join(" ")} cm\n` : "";
      const opacity = item.opacity ?? 1;
      const blend = item.blend ? BLENDS[item.blend] : undefined;
      if (opacity >= 1 && !blend) return `q\n${matrix}${inner}\nQ`;
      // The group is drawn by itself first, then laid down as one.
      const form = this.form(
        inner,
        "-100000 -100000 200000 200000",
        "/Group << /S /Transparency >>",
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
    return this.shape(item);
  }

  private shape(item: Extract<Item, { type: "path" }>): string {
    const out: string[] = [];
    const data = pathData(item.path);
    const even = item.evenOdd ? "*" : "";
    const fill = item.fill;
    if (fill?.type === "solid" && fill.colour.a > 0) {
      out.push("q");
      if (fill.colour.a < 1) out.push(this.state(`/ca ${n(fill.colour.a)}`));
      out.push(this.colour(fill.colour, false), data, `f${even}`, "Q");
    } else if (fill && fill.type !== "solid" && fill.stops.length) {
      const matrix: Matrix | undefined = fill.matrix;
      const cm = matrix ? `${matrix.map(n).join(" ")} cm` : "";
      out.push("q", data, `W${even} n`);
      const alphas = fill.stops.map((s) => s.colour.a);
      if (alphas.some((a) => a < 1)) {
        // Uneven transparency is a second, grey shading used as a mask.
        const mask = this.form(
          [cm, `/${this.shading(fill, true)} sh`].filter(Boolean).join("\n"),
          "-100000 -100000 200000 200000",
          "/Group << /S /Transparency /CS /DeviceGray >>",
        );
        out.push(this.state(`/SMask << /S /Luminosity /G ${mask.id} 0 R >>`));
      }
      out.push(cm, `/${this.shading(fill, false)} sh`, "Q");
    }
    const stroke = item.stroke;
    if (stroke && stroke.colour.a > 0 && stroke.width > 0) {
      out.push("q");
      if (stroke.colour.a < 1) out.push(this.state(`/CA ${n(stroke.colour.a)}`));
      out.push(
        this.colour(stroke.colour, true),
        `${n(stroke.width)} w ${stroke.cap ?? 0} J ${stroke.join ?? 0} j ${n(stroke.miter ?? 4)} M`,
      );
      if (stroke.dash?.length) {
        out.push(`[${stroke.dash.map(n).join(" ")}] ${n(stroke.dashOffset ?? 0)} d`);
      }
      out.push(data, "S", "Q");
    }
    return out.filter(Boolean).join("\n");
  }

  private text(item: Extract<Item, { type: "text" }>): string {
    if (!item.glyphs.length || item.colour.a <= 0) return "";
    const font = this.font(item.font);
    const { unitsPerEm, glyphs } = font.program;
    const out = ["q"];
    const overprint = this.ink?.overprintBlack && isBlack(item.colour);
    if (overprint) {
      // Black text lies on top of what is below it, so no white edge shows if the plates move.
      out.push(this.state("/OP true /op true /OPM 1"));
      out.push(this.profile ? "/CSK cs 0 0 0 1 scn" : "0 0 0 1 k");
    } else out.push(this.colour(item.colour, false));
    if (item.colour.a < 1) out.push(this.state(`/ca ${n(item.colour.a)}`));
    out.push("BT", `/${font.name} ${n(item.size)} Tf`);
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
    for (const glyph of item.glyphs) {
      const shape = glyphs.get(glyph.id);
      if (!shape) continue;
      if (!shape.unicode) {
        const s = item.size / unitsPerEm;
        if (shape.path.length) {
          const matrix = [s, 0, (item.skew ?? 0) * s, -s, glyph.x, glyph.y].map((v) =>
            Number(v.toFixed(6)),
          );
          marks.push(`q ${matrix.join(" ")} cm`, pathData(shape.path), "f", "Q");
        }
        continue;
      }
      let id = font.map.get(glyph.id);
      if (id === undefined) {
        id = font.map.size + 1;
        font.map.set(glyph.id, id);
      }
      // Glyphs on one line are written together, moved by the difference to where they lie.
      const move = line === glyph.y ? ((pen - glyph.x) / item.size) * 1000 : Number.NaN;
      if (!Number.isFinite(move) || Math.abs(move) > 5000) {
        flush();
        out.push(`1 0 ${n(item.skew ?? 0)} -1 ${n(glyph.x)} ${n(glyph.y)} Tm`);
        line = glyph.y;
      } else if (Math.abs(move) > 0.05) run += `${n(move)} `;
      run += `<${id.toString(16).padStart(4, "0")}>`;
      const width = Math.round((shape.advance * 1000) / unitsPerEm);
      pen = glyph.x + (width / 1000) * item.size;
    }
    flush();
    out.push("ET", ...marks, "Q");
    return out.join("\n");
  }

  /** Writes the fonts, which are complete only once every page is drawn. */
  finish(): void {
    const { pdf } = this;
    for (const font of this.fonts.values()) {
      const { program, map } = font;
      const used = [...map.keys()].map((id) => program.glyphs.get(id)!);
      const tag = `RN${font.name.slice(1).padStart(4, "0")}`.replace(/\d/g, (d) =>
        String.fromCharCode(65 + Number(d)),
      );
      const name = `${tag}+${program.name.replace(/[^A-Za-z0-9-]/g, "") || "Font"}`;
      const file = pdf.stream(
        "/Subtype /CIDFontType0C",
        writeCff(name, program.unitsPerEm, [{ advance: 0, path: [] }, ...used]),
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
      ...(this.profile ? [`/CSK [/ICCBased ${this.profile} 0 R]`] : []),
      ...(this.registration ? [`/CSALL ${this.registration} 0 R`] : []),
    ];
    pdf.set(
      this.resources,
      `<< /Font ${list([...this.fonts.values()].map((f) => `/${f.name} ${f.id} 0 R`))} /XObject ${list(this.xobjects)} /ExtGState ${list([...this.states.values()].map((s) => `/${s.name} ${s.id} 0 R`))} /Shading ${list(this.shadings)}${spaces.length ? ` /ColorSpace ${list(spaces)}` : ""} >>`,
    );
  }
}
