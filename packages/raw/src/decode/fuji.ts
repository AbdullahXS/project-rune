/**
 * Fujifilm's lossless packing. The sensor is cut into upright blocks 768 pixels wide, and each
 * block into bands of six rows. A band holds three lines of red, six of green and three of blue;
 * every value is told as a difference from its neighbours, with code lengths learnt on the way.
 */
import { type Bytes, checkSize, damaged, RawError } from "../bytes.ts";
import type { Mosaic } from "../photo.ts";

const R = 0;
const G = 5;
const B = 13;
const LINES = 18;
const STEPS = 41;

class Block {
  private readonly b: Uint8Array;
  private at: number;
  private readonly end: number;
  private acc = 0;
  private have = 0;
  over = false;
  readonly lines: Uint16Array;
  /** For each kind of slope: the sum of recent differences, and how many. */
  private readonly sums = new Int32Array(6 * STEPS);
  private readonly counts = new Int32Array(6 * STEPS).fill(1);
  private readonly slope: Int8Array;
  private readonly wide: number;
  private readonly bits: number;
  private readonly top: number;

  constructor(
    b: Uint8Array,
    at: number,
    end: number,
    wide: number,
    bits: number,
    slope: Int8Array,
  ) {
    this.b = b;
    this.at = at;
    this.end = end;
    this.wide = wide;
    this.bits = bits;
    this.top = (1 << bits) - 1;
    this.slope = slope;
    this.lines = new Uint16Array(LINES * (wide + 2));
    this.sums.fill(bits === 14 ? 256 : 64);
  }
  private fill(): void {
    while (this.have <= 24) {
      let byte = 0;
      if (this.at < this.end) byte = this.b[this.at]!;
      else if (this.at > this.end + 8) this.over = true;
      this.at++;
      this.acc = (this.acc << 8) | byte;
      this.have += 8;
    }
  }
  private take(n: number): number {
    if (n === 0) return 0;
    if (this.have < n) this.fill();
    this.have -= n;
    return (this.acc >>> this.have) & ((1 << n) - 1);
  }
  private zeros(): number {
    let n = 0;
    for (;;) {
      if (this.have < 1) this.fill();
      const rest = (this.acc << (32 - this.have)) >>> 0;
      const lead = rest === 0 ? this.have : Math.clz32(rest);
      if (lead < this.have) {
        this.have -= lead + 1;
        return n + lead;
      }
      n += this.have;
      this.have = 0;
      if (n > 64) return n;
    }
  }
  /** A difference, by the slope `s` around it. */
  private difference(kind: number, s: number): number {
    const k = kind * STEPS + Math.abs(s);
    const n = this.zeros();
    let code: number;
    if (n < 4 * this.bits - this.bits - 1) {
      let bits = 0;
      const count = this.counts[k]!;
      const sum = this.sums[k]!;
      while (bits <= 14 && count << bits < sum) bits++;
      code = this.take(bits) + (n << bits);
    } else code = this.take(this.bits) + 1;
    if (code > this.top) {
      this.over = true;
      code = 0;
    }
    const diff = code & 1 ? -1 - (code >> 1) : code >> 1;
    this.sums[k] = this.sums[k]! + Math.abs(diff);
    if (this.counts[k] === 64) {
      this.sums[k] = this.sums[k]! >> 1;
      this.counts[k] = 32;
    }
    this.counts[k] = this.counts[k]! + 1;
    return s < 0 ? -diff : diff;
  }
  private keep(i: number, v: number): void {
    const { top } = this;
    let w = v;
    if (w < 0) w += top + 1;
    else if (w > top) w -= top + 1;
    this.lines[i] = w < 0 ? 0 : w;
  }
  /** Even places, from the two lines above. `kind` below 0: nothing is stored, only guessed. */
  private even(line: number, x: number, kind: number): void {
    const { lines } = this;
    const row = this.wide + 2;
    const i = line * row + 1 + x;
    const b = lines[i - row]!;
    const c = lines[i - row - 1]!;
    const d = lines[i - row + 1]!;
    const f = lines[i - 2 * row]!;
    const cb = Math.abs(c - b);
    const fb = Math.abs(f - b);
    const db = Math.abs(d - b);
    let v: number;
    if (cb > fb && cb > db) v = f + d + 2 * b;
    else if (db > cb && db > fb) v = f + c + 2 * b;
    else v = d + c + 2 * b;
    v >>= 2;
    if (kind < 0) {
      lines[i] = v;
      return;
    }
    const { slope, top } = this;
    this.keep(i, v + this.difference(kind, 9 * slope[top + b - f]! + slope[top + c - b]!));
  }
  /** Odd places, from left and right and the line above. */
  private odd(line: number, x: number, kind: number): void {
    const { lines, slope, top } = this;
    const row = this.wide + 2;
    const i = line * row + 1 + x;
    const a = lines[i - 1]!;
    const g = lines[i + 1]!;
    const b = lines[i - row]!;
    const c = lines[i - row - 1]!;
    const d = lines[i - row + 1]!;
    const v = (b > c && b > d) || (b < c && b < d) ? (g + a + 2 * b) >> 2 : (a + g) >> 1;
    this.keep(i, v + this.difference(3 + kind, 9 * slope[top + b - c]! + slope[top + c - a]!));
  }
  /** Two lines are told together. `first` and `second` say which even places are only guessed. */
  private pair(
    a: number,
    b: number,
    kind: number,
    first: (x: number) => boolean,
    second: (x: number) => boolean,
  ): void {
    const { wide } = this;
    for (let e = 0, o = 1; e < wide || o < wide; ) {
      if (e < wide) {
        this.even(a, e, first(e) ? -1 : kind);
        this.even(b, e, second(e) ? -1 : kind);
        e += 2;
      }
      if (e > 8) {
        this.odd(a, o, kind);
        this.odd(b, o, kind);
        o += 2;
      }
    }
    for (const line of [a, b]) this.edges(line);
  }
  /** The places beside a line repeat the ends of the line above; the next line looks at them. */
  private edges(line: number): void {
    const { lines, wide } = this;
    const row = wide + 2;
    const ends = (l: number) => {
      lines[l * row] = lines[(l - 1) * row + 1]!;
      lines[l * row + wide + 1] = lines[(l - 1) * row + wide]!;
    };
    ends(line);
    const last = line < G ? G - 1 : line < B ? B - 1 : LINES - 1;
    if (line < last) ends(line + 1);
  }
  band(crossed: boolean): void {
    const never = () => false;
    const always = () => true;
    const whole = (x: number) => (x & 3) === 0;
    const half = (x: number) => (x & 3) === 2;
    const y = (f: (x: number) => boolean) => (crossed ? f : never);
    this.pair(R + 2, G + 2, 0, y(always), never);
    this.pair(G + 3, B + 2, 1, never, y(always));
    this.pair(R + 3, G + 4, 2, y(whole), y(always));
    this.pair(G + 5, B + 3, 0, never, y(half));
    this.pair(R + 4, G + 6, 1, y(half), never);
    this.pair(G + 7, B + 4, 2, y(always), y(whole));
  }
  /** The last two lines of each colour become the first of the next band. */
  next(): void {
    const { lines } = this;
    const row = this.wide + 2;
    for (const [start, end] of [
      [R, G],
      [G, B],
      [B, LINES],
    ] as const) {
      lines.copyWithin(start * row, (end - 2) * row, end * row);
      lines.fill(0, (start + 2) * row, end * row);
      this.edges(start + 1);
      lines[(start + 2) * row] = lines[(start + 1) * row + 1]!;
      lines[(start + 2) * row + this.wide + 1] = lines[(start + 1) * row + this.wide]!;
    }
  }
}

