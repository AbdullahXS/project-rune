/** Writes the archive as a stream: stored entries only, names given by the caller, no dates. */

import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { crc32 } from "node:zlib";

function record(...fields) {
  const out = Buffer.alloc(fields.reduce((n, [size]) => n + size, 0));
  let at = 0;
  for (const [size, value] of fields) at = out.writeUIntLE(value, at, size);
  return out;
}

/** `entries`: `{ name, path, size }` or `{ name, data }`. Packs stay far below what needs zip64. */
export async function writeArchive(to, entries) {
  const out = createWriteStream(to);
  let offset = 0;
  const write = async (piece) => {
    offset += piece.length;
    if (!out.write(piece)) await once(out, "drain");
  };
  const directory = [];
  for (const { name, path, data } of entries) {
    // The checksum comes before the content, so a file is read twice instead of being held.
    let crc = 0;
    let size = 0;
    const pieces = () => (data ? [data] : createReadStream(path, { highWaterMark: 1 << 20 }));
    for await (const piece of pieces()) {
      crc = crc32(piece, crc);
      size += piece.length;
    }
    const title = Buffer.from(name);
    const shared = [
      [2, 20],
      [2, 0x0800],
      [2, 0],
      [2, 0],
      [2, 0x21],
      [4, crc],
      [4, size],
      [4, size],
      [2, title.length],
      [2, 0],
    ];
    directory.push(
      record([4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]),
      title,
    );
    await write(record([4, 0x04034b50], ...shared));
    await write(title);
    for await (const piece of pieces()) await write(piece);
  }
  const start = offset;
  for (const piece of directory) await write(piece);
  const count = entries.length;
  await write(
    record(
      [4, 0x06054b50],
      [2, 0],
      [2, 0],
      [2, count],
      [2, count],
      [4, offset - start],
      [4, start],
      [2, 0],
    ),
  );
  out.end();
  await once(out, "finish");
  if (offset > 2 ** 32 - 2) throw new Error("The pack is too large");
}
