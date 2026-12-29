/** Which files are opened as designs. Goes by what is in them, and by the name only where that is all. */
export type DesignKind = "svg" | "psd" | "pdf";

export const DESIGN_ACCEPT = [".svg", ".svgz", ".psd", ".psb", ".pdf", ".ai"];

const latin = (bytes: Uint8Array) => {
  let out = "";
  for (const b of bytes) if (b !== 0) out += String.fromCharCode(b);
  return out;
};

/** The first bytes. A folder, or a file that is gone, has none. */
export async function firstBytes(file: File, many: number): Promise<Uint8Array> {
  try {
    return new Uint8Array(await file.slice(0, many).arrayBuffer());
  } catch {
    return new Uint8Array();
  }
}

/** Null: not one of these. A reason: one of them, but not in a form that can be read. */
export async function designKind(file: File): Promise<DesignKind | { reason: string } | null> {
  const head = latin(await firstBytes(file, 4096));
  const ends = (end: string) => file.name.toLowerCase().endsWith(end);
  if (head.startsWith("8BPS")) return "psd";
  if (head.slice(0, 1024).includes("%PDF-")) return "pdf";
  if (/<svg[\s>]/i.test(head) || ends(".svg") || ends(".svgz")) return "svg";
  if (ends(".ai")) {
    return {
      reason:
        "It has no PDF inside. In Illustrator, save it again with “Create PDF Compatible File”.",
    };
  }
  if (ends(".psd") || ends(".psb")) return { reason: "It is not a Photoshop file inside." };
  if (ends(".pdf")) return { reason: "It is not a PDF inside." };
  return null;
}

const UNPACKED = 24 * 1024 * 1024;
/** Unpacks an `.svgz`, up to the largest SVG there is room for. */
export async function unpacked(file: Blob): Promise<Blob> {
  const [a, b] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (a !== 0x1f || b !== 0x8b) return file;
  const reader = file.stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > UNPACKED) {
      await reader.cancel();
      throw new RangeError("Larger than 24 MB when unpacked");
    }
    parts.push(value as Uint8Array<ArrayBuffer>);
  }
  return new Blob(parts);
}