export function unpackFuji(
  file: Bytes,
  at: number,
  width: number,
  height: number,
  mosaic: Mosaic,
): { samples: Uint16Array; complete: boolean } {
  const big = (p: number) => file.u16(p, false);
  if (big(at) !== 0x4953) throw damaged();
  if (file.u8(at + 2) !== 1) {
    throw new RawError(
      "Fujifilm's lossy compression cannot be read. Set the camera to lossless compressed.",
    );
  }
  const crossed = file.u8(at + 3) === 16;
  const bits = file.u8(at + 4);
  const block = big(at + 11);
  const blocks = file.u8(at + 13);
  const bands = big(at + 14);
  checkSize(width, height, 1, file.length);
  const fits =
    (bits === 12 || bits === 14) &&
    block === 768 &&
    big(at + 9) === width &&
    big(at + 5) === height &&
    bands * 6 === height &&
    blocks === Math.ceil(width / block) &&
    crossed === (mosaic.width === 6);
  if (!fits) throw new RawError("This RAF is packed in a way Rune cannot read.");

  const top = (1 << bits) - 1;
  const slope = new Int8Array(2 * top + 1);
  for (let v = -top; v <= top; v++) {
    const size = Math.abs(v);
    // One step is not mirrored: the bounds belong to the outer step below zero, and above it too.
    const n = size === 0 ? 0 : size < 0x12 ? 1 : size < 0x43 ? 2 : size < 0x114 ? 3 : 4;
    slope[top + v] = v < 0 ? -n : n;
  }
  const samples = new Uint16Array(width * height);
  const wide = crossed ? (block * 2) / 3 : block / 2;
  let complete = true;
  let from = at + 16 + Math.ceil((blocks * 4) / 16) * 16;
  for (let n = 0; n < blocks; n++) {
    const size = file.u32(at + 16 + n * 4, false);
    const end = Math.min(file.length, from + size);
    const one = new Block(file.data, from, end, wide, bits, slope);
    from += size;
    const left = n * block;
    const across = Math.min(block, width - left);
    // Where each column of the block is found in the line of its colour.
    const place = Uint16Array.from({ length: across }, (_, x) =>
      crossed ? ((Math.floor((x * 2) / 3) & ~1) | ((x % 3) & 1)) + ((x % 3) >> 1) : x >> 1,
    );
    for (let band = 0; band < bands; band++) {
      one.band(crossed);
      if (one.over) {
        complete = false;
        break;
      }
      for (let y = 0; y < 6; y++) {
        const row = band * 6 + y;
        const to = row * width + left;
        const start = [R + 2 + (y >> 1), G + 2 + y, B + 2 + (y >> 1)].map(
          (l) => l * (wide + 2) + 1,
        );
        const cells = (row % mosaic.height) * mosaic.width;
        for (let x = 0; x < across; x++) {
          const c = mosaic.colours[cells + ((left + x) % mosaic.width)]!;
          samples[to + x] = one.lines[start[c]! + place[x]!]!;
        }
      }
      one.next();
    }
  }
  return { samples, complete };
}
