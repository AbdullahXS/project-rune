/** The objects of a PDF file and its table of where they are. */
import { zlibSync } from "fflate";

const encoder = new TextEncoder();

export const n = (value: number) => {
  const r = Math.round(value * 10000) / 10000;
  return Object.is(r, -0) || !Number.isFinite(r) ? "0" : String(r);
};

const hex4 = (value: number) => value.toString(16).padStart(4, "0");
export const utf16 = (text: string) =>
  Array.from({ length: text.length }, (_, i) => hex4(text.charCodeAt(i))).join("");
/** Every string is written as hex, so no character in a design can end it early. */
export const pdfText = (text: string) => `<feff${utf16(text)}>`;
export const pdfAscii = (text: string) =>
  `<${Array.from(encoder.encode(text), (b) => b.toString(16).padStart(2, "0")).join("")}>`;

export class PdfWriter {
  private readonly bodies: (Uint8Array[] | undefined)[] = [undefined];

  reserve(): number {
    return this.bodies.push(undefined) - 1;
  }

  set(id: number, body: string): number {
    this.bodies[id] = [encoder.encode(body)];
    return id;
  }

  add(body: string): number {
    return this.set(this.reserve(), body);
  }

  /** A stream, deflated unless it already carries a filter of its own. */
  stream(dict: string, data: Uint8Array | string, id = this.reserve()): number {
    const raw = typeof data === "string" ? encoder.encode(data) : data;
    const own = dict.includes("/Filter");
    const bytes = own ? raw : zlibSync(raw, { level: 6 });
    this.bodies[id] = [
      encoder.encode(
        `<< ${dict}${own ? "" : " /Filter /FlateDecode"} /Length ${bytes.length} >>\nstream\n`,
      ),
      bytes,
      encoder.encode("\nendstream"),
    ];
    return id;
  }

  finish(root: number, info: number | null): Uint8Array {
    const parts: Uint8Array[] = [];
    let length = 0;
    const push = (chunk: string | Uint8Array) => {
      const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
      parts.push(bytes);
      length += bytes.length;
    };
    push("%PDF-1.7\n");
    // The second line tells tools that copy files that this one is binary.
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets: number[] = [];
    for (let id = 1; id < this.bodies.length; id++) {
      const body = this.bodies[id];
      if (!body) throw new Error(`PDF object ${id} was never written.`);
      offsets[id] = length;
      push(`${id} 0 obj\n`);
      for (const part of body) push(part);
      push("\nendobj\n");
    }
    const start = length;
    const size = this.bodies.length;
    push(`xref\n0 ${size}\n0000000000 65535 f \n`);
    for (let id = 1; id < size; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
    push(
      `trailer\n<< /Size ${size} /Root ${root} 0 R${info ? ` /Info ${info} 0 R` : ""} >>\nstartxref\n${start}\n%%EOF\n`,
    );
    const out = new Uint8Array(length);
    let at = 0;
    for (const part of parts) {
      out.set(part, at);
      at += part.length;
    }
    return out;
  }
}
