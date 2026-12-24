/** An 8-bit picture, not premultiplied, rows from the top: what every writer takes. */
export interface Raster {
  width: number;
  height: number;
  /** RGBA, four bytes a pixel. */
  data: Uint8Array | Uint8ClampedArray;
}

export function checkRaster({ width, height, data }: Raster): void {
  if (!(Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0)) {
    throw new Error("A picture needs a whole width and height.");
  }
  if (data.length !== width * height * 4) throw new Error("The pixels do not fit the size.");
}

export const ascii = (text: string): Uint8Array =>
  Uint8Array.from(text, (c) => c.charCodeAt(0) & 255);

export function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** A growing byte buffer with the integer shapes file formats ask for. */
export class Bytes {
  private buffer = new Uint8Array(1024);
  length = 0;

  private room(n: number): void {
    if (this.length + n <= this.buffer.length) return;
    let size = this.buffer.length * 2;
    while (size < this.length + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buffer.subarray(0, this.length));
    this.buffer = next;
  }
  u8(v: number): this {
    this.room(1);
    this.buffer[this.length++] = v & 255;
    return this;
  }
  u16(v: number, little = false): this {
    return little ? this.u8(v).u8(v >> 8) : this.u8(v >> 8).u8(v);
  }
  u32(v: number, little = false): this {
    return little ? this.u16(v & 0xffff, true).u16(v >>> 16, true) : this.u16(v >>> 16).u16(v);
  }
  text(v: string): this {
    return this.put(ascii(v));
  }
  put(data: ArrayLike<number>): this {
    this.room(data.length);
    this.buffer.set(data, this.length);
    this.length += data.length;
    return this;
  }
  done(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }
}

/** Puts a see-through picture on a colour, for formats without transparency. */
export function flatten(raster: Raster, colour: readonly [number, number, number]): Raster {
  const data = new Uint8Array(raster.data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = (raster.data[i + 3] as number) / 255;
    for (let c = 0; c < 3; c++) {
      data[i + c] = Math.round(
        (raster.data[i + c] as number) * a + (colour[c] as number) * (1 - a),
      );
    }
    data[i + 3] = 255;
  }
  return { width: raster.width, height: raster.height, data };
}

export const hasTransparency = ({ data }: Raster): boolean => {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
  return false;
};
