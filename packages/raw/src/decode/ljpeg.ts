/** Lossless JPEG (ITU T.81, process 14), the packing of DNG, CR2 and newer ARW files. */
import { damaged, MAX_PIXELS, RawError } from "../bytes.ts";
import { Bits, Huffman } from "./bits.ts";

export interface JpegHead {
  width: number;
  height: number;
  /** Samples of one position. */
  parts: number;
  bits: number;
  /** Canon's reduced sizes store colour at half width or height. */
  reduced: boolean;
}

interface Open extends JpegHead {
  tables: Huffman[];
  predictor: number;
  shift: number;
  restart: number;
  /** Where the packed data begins. */
  at: number;
}

function open(b: Uint8Array, from: number, to: number): Open {
  const end = Math.min(to, b.length);
  if (from + 4 > end || b[from] !== 0xff || b[from + 1] !== 0xd8) throw damaged();
  const known: (Huffman | undefined)[] = [];
  let head: JpegHead | null = null;
  const ids: number[] = [];
  let restart = 0;
  for (let at = from + 2; at + 4 <= end; ) {
    if (b[at] !== 0xff) throw damaged();
    const mark = b[at + 1]!;
    if (mark === 0xff) {
      at++;
      continue;
    }
    const size = (b[at + 2]! << 8) | b[at + 3]!;
    const p = at + 4;
    if (size < 2 || at + 2 + size > end) throw damaged();
    if (mark === 0xc3) {
      const parts = b[p + 5]!;
      if (size < 8 + parts * 3 || parts < 1 || parts > 4) throw damaged();
      head = {
        bits: b[p]!,
        height: (b[p + 1]! << 8) | b[p + 2]!,
        width: (b[p + 3]! << 8) | b[p + 4]!,
        parts,
        reduced: false,
      };
      if (head.bits < 2 || head.bits > 16 || !head.width || !head.height) throw damaged();
      if (head.width * head.height * parts > MAX_PIXELS) throw damaged();
      for (let i = 0; i < parts; i++) {
        ids.push(b[p + 6 + i * 3]!);
        if (b[p + 7 + i * 3] !== 0x11) head.reduced = true;
      }
    } else if (mark === 0xc4) {
      for (let q = p; q < at + 2 + size; ) {
        if (q + 17 > end) throw damaged();
        const id = b[q]! & 15;
        const counts = b.subarray(q + 1, q + 17);
        const total = counts.reduce((a, v) => a + v, 0);
        if (total > 256 || q + 17 + total > end) throw damaged();
        known[id] = new Huffman(counts, b.subarray(q + 17, q + 17 + total));
        q += 17 + total;
      }
    } else if (mark === 0xdd) restart = (b[p]! << 8) | b[p + 1]!;
    else if (mark === 0xda) {
      if (!head || b[p] !== head.parts) throw damaged();
      const tables: Huffman[] = [];
      for (let i = 0; i < head.parts; i++) {
        const which = ids.indexOf(b[p + 1 + i * 2]!);
        const table = known[b[p + 2 + i * 2]! >> 4];
        if (which !== i || !table) throw damaged();
        tables.push(table);
      }
      const q = p + 1 + head.parts * 2;
      return {
        ...head,
        tables,
        restart,
        predictor: b[q]!,
        shift: b[q + 2]! & 15,
        at: at + 2 + size,
      };
    } else if (mark >= 0xc0 && mark <= 0xcf) {
      throw new RawError("This RAW file is packed with loss, in a way Rune cannot read.");
    }
    at += 2 + size;
  }
  throw damaged();
}

export function jpegHead(b: Uint8Array, from: number, to: number): JpegHead {
  const { width, height, parts, bits, reduced } = open(b, from, to);
  return { width, height, parts, bits, reduced };
}

/**
 * Unpacks line by line into one buffer that is used again, `width * parts` samples a line. `false`
 * from `line` ends it early. Returns whether all of the data was there.
 */
export function readJpeg(
  b: Uint8Array,
  from: number,
  to: number,
  line: (y: number, samples: Uint16Array) => void,
): boolean {
  const j = open(b, from, to);
  const { width, height, parts, tables, predictor, shift, restart } = j;
  if (j.reduced) throw new RawError("Reduced-size RAW (sRAW, mRAW) cannot be read. Use full RAW.");
  if (predictor < 1 || predictor > 7) throw damaged();
  const n = width * parts;
  let now = new Uint16Array(n);
  let above = new Uint16Array(n);
  const end = Math.min(to, b.length);
  const bits = new Bits(b, j.at, end, true);
  const start = 1 << (j.bits - shift - 1);
  const out = shift ? new Uint16Array(n) : null;
  let first = true;
  let complete = true;
  let left = restart;
  // Every file seen starts anew at the beginning of a line, if at all.
  if (restart % width) throw damaged();
  for (let y = 0; y < height; y++) {
    if (restart && y > 0 && left === 0) {
      let p = bits.at;
      while (p + 1 < end && !(b[p] === 0xff && b[p + 1]! >= 0xd0 && b[p + 1]! <= 0xd7)) p++;
      if (p + 1 >= end) return false;
      bits.restart(p + 2);
      first = true;
      left = restart;
    }
    for (let c = 0; c < parts; c++) {
      now[c] = (first ? start : above[c]!) + tables[c]!.difference(bits);
    }
    if (parts === 2 && predictor === 1) {
      const [t0, t1] = tables as [Huffman, Huffman];
      let a = now[0]!;
      let d = now[1]!;
      for (let i = 2; i < n; i += 2) {
        a = (a + t0.difference(bits)) & 0xffff;
        d = (d + t1.difference(bits)) & 0xffff;
        now[i] = a;
        now[i + 1] = d;
      }
    } else {
      const how = first ? 1 : predictor;
      for (let i = parts, c = 0; i < n; i++) {
        const a = now[i - parts]!;
        let p = a;
        if (how > 1) {
          const up = above[i]!;
          const corner = above[i - parts]!;
          if (how === 2) p = up;
          else if (how === 3) p = corner;
          else if (how === 4) p = a + up - corner;
          else if (how === 5) p = a + ((up - corner) >> 1);
          else if (how === 6) p = up + ((a - corner) >> 1);
          else p = (a + up) >> 1;
        }
        now[i] = p + tables[c]!.difference(bits);
        if (++c === parts) c = 0;
      }
    }
    if (out) for (let i = 0; i < n; i++) out[i] = now[i]! << shift;
    line(y, out ?? now);
    first = false;
    left -= width;
    if (bits.over) {
      complete = false;
      break;
    }
    [now, above] = [above, now];
  }
  return complete;
}
