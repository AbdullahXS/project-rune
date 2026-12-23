import { describe, expect, it } from "vitest";
import { checkLight, readLight } from "../src/scene/light-file.ts";

const text = (value: string) => Uint8Array.from(value, (c) => c.charCodeAt(0));
/** Unpacked Radiance: four bytes for each pixel. */
const hdr = (width: number, height: number, pixels = width * height) => {
  const head = text(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`);
  const out = new Uint8Array(head.length + pixels * 4).fill(128);
  out.set(head);
  return out;
};
const exr = (width: number, height: number) => {
  const head = text("v/1\x01\x02\0\0\0dataWindow\0box2i\0\x10\0\0\0");
  const out = new Uint8Array(head.length + 17);
  out.set(head);
  new DataView(out.buffer).setInt32(head.length + 8, width - 1, true);
  new DataView(out.buffer).setInt32(head.length + 12, height - 1, true);
  return out;
};

describe("pictures of light", () => {
  it("are read with their size", () => {
    const { mime, width, height, read } = readLight(hdr(4, 2));
    expect([mime, width, height, read.data?.length]).toEqual(["image/vnd.radiance", 4, 2, 32]);
    expect(checkLight(exr(2048, 1024))).toEqual({ mime: "image/x-exr", width: 2048, height: 1024 });
  });

  it("are refused by their declared size before any pixel is read", () => {
    expect(() => checkLight(hdr(40000, 20000, 1))).toThrow(/larger/);
    expect(() => checkLight(exr(2_000_000, 1_000_000))).toThrow(/larger/);
    expect(() => checkLight(hdr(100, 100))).toThrow(/twice as wide/);
  });

  it("are refused in plain words when damaged or something else", () => {
    expect(() => checkLight(text("PNG"))).toThrow(/Only .hdr/);
    expect(() => checkLight(text("#?RADIANCE\n\n"))).toThrow(/damaged/);
    expect(() => readLight(hdr(400, 200, 10))).toThrow(/damaged/);
    expect(() => readLight(exr(64, 32))).toThrow(/damaged/);
    // Cut anywhere in the header: the library's reader would search for its end forever.
    const whole = exr(64, 32);
    for (let end = 4; end < whole.length; end++) {
      expect(() => readLight(whole.subarray(0, end)), `${end} bytes`).toThrow(/damaged/);
    }
  });
});
