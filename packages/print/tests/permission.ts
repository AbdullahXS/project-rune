/** For tests: a WOFF2 file whose maker allows something else than before. */
import { brotliCompressSync, brotliDecompressSync } from "node:zlib";

/** The numbers of the tables as WOFF2 writes them. */
const [OS2, GLYF, LOCA] = [6, 10, 11];

/** `fsType` 2 forbids any embedding, 0 allows all of it. */
export function withPermission(woff2: Uint8Array, fsType: number): Uint8Array {
  const file = Buffer.from(woff2);
  let at = 48;
  const size = () => {
    let v = 0;
    for (;;) {
      const byte = file[at++]!;
      v = v * 128 + (byte & 127);
      if (byte < 128) return v;
    }
  };
  let offset = 0;
  let place = -1;
  for (let i = file.readUInt16BE(12); i > 0; i--) {
    const flags = file[at++]!;
    const table = flags & 63;
    if (table === 63) at += 4;
    const whole = size();
    const version = flags >> 6;
    const changed = table === GLYF || table === LOCA ? version === 0 : version !== 0;
    const length = changed ? size() : whole;
    if (table === OS2) place = offset;
    offset += length;
  }
  if (place < 0) throw new Error("No OS/2 table");
  const packed = file.readUInt32BE(20);
  const tables = brotliDecompressSync(file.subarray(at, at + packed));
  tables.writeUInt16BE(fsType, place + 8);
  const again = brotliCompressSync(tables);
  const pad = Buffer.alloc((4 - ((at + again.length) % 4)) % 4);
  const out = Buffer.concat([file.subarray(0, at), again, pad]);
  out.writeUInt32BE(out.length, 8);
  out.writeUInt32BE(again.length, 20);
  // Extra notes and private data of the file are dropped.
  out.fill(0, 28, 48);
  return new Uint8Array(out);
}
