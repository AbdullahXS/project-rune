/**
 * PNG files with 16 bits a channel, which browsers read and write with 8. Rows go through one at a
 * time, so neither the file nor the picture is held twice.
 */
import { checkSize, Refusal } from "./editor.ts";
import {
  betweenFine,
  type ConvertFine,
  converterFine,
  isWide,
  type Profile,
  readProfile,
  type Space,
} from "./icc.ts";
import { fromPixels16, type Rect, type Surface, TILE, type Tile } from "./surface.ts";

const MARK = [137, 80, 78, 71, 13, 10, 26, 10];
const name = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** Whether these are the first bytes of such a file: 16 bits, not interlaced. */
export const isPng16 = (b: Uint8Array): boolean =>
  b.length > 28 && MARK.every((v, i) => b[i] === v) && b[24] === 16 && b[28] === 0;

interface Head {
  width: number;
  height: number;
  channels: number;
  /** Clear colour of files without opacity. */
  clear: number[] | null;
  profile: Profile | null;
  parts: [number, number][];
}

/** A stream that ends early or never ends must not stop everything. */
async function inflate(data: Blob, limit: number): Promise<Uint8Array> {
  const reader = data
    .stream()
    .pipeThrough(new DecompressionStream("deflate") as ReadableWritablePair<Uint8Array, Uint8Array>)
    .getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Refusal("This picture could not be read. It may be damaged.");
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function headOf(file: Blob): Promise<Head> {
  const damaged = () => new Refusal("This picture could not be read. It may be damaged.");
  const read = async (from: number, to: number) =>
    new Uint8Array(await file.slice(from, to).arrayBuffer());
  const first = await read(0, 33);
  if (!isPng16(first)) throw damaged();
  const v = new DataView(first.buffer);
  const [width, height] = [v.getUint32(16), v.getUint32(20)];
  checkSize(width, height);
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[first[25] as number];
  if (!channels) throw damaged();
  const out: Head = { width, height, channels, clear: null, profile: null, parts: [] };
  let at = 33;
  for (let count = 0; at + 12 <= file.size; count++) {
    if (count > 200_000) throw damaged();
    const start = await read(at, at + 8);
    const length = new DataView(start.buffer).getUint32(0);
    const kind = name(start, 4);
    const from = at + 8;
    if (length > file.size - from) throw damaged();
    if (kind === "IDAT") out.parts.push([from, from + length]);
    else if (kind === "IEND") break;
    else if (kind === "tRNS" && length >= 2 && length <= 6) {
      const d = new DataView((await read(from, from + length)).buffer);
      out.clear = Array.from({ length: length >> 1 }, (_, i) => d.getUint16(i * 2));
    } else if (kind === "iCCP" && length < 4_000_000) {
      const data = await read(from, from + length);
      const end = data.indexOf(0);
      if (end > 0 && end < 80 && data[end + 1] === 0) {
        try {
          const packed = new Blob([data.subarray(end + 2) as BlobPart]);
          out.profile = readProfile(await inflate(packed, 8_000_000));
        } catch {
          // Without it the numbers are taken for sRGB, as a browser would.
        }
      }
    }
    at = from + length + 4;
  }
  if (out.parts.length === 0) throw damaged();
  return out;
}

/** `space`: what the numbers are to mean. "keep": Display P3 where the file has such colours. */
export async function readPng16(
  file: Blob,
  wanted: Space | "keep" = "keep",
): Promise<{ surface: Surface; width: number; height: number; space: Space }> {
  const head = await headOf(file);
  const { width, height, channels, clear, profile } = head;
  const space = wanted !== "keep" ? wanted : profile && isWide(profile) ? "display-p3" : "srgb";
  const convert: ConvertFine | null = profile
    ? converterFine(profile, space)
    : betweenFine("srgb", space);
  const wide = channels * 2;
  const line = width * wide;
  const packed = new Blob(head.parts.map(([from, to]) => file.slice(from, to)));
  const reader = packed
    .stream()
    .pipeThrough(new DecompressionStream("deflate") as ReadableWritablePair<Uint8Array, Uint8Array>)
    .getReader();
  let before = new Uint8Array(line);
  let now = new Uint8Array(line);
  let row = 0;
  /** How much of the line under way is there; -1: its filter comes first. */
  let have = -1;
  let filter = 0;
  const band = new Uint16Array(width * TILE * 4);
  const tiles = new Map<number, Tile>();
  const grey = channels < 3;
  const opaque = channels === 1 || channels === 3;
  const finish = () => {
    for (let i = 0; i < line; i++) {
      const left = i >= wide ? (now[i - wide] as number) : 0;
      const up = before[i] as number;
      if (filter === 1) now[i] = (now[i] as number) + left;
      else if (filter === 2) now[i] = (now[i] as number) + up;
      else if (filter === 3) now[i] = (now[i] as number) + ((left + up) >> 1);
      else if (filter === 4) {
        const corner = i >= wide ? (before[i - wide] as number) : 0;
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        now[i] = (now[i] as number) + (a <= b && a <= c ? left : b <= c ? up : corner);
      }
    }
    const value = (i: number) => ((now[i] as number) << 8) | (now[i + 1] as number);
    let o = (row % TILE) * width * 4;
    for (let x = 0, i = 0; x < width; x++, i += wide, o += 4) {
      const r = value(i);
      const g = grey ? r : value(i + 2);
      const b = grey ? r : value(i + 4);
      band[o] = r;
      band[o + 1] = g;
      band[o + 2] = b;
      const isClear =
        clear && opaque && r === clear[0] && (grey || (g === clear[1] && b === clear[2]));
      band[o + 3] = isClear ? 0 : opaque ? 65535 : value(i + wide - 2);
    }
    [before, now] = [now, before];
    row++;
    if (row % TILE === 0 || row === height) {
      const rows = ((row - 1) % TILE) + 1;
      const px = band.subarray(0, width * rows * 4);
      convert?.(px);
      const rect = { x: 0, y: row - rows, width, height: rows };
      for (const [key, tile] of fromPixels16(px, rect).tiles) tiles.set(key, tile);
    }
  };
  try {
    while (row < height) {
      const { done, value } = await reader.read();
      if (done) break;
      let at = 0;
      while (at < value.length && row < height) {
        if (have < 0) {
          filter = value[at++] as number;
          if (filter > 4) throw new Error("No such filter");
          have = 0;
          continue;
        }
        const some = Math.min(line - have, value.length - at);
        now.set(value.subarray(at, at + some), have);
        at += some;
        have += some;
        if (have === line) {
          finish();
          have = -1;
        }
      }
    }
  } catch {
    throw new Refusal("This picture could not be read. It may be damaged.");
  } finally {
    reader.cancel().catch(() => {});
  }
  if (row < height) throw new Refusal("This picture could not be read. It may be damaged.");
  return { surface: { channels: 4, fill: 0, tiles }, width, height, space };
}

// ── writing ──────────────────────────────────────────────────────────────────
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(kind: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  const v = new DataView(out.buffer);
  v.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = kind.charCodeAt(i);
  out.set(data, 8);
  let c = 0xffffffff;
  for (let i = 4; i < data.length + 8; i++)
    c = (CRC[(c ^ (out[i] as number)) & 255] as number) ^ (c >>> 8);
  v.setUint32(data.length + 8, ~c >>> 0);
  return out;
}

/** `read` gives RGBA rows of 16 bits; `icc` says what they mean, absent: sRGB. */
export async function writePng16(
  width: number,
  height: number,
  read: (rect: Rect) => Uint16Array,
  icc?: Uint8Array,
  progress: (share: number) => void = () => {},
): Promise<Blob> {
  const parts: Uint8Array[] = [];
  const head = new Uint8Array(13);
  const v = new DataView(head.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  head.set([16, 6, 0, 0, 0], 8);
  parts.push(Uint8Array.from(MARK), chunk("IHDR", head));
  const pack = () =>
    new CompressionStream("deflate") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>;
  if (icc) {
    const small = new Uint8Array(
      await new Response(
        new Blob([icc as BlobPart]).stream().pipeThrough(pack()) as BodyInit,
      ).arrayBuffer(),
    );
    const label = Uint8Array.from("Display P3\0\0", (c) => c.charCodeAt(0));
    const data = new Uint8Array(label.length + small.length);
    data.set(label);
    data.set(small, label.length);
    parts.push(chunk("iCCP", data));
  } else parts.push(chunk("sRGB", Uint8Array.of(0)));

  const line = width * 8;
  let before = new Uint8Array(line);
  let y = 0;
  const rows = new ReadableStream<Uint8Array>({
    pull(to) {
      if (y >= height) {
        to.close();
        return;
      }
      const many = Math.min(TILE, height - y);
      const px = read({ x: 0, y, width, height: many });
      const out = new Uint8Array((line + 1) * many);
      for (let r = 0, o = 0; r < many; r++) {
        const raw = new Uint8Array(line);
        for (let i = 0; i < width * 4; i++) {
          const value = px[r * width * 4 + i] as number;
          raw[i * 2] = value >> 8;
          raw[i * 2 + 1] = value & 255;
        }
        // The step from the row above packs photographs well and is quick to work out.
        out[o++] = 2;
        for (let i = 0; i < line; i++) out[o++] = (raw[i] as number) - (before[i] as number);
        before = raw;
      }
      y += many;
      progress(y / height);
      to.enqueue(out);
    },
  });
  const reader = rows.pipeThrough(pack()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(chunk("IDAT", value));
  }
  parts.push(chunk("IEND", new Uint8Array()));
  return new Blob(parts as BlobPart[], { type: "image/png" });
}
