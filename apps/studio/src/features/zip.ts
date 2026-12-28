/**
 * Zip for project files of any size. Writing returns a Blob made of headers and the files
 * themselves, so nothing large is copied into memory; reading looks only at the parts asked for.
 * Zip64 is used where a size, an offset or the count needs it.
 */
import { deflateSync, inflateSync } from "fflate";
import { fileChunks } from "../platform/hash.ts";

const U32 = 0xffffffff;
const U16 = 0xffff;
/** A central directory beyond this is not one of ours. */
const MAX_DIRECTORY_BYTES = 8 * 1024 * 1024;

const TABLE = /* @__PURE__ */ Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/** CRC-32 carried from one piece to the next; start with 0. */
export function crc32(data: Uint8Array, previous = 0): number {
  let c = (previous ^ U32) >>> 0;
  for (let i = 0; i < data.length; i++) {
    c = (TABLE[(c ^ (data[i] as number)) & 255] as number) ^ (c >>> 8);
  }
  return (c ^ U32) >>> 0;
}

/** Little-endian fields in order; a number's size in bytes comes first. */
function record(...fields: [size: 2 | 4 | 8, value: number][]): Uint8Array {
  const out = new Uint8Array(fields.reduce((n, [size]) => n + size, 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else if (size === 4) view.setUint32(at, value, true);
    else view.setBigUint64(at, BigInt(value), true);
    at += size;
  }
  return out;
}

export interface ZipInput {
  name: string;
  data: Blob | Uint8Array;
  /** Deflate it: for text. Only for data already in memory. */
  compress?: boolean;
}

export async function writeZip(
  inputs: readonly ZipInput[],
  /** Values from which zip64 is used; lowered only by tests. */
  limits: { bytes: number; entries: number } = { bytes: U32, entries: U16 },
): Promise<Blob> {
  const parts: BlobPart[] = [];
  const directory: Uint8Array[] = [];
  const encoder = new TextEncoder();
  let offset = 0;
  const push = (part: Uint8Array | Blob) => {
    parts.push(part as BlobPart);
    offset += part instanceof Blob ? part.size : part.length;
  };
  for (const { name, data, compress } of inputs) {
    const path = encoder.encode(name);
    let body = data;
    let crc = 0;
    let size: number;
    if (data instanceof Blob) {
      size = data.size;
      for await (const piece of fileChunks(data)) crc = crc32(piece, crc);
    } else {
      size = data.length;
      crc = crc32(data);
      if (compress) body = deflateSync(data);
    }
    const stored = body instanceof Blob ? body.size : body.length;
    const method = body === data ? 0 : 8;
    const at = offset;
    const big = size >= limits.bytes || stored >= limits.bytes;
    const far = at >= limits.bytes;
    const localExtra = big ? record([2, 1], [2, 16], [8, size], [8, stored]) : new Uint8Array(0);
    const extraFields: [8, number][] = [];
    if (big) extraFields.push([8, size], [8, stored]);
    if (far) extraFields.push([8, at]);
    const centralExtra = extraFields.length
      ? record([2, 1], [2, extraFields.length * 8], ...extraFields)
      : new Uint8Array(0);
    const version = big || far ? 45 : 20;
    // UTF-8 names; the date is fixed at 1980-01-01 so the same project gives the same file.
    const shared: [2 | 4, number][] = [
      [2, version],
      [2, 0x0800],
      [2, method],
      [2, 0],
      [2, 0x21],
      [4, crc],
      [4, big ? U32 : stored],
      [4, big ? U32 : size],
      [2, path.length],
    ];
    push(record([4, 0x04034b50], ...shared, [2, localExtra.length]));
    push(path);
    push(localExtra);
    push(body);
    directory.push(
      record(
        [4, 0x02014b50],
        [2, version],
        ...shared,
        [2, centralExtra.length],
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, far ? U32 : at],
      ),
      path,
      centralExtra,
    );
  }
  const start = offset;
  for (const part of directory) push(part);
  const length = offset - start;
  const count = inputs.length;
  const zip64 = count >= limits.entries || start >= limits.bytes || length >= limits.bytes;
  if (zip64) {
    const end = offset;
    push(
      record(
        [4, 0x06064b50],
        [8, 44],
        [2, 45],
        [2, 45],
        [4, 0],
        [4, 0],
        [8, count],
        [8, count],
        [8, length],
        [8, start],
      ),
    );
    push(record([4, 0x07064b50], [4, 0], [8, end], [4, 1]));
  }
  push(
    record(
      [4, 0x06054b50],
      [2, 0],
      [2, 0],
      [2, zip64 ? U16 : count],
      [2, zip64 ? U16 : count],
      [4, zip64 ? U32 : length],
      [4, zip64 ? U32 : start],
      [2, 0],
    ),
  );
  return new Blob(parts, { type: "application/zip" });
}

export interface ZipEntry {
  name: string;
  /** Size once unpacked, as declared. */
  size: number;
  compressedSize: number;
  stored: boolean;
  offset: number;
}

