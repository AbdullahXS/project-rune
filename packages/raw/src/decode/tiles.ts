/** Pictures cut into strips or tiles, as TIFF describes them. */
import { damaged, MAX_PIXELS, RawError } from "../bytes.ts";
import type { Tags } from "../tiff.ts";
import { jpegHead, readJpeg } from "./ljpeg.ts";
import { lineBytes, plainLine } from "./plain.ts";

export interface Laid {
  width: number;
  height: number;
  planes: number;
  bits: number;
  /** What a stored number stands for. */
  table: Uint16Array | null;
}

/** Returns the samples, and whether all of them were there. */
export function readTiles(list: Tags, laid: Laid): { samples: Uint16Array; complete: boolean } {
  const { width, height, planes, bits, table } = laid;
  const { file } = list;
  const tiled = list.has(324);
  const tileW = tiled ? (list.num(322) ?? 0) : width;
  const tileH = tiled ? (list.num(323) ?? 0) : Math.min(list.num(278) ?? height, height);
  if (tileW < 1 || tileH < 1 || tileW * tileH * planes > MAX_PIXELS) throw damaged();
  const across = Math.ceil(width / tileW);
  const down = Math.ceil(height / tileH);
  const count = across * down;
  if (count > 65536) throw damaged();
  const at = list.all(tiled ? 324 : 273, count);
  const sizes = list.all(tiled ? 325 : 279, count);
  if (at.length < count) throw damaged();
  const packed = list.num(259) ?? 1;
  if (packed !== 1 && packed !== 7) {
    throw new RawError(
      packed === 34892 || packed === 52546
        ? "This DNG is packed with loss, which Rune cannot read. Convert it to a lossless DNG."
        : "This RAW file is packed in a way Rune cannot read.",
    );
  }
  const samples = new Uint16Array(width * height * planes);
  const stride = width * planes;
  const per = tileW * planes;
  let complete = true;

  /** Puts samples of a tile in place; what lies past the picture's edge is dropped. */
  const put = (tx: number, ty: number, row: number, from: number, line: Uint16Array): void => {
    const y = ty * tileH + row;
    if (y >= height) return;
    const x = tx * per + from;
    const n = Math.min(line.length, stride - x);
    if (n <= 0) return;
    const to = y * stride + x;
    if (table) {
      const last = table.length - 1;
      for (let i = 0; i < n; i++) samples[to + i] = table[Math.min(line[i]!, last)]!;
    } else samples.set(n === line.length ? line : line.subarray(0, n), to);
  };

  for (let i = 0; i < count; i++) {
    const tx = i % across;
    const ty = Math.floor(i / across);
    const start = at[i]!;
    const rows = tiled ? tileH : Math.min(tileH, height - ty * tileH);
    if (packed === 1) {
      const pitch = lineBytes(per, bits, bits === 16 ? "word" : "high");
      const line = new Uint16Array(per);
      for (let y = 0; y < rows; y++) {
        const from = start + y * pitch;
        if (from + pitch > file.length) {
          complete = false;
          break;
        }
        plainLine(file.data, from, per, bits, bits === 16 ? "word" : "high", file.little, line);
        put(tx, ty, y, 0, line);
      }
      continue;
    }
    const end = Math.min(file.length, sizes[i] ? start + sizes[i]! : file.length);
    try {
      const head = jpegHead(file.data, start, end);
      const long = head.width * head.parts;
      if (head.parts === 4 && head.width * 2 === tileW && head.height * 2 === tileH) {
        // Sony: one position is a square of four pixels.
        const upper = new Uint16Array(per);
        const lower = new Uint16Array(per);
        const all = readJpeg(file.data, start, end, (y, line) => {
          for (let x = 0, k = 0; k < long; x += 2, k += 4) {
            upper[x] = line[k]!;
            upper[x + 1] = line[k + 1]!;
            lower[x] = line[k + 2]!;
            lower[x + 1] = line[k + 3]!;
          }
          put(tx, ty, y * 2, 0, upper);
          put(tx, ty, y * 2 + 1, 0, lower);
        });
        if (!all) complete = false;
        continue;
      }
      // The lines of the JPEG need not be those of the tile: the samples simply follow each other.
      let n = 0;
      const all = readJpeg(file.data, start, end, (_, line) => {
        for (let k = 0; k < long; ) {
          const row = Math.floor(n / per);
          const from = n % per;
          const take = Math.min(per - from, long - k);
          if (row < rows) put(tx, ty, row, from, line.subarray(k, k + take));
          k += take;
          n += take;
        }
      });
      if (!all || n < rows * per) complete = false;
    } catch (e) {
      // One broken tile leaves a hole; when nothing can be read the file is refused.
      if (count === 1 || !(e instanceof RawError) || e.message !== damaged().message) throw e;
      complete = false;
    }
  }
  return { samples, complete };
}
