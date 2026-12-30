/**
 * Windows bitmaps: 24 bit, or 32 bit with transparency. The version 5 header says where it is: macOS
 * and Safari do not open version 4.
 */
import { Bytes, checkRaster, hasTransparency, type Raster } from "./bytes.ts";

export function writeBmp(raster: Raster, options: { dpi?: number | undefined } = {}): Uint8Array {
  checkRaster(raster);
  const { width, height, data } = raster;
  const alpha = hasTransparency(raster);
  const bpp = alpha ? 4 : 3;
  const stride = Math.ceil((width * bpp) / 4) * 4;
  const headerSize = alpha ? 124 : 40;
  const offset = 14 + headerSize;
  const perMetre = Math.round((options.dpi ?? 96) / 0.0254);
  const out = new Bytes();
  out
    .text("BM")
    .u32(offset + stride * height, true)
    .u32(0, true)
    .u32(offset, true);
  out
    .u32(headerSize, true)
    .u32(width, true)
    .u32(height, true)
    .u16(1, true)
    .u16(bpp * 8, true);
  out.u32(alpha ? 3 : 0, true).u32(stride * height, true);
  out.u32(perMetre, true).u32(perMetre, true).u32(0, true).u32(0, true);
  if (alpha) {
    out.u32(0x00ff0000, true).u32(0x0000ff00, true).u32(0x000000ff, true).u32(0xff000000, true);
    // sRGB, no curves of its own; then how to convert (as a picture), and no profile inside.
    out.text("BGRs").put(new Uint8Array(48)).u32(4, true).put(new Uint8Array(12));
  }
  const row = new Uint8Array(stride);
  // Rows run from the bottom up, channels blue first.
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      row[x * bpp] = data[i + 2] as number;
      row[x * bpp + 1] = data[i + 1] as number;
      row[x * bpp + 2] = data[i] as number;
      if (alpha) row[x * bpp + 3] = data[i + 3] as number;
    }
    out.put(row);
  }
  return out.done();
}