export class ZipError extends Error {
  readonly reason: "invalid" | "too-many-entries";
  constructor(reason: ZipError["reason"] = "invalid") {
    super(reason);
    this.reason = reason;
  }
}

/** What reading needs of a file. A Blob has it, and so has a file behind the Windows app. */
export interface Sliced<Part> {
  readonly size: number;
  slice(from: number, to: number): Part;
  arrayBuffer(): Promise<ArrayBuffer>;
}

async function view(
  file: Sliced<Pick<Blob, "arrayBuffer">>,
  from: number,
  length: number,
): Promise<DataView> {
  if (from < 0 || length < 0 || from + length > file.size) throw new ZipError();
  return new DataView(await file.slice(from, from + length).arrayBuffer());
}

const big = (data: DataView, at: number) => {
  const value = data.getBigUint64(at, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipError();
  return Number(value);
};

export interface ZipReader<Part = Blob> {
  entries: ZipEntry[];
  /** The entry's content still packed, as a part of the file. */
  raw(entry: ZipEntry): Promise<Part>;
  /** Unpacked into memory, never beyond the declared size: check `size` first. */
  bytes(entry: ZipEntry): Promise<Uint8Array>;
}

/** Reads the directory only. Throws `ZipError` for anything malformed. */
export async function openZip<Part extends Sliced<Part> = Blob>(
  file: Part,
  maxEntries: number,
): Promise<ZipReader<Part>> {
  const tailLength = Math.min(file.size, 22 + U16 + 20);
  const tail = await view(file, file.size - tailLength, tailLength);
  let end = -1;
  for (let at = tailLength - 22; at >= 0; at--) {
    if (tail.getUint32(at, true) !== 0x06054b50) continue;
    if (at + 22 + tail.getUint16(at + 20, true) === tailLength) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new ZipError();
  let count = tail.getUint16(end + 10, true);
  let length = tail.getUint32(end + 12, true);
  let start = tail.getUint32(end + 16, true);
  let limit = file.size - tailLength + end;
  if (end >= 20 && tail.getUint32(end - 20, true) === 0x07064b50) {
    const at = big(tail, end - 12);
    const eocd = await view(file, at, 56);
    if (eocd.getUint32(0, true) !== 0x06064b50) throw new ZipError();
    count = big(eocd, 32);
    length = big(eocd, 40);
    start = big(eocd, 48);
    limit = at;
  }
  if (count > maxEntries) throw new ZipError("too-many-entries");
  if (length > MAX_DIRECTORY_BYTES || start + length > limit) throw new ZipError();
  const directory = await view(file, start, length);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > length || directory.getUint32(at, true) !== 0x02014b50) throw new ZipError();
    const flags = directory.getUint16(at + 8, true);
    const method = directory.getUint16(at + 10, true);
    let compressedSize = directory.getUint32(at + 20, true);
    let size = directory.getUint32(at + 24, true);
    const nameLength = directory.getUint16(at + 28, true);
    const extraLength = directory.getUint16(at + 30, true);
    const commentLength = directory.getUint16(at + 32, true);
    let offset = directory.getUint32(at + 42, true);
    const next = at + 46 + nameLength + extraLength + commentLength;
    if (next > length || flags & 1 || (method !== 0 && method !== 8)) throw new ZipError();
    const name = decoder.decode(
      new Uint8Array(directory.buffer, directory.byteOffset + at + 46, nameLength),
    );
    // Zip64 extra field: only the values that did not fit, in this order.
    let extra = at + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra + 4 <= extraEnd) {
      const id = directory.getUint16(extra, true);
      const size64 = directory.getUint16(extra + 2, true);
      let field = extra + 4;
      extra = field + size64;
      if (extra > extraEnd) throw new ZipError();
      if (id !== 1) continue;
      const take = () => {
        if (field + 8 > extra) throw new ZipError();
        field += 8;
        return big(directory, field - 8);
      };
      if (size === U32) size = take();
      if (compressedSize === U32) compressedSize = take();
      if (offset === U32) offset = take();
    }
    if (method === 0 && size !== compressedSize) throw new ZipError();
    entries.push({ name, size, compressedSize, stored: method === 0, offset });
    at = next;
  }

  const raw = async (entry: ZipEntry) => {
    const local = await view(file, entry.offset, 30);
    if (local.getUint32(0, true) !== 0x04034b50) throw new ZipError();
    const from = entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    if (from + entry.compressedSize > start) throw new ZipError();
    return file.slice(from, from + entry.compressedSize);
  };
  return {
    entries,
    raw,
    async bytes(entry) {
      // Deflate cannot grow data by more than this, so a larger claim is nonsense.
      if (entry.compressedSize > entry.size + entry.size / 1000 + 1024) throw new ZipError();
      const packed = new Uint8Array(await (await raw(entry)).arrayBuffer());
      if (entry.stored) return packed;
      // fflate cuts off silently at the end of `out`, so one spare byte shows a stream too long.
      const out = inflateSync(packed, { out: new Uint8Array(entry.size + 1) });
      if (out.length !== entry.size) throw new ZipError();
      return out;
    },
  };
}
