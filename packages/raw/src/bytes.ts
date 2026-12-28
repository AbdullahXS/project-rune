/** Reading an untrusted file: every read is checked against the end of the file. */

/** Something about the file that a person should be told, in words they can use. */
export class RawError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RawError";
  }
}

export const DAMAGED = "This RAW file is damaged and cannot be read.";
export const damaged = () => new RawError(DAMAGED);

/** The most pixels a file may hold. The largest sensors in use have about 150 million. */
export const MAX_PIXELS = 160_000_000;
export const MAX_SIDE = 20_000;

/**
 * Throws unless a picture of this size is sensible, so nothing is allocated before. No format in use
 * stores a sample in less than half a bit: a small file cannot ask for a large picture.
 */
export function checkSize(width: number, height: number, planes: number, bytes: number): void {
  const whole = Number.isInteger(width) && Number.isInteger(height);
  if (!whole || width < 16 || height < 16) throw damaged();
  if (width > MAX_SIDE || height > MAX_SIDE || width * height * planes > MAX_PIXELS) {
    throw new RawError("This RAW file is larger than Rune can develop.");
  }
  if (width * height * planes > bytes * 16) throw damaged();
}

export class Bytes {
  readonly data: Uint8Array;
  private readonly view: DataView;
  /** Little-endian: the low byte comes first. */
  little: boolean;

  constructor(data: Uint8Array, little = true) {
    this.data = data;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.little = little;
  }
  get length(): number {
    return this.data.length;
  }
  /** Throws when `count` bytes at `at` are not all in the file. */
  need(at: number, count: number): void {
    if (!(at >= 0 && count >= 0 && at + count <= this.data.length)) throw damaged();
  }
  u8(at: number): number {
    this.need(at, 1);
    return this.view.getUint8(at);
  }
  u16(at: number, little = this.little): number {
    this.need(at, 2);
    return this.view.getUint16(at, little);
  }
  i16(at: number, little = this.little): number {
    this.need(at, 2);
    return this.view.getInt16(at, little);
  }
  u32(at: number, little = this.little): number {
    this.need(at, 4);
    return this.view.getUint32(at, little);
  }
  i32(at: number, little = this.little): number {
    this.need(at, 4);
    return this.view.getInt32(at, little);
  }
  f32(at: number, little = this.little): number {
    this.need(at, 4);
    return this.view.getFloat32(at, little);
  }
  f64(at: number, little = this.little): number {
    this.need(at, 8);
    return this.view.getFloat64(at, little);
  }
  /** Text up to the first zero, without control characters. */
  text(at: number, count: number): string {
    this.need(at, count);
    let out = "";
    for (let i = at; i < at + count; i++) {
      const c = this.data[i]!;
      if (c === 0) break;
      if (c >= 32 && c < 127) out += String.fromCharCode(c);
    }
    return out.trim();
  }
  part(at: number, count: number): Uint8Array {
    this.need(at, count);
    return this.data.subarray(at, at + count);
  }
}
