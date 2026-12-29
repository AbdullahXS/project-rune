/** The smallest PDF files that show one thing each, written by hand. */
export type Obj = string | { dict: string; stream: string | Uint8Array };

const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);

/** Objects are numbered from 1; the first has to be the catalogue. */
export function pdfOf(objects: readonly Obj[], trailer = ""): Uint8Array {
  const parts: Uint8Array[] = [bytes("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")];
  const places: number[] = [];
  let at = parts[0]?.length ?? 0;
  const add = (b: Uint8Array) => {
    parts.push(b);
    at += b.length;
  };
  objects.forEach((o, i) => {
    places.push(at);
    if (typeof o === "string") {
      add(bytes(`${i + 1} 0 obj\n${o}\nendobj\n`));
      return;
    }
    const data = typeof o.stream === "string" ? bytes(o.stream) : o.stream;
    add(bytes(`${i + 1} 0 obj\n<< ${o.dict} /Length ${data.length} >>\nstream\n`));
    add(data);
    add(bytes("\nendstream\nendobj\n"));
  });
  const xref = at;
  const table = places.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("");
  add(
    bytes(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R ${trailer} >>\nstartxref\n${xref}\n%%EOF\n`,
    ),
  );
  const out = new Uint8Array(at);
  let to = 0;
  for (const p of parts) {
    out.set(p, to);
    to += p.length;
  }
  return out;
}

/** One page of 300 by 200 points. `more` are objects from number 6 on. */
export const onePage = (
  content: string,
  resources = "",
  more: readonly Obj[] = [],
  page = "",
  root = "",
) =>
  pdfOf([
    `<< /Type /Catalog /Pages 2 0 R ${root} >>`,
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> ${resources} >> ${page} >>`,
    { dict: "", stream: content },
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ...more,
  ]);
