/** Bits from the highest down, and Huffman codes read through tables. */
import { damaged } from "../bytes.ts";

/** Past the end it gives zeros; `over` then tells that the data was too short. */
export class Bits {
  private readonly b: Uint8Array;
  private readonly end: number;
  /** JPEG puts a zero after every 0xff in its data. */
  private readonly stuffed: boolean;
  private acc = 0;
  private have = 0;
  private missing = 0;
  at: number;

  constructor(b: Uint8Array, at: number, end: number, stuffed = false) {
    this.b = b;
    this.at = at;
    this.end = Math.min(end, b.length);
    this.stuffed = stuffed;
  }
  get over(): boolean {
    return this.missing * 8 > this.have;
  }
  /** Makes sure that `n` bits (at most 25) are at hand. */
  private fill(n: number): void {
    while (this.have < n) {
      let byte = 0;
      if (this.at < this.end) {
        byte = this.b[this.at]!;
        if (byte === 0xff && this.stuffed) {
          // A marker ends the data; it is left where it is.
          if (this.b[this.at + 1] === 0) this.at += 2;
          else {
            byte = 0;
            this.missing++;
          }
        } else this.at++;
      } else this.missing++;
      this.acc = (this.acc << 8) | byte;
      this.have += 8;
    }
  }
  peek(n: number): number {
    if (n === 0) return 0;
    if (this.have < n) this.fill(n);
    return (this.acc >>> (this.have - n)) & ((1 << n) - 1);
  }
  skip(n: number): void {
    this.have -= n;
  }
  take(n: number): number {
    if (n === 0) return 0;
    if (this.have < n) this.fill(n);
    this.have -= n;
    return (this.acc >>> this.have) & ((1 << n) - 1);
  }
  /** Drops what is left of the byte, as after a restart. */
  restart(at: number): void {
    this.at = at;
    this.acc = this.have = this.missing = 0;
  }
}

const SHORT = 12;

/**
 * Code lengths and symbols as JPEG writes them. A symbol is the number of bits of the difference
 * that follows, so codes and differences short enough are read in one look-up.
 */
export class Huffman {
  private readonly long: Uint16Array;
  private readonly bits: number;
  private readonly quick: Int32Array;

  constructor(counts: ArrayLike<number>, symbols: ArrayLike<number>) {
    let bits = 16;
    while (bits > 1 && !counts[bits - 1]) bits--;
    this.bits = bits;
    this.long = new Uint16Array(1 << bits);
    let at = 0;
    let k = 0;
    for (let length = 1; length <= bits; length++) {
      for (let i = 0; i < (counts[length - 1] ?? 0); i++, k++) {
        const run = 1 << (bits - length);
        const symbol = symbols[k];
        if (at + run > this.long.length || symbol === undefined) throw damaged();
        this.long.fill((length << 8) | symbol, at, at + run);
        at += run;
      }
    }
    this.quick = new Int32Array(1 << SHORT);
    for (let v = 0; v < this.quick.length; v++) {
      const found = this.long[bits > SHORT ? v << (bits - SHORT) : v >> (SHORT - bits)]!;
      const length = found >> 8;
      const extra = found & 255;
      if (!length || length + extra > SHORT || extra > 15) continue;
      const raw = (v >> (SHORT - length - extra)) & ((1 << extra) - 1);
      const diff = extra && raw < 1 << (extra - 1) ? raw - (1 << extra) + 1 : raw;
      this.quick[v] = (diff << 6) | (length + extra);
    }
  }
  symbol(from: Bits): number {
    const found = this.long[from.peek(this.bits)]!;
    if (!found) throw damaged();
    from.skip(found >> 8);
    return found & 255;
  }
  /** A difference: its size as a code, then its bits. */
  difference(from: Bits): number {
    const quick = this.quick[from.peek(SHORT)]!;
    if (quick) {
      from.skip(quick & 63);
      return quick >> 6;
    }
    const size = this.symbol(from);
    if (size === 0) return 0;
    if (size === 16) return -32768;
    if (size > 16) throw damaged();
    const raw = from.take(size);
    return raw < 1 << (size - 1) ? raw - (1 << size) + 1 : raw;
  }
}
