/**
 * PDF from page pictures: each page looks exactly like the canvas, its words lie invisibly on top so
 * they can be searched, copied and read aloud, and its links work. Only the file format lives here.
 */
import { zlibSync } from "fflate";

/** A word where it was drawn, in page pixels. `y` is its top. */
export interface PdfWord {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfLink {
  x: number;
  y: number;
  width: number;
  height: number;
  /** A web address, or the index of another page in the file. */
  to: string | number;
}

export interface PdfPage {
  /** Size in CSS pixels. */
  width: number;
  height: number;
  image: { jpeg: Uint8Array; width: number; height: number };
  words: readonly PdfWord[];
  links: readonly PdfLink[];
}

/** CSS pixels (96 per inch) to PDF points (72 per inch). */
const PT = 0.75;
/** Readers stop at 200 inches; larger pages declare a larger unit instead. */
const MAX_POINTS = 14_400;

const encoder = new TextEncoder();
const n = (value: number) => String(Number(value.toFixed(3)));
const hex4 = (value: number) => value.toString(16).padStart(4, "0");
const utf16 = (text: string) =>
  Array.from({ length: text.length }, (_, i) => hex4(text.charCodeAt(i)));
/** Every string is written as hex, so no character in a design can end it early. */
const pdfText = (text: string) => `<feff${utf16(text).join("")}>`;
const pdfAscii = (text: string) =>
  `<${Array.from(encoder.encode(text), (b) => b.toString(16).padStart(2, "0")).join("")}>`;

/** Numbers every character used, which is all a font without shapes needs. */
class Characters {
  private readonly ids = new Map<string, number>();
  encode(text: string): { hex: string; count: number } {
    let hex = "";
    let count = 0;
    for (const char of text) {
      let id = this.ids.get(char);
      if (id === undefined) {
        id = this.ids.size + 1;
        if (id > 0xffff) continue;
        this.ids.set(char, id);
      }
      hex += hex4(id);
      count++;
    }
    return { hex, count };
  }
  /** The table a reader uses to turn the numbers back into text. */
  toUnicode(): string {
    const rows = [...this.ids].map(([char, id]) => `<${hex4(id)}> <${utf16(char).join("")}>`);
    const blocks: string[] = [];
    for (let i = 0; i < rows.length; i += 100) {
      const part = rows.slice(i, i + 100);
      blocks.push(`${part.length} beginbfchar\n${part.join("\n")}\nendbfchar`);
    }
    return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <ffff>
endcodespacerange
${blocks.join("\n")}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
  }
}

export function writePdf(pages: readonly PdfPage[], title: string): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string, stream?: Uint8Array) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
    if (stream) {
      push(`<< ${body} /Length ${stream.length} >>\nstream\n`);
      push(stream);
      push("\nendstream");
    } else push(body);
    push("\nendobj\n");
  };
  const packed = (id: number, text: string) =>
    object(id, "/Filter /FlateDecode", zlibSync(encoder.encode(text)));

  const [CATALOG, TREE, INFO, FONT, CID_FONT, DESCRIPTOR, TO_UNICODE] = [1, 2, 3, 4, 5, 6, 7];
  // Three objects for each page (page, content, picture), then one for each link.
  const pageId = (index: number) => 8 + index * 3;
  let next = 8 + pages.length * 3;
  const characters = new Characters();

  // The second line tells tools that copy files that this one is binary.
  push("%PDF-1.7\n");
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(
    CATALOG!,
    `<< /Type /Catalog /Pages ${TREE} 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`,
  );
  object(
    TREE!,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] >>`,
  );
  object(INFO!, `<< /Title ${pdfText(title)} /Producer (Rune) >>`);

  pages.forEach((page, index) => {
    const id = pageId(index);
    const unit = Math.max(1, (Math.max(page.width, page.height) * PT) / MAX_POINTS);
    const k = PT / unit;
    const width = page.width * k;
    const height = page.height * k;

    const words = page.words.flatMap((word) => {
      const { hex, count } = characters.encode(word.text);
      if (!count || word.width <= 0 || word.height <= 0) return [];
      // Every character is half as wide as the text is high; stretched to fill the drawn word.
      const size = word.height * k * 0.8;
      const stretch = ((word.width * k) / (count * size * 0.5)) * 100;
      const space = characters.encode(" ").hex;
      const y = height - (word.y + word.height * 0.8) * k;
      return `/F ${n(size)} Tf ${n(stretch)} Tz 1 0 0 1 ${n(word.x * k)} ${n(y)} Tm <${hex}${space}> Tj`;
    });
    const content = [`q ${n(width)} 0 0 ${n(height)} 0 0 cm /I Do Q`];
    if (words.length) content.push("BT 3 Tr", ...words, "ET");

    const notes = page.links.map((link) => {
      const note = next++;
      const rect = [
        link.x,
        page.height - link.y - link.height,
        link.x + link.width,
        page.height - link.y,
      ];
      const action =
        typeof link.to === "number"
          ? `/Dest [${pageId(link.to)} 0 R /Fit]`
          : `/A << /S /URI /URI ${pdfAscii(link.to)} >>`;
      object(
        note,
        `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${rect.map((v) => n(v * k)).join(" ")}] ${action} >>`,
      );
      return `${note} 0 R`;
    });

    object(
      id,
      `<< /Type /Page /Parent ${TREE} 0 R /MediaBox [0 0 ${n(width)} ${n(height)}]${unit > 1 ? ` /UserUnit ${n(unit)}` : ""} /Resources << /XObject << /I ${id + 2} 0 R >> /Font << /F ${FONT} 0 R >> >> /Contents ${id + 1} 0 R${notes.length ? ` /Annots [${notes.join(" ")}]` : ""} >>`,
    );
    packed(id + 1, content.join("\n"));
    object(
      id + 2,
      `/Type /XObject /Subtype /Image /Width ${page.image.width} /Height ${page.image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,
      page.image.jpeg,
    );
  });

  object(
    FONT!,
    `<< /Type /Font /Subtype /Type0 /BaseFont /RuneText /Encoding /Identity-H /DescendantFonts [${CID_FONT} 0 R] /ToUnicode ${TO_UNICODE} 0 R >>`,
  );
  object(
    CID_FONT!,
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /RuneText /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${DESCRIPTOR} 0 R /DW 500 /CIDToGIDMap /Identity >>`,
  );
  object(
    DESCRIPTOR!,
    "<< /Type /FontDescriptor /FontName /RuneText /Flags 4 /FontBBox [0 -200 500 800] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 >>",
  );
  packed(TO_UNICODE!, characters.toUnicode());

  const start = length;
  const rows = Array.from(
    { length: next - 1 },
    (_, i) => `${String(offsets[i + 1]).padStart(10, "0")} 00000 n \n`,
  );
  push(`xref\n0 ${next}\n0000000000 65535 f \n${rows.join("")}`);
  push(
    `trailer\n<< /Size ${next} /Root ${CATALOG} 0 R /Info ${INFO} 0 R >>\nstartxref\n${start}\n%%EOF\n`,
  );

  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
