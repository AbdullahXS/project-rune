import { describe, expect, it } from "vitest";
import { between, converter, isWide, readProfile } from "../src/icc.ts";
import { adobeRgb, p3Profile, srgbProfile } from "./helpers.ts";

const one = (r: number, g: number, b: number) => Uint8ClampedArray.from([r, g, b, 255]);
const read = (b: Uint8Array) => {
  const p = readProfile(b);
  if (!p) throw new Error("not read");
  return p;
};

describe("colour profiles in files", () => {
  it("reads names and knows which are wider than sRGB", () => {
    expect(read(p3Profile())).toMatchObject({ name: "Display P3" });
    expect(isWide(read(p3Profile()))).toBe(true);
    expect(isWide(read(srgbProfile()))).toBe(false);
    expect(read(adobeRgb())).toMatchObject({ name: "Adobe RGB (1998)" });
    expect(isWide(read(adobeRgb()))).toBe(true);
  });
  it("changes nothing where the colours are the same", () => {
    expect(converter(read(srgbProfile()), "srgb")).toBeNull();
    expect(converter(read(p3Profile()), "display-p3")).toBeNull();
    expect(between("srgb", "srgb")).toBeNull();
  });
  it("brings colours over by their light, greys as greys", () => {
    const px = one(255, 0, 0);
    between("srgb", "display-p3")?.(px);
    expect([...px.subarray(0, 3)]).toEqual([234, 51, 35]);
    between("display-p3", "srgb")?.(px);
    for (const [i, v] of [255, 0, 0].entries())
      expect(Math.abs((px[i] as number) - v)).toBeLessThan(6);
    const convert = converter(read(adobeRgb()), "srgb");
    const grey = one(128, 128, 128);
    convert?.(grey);
    // Grey 128 of gamma 2.2 is grey 128 of sRGB, or its neighbour.
    for (const v of grey.subarray(0, 3)) expect(Math.abs(v - 128)).toBeLessThanOrEqual(1);
    const green = one(100, 200, 100);
    convert?.(green);
    expect(green[0]).toBeLessThan(60);
    expect(Math.abs((green[1] as number) - 201)).toBeLessThanOrEqual(2);
  });
  it("refuses broken and foreign profiles quietly", () => {
    const good = p3Profile();
    for (let n = 0; n < good.length; n += 7) readProfile(good.subarray(0, n));
    expect(readProfile(new Uint8Array(0))).toBeNull();
    const cmyk = good.slice();
    cmyk.set([67, 77, 89, 75], 16);
    expect(readProfile(cmyk)).toBeNull();
  });
});
