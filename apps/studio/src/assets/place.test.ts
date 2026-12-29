// @vitest-environment node
import { describe, expect, it } from "vitest";
import { hasPlace } from "./place.ts";

/** Camera notes with a list of places that holds the given tags. */
function notes(tags: number[] | null, little: boolean): number[] {
  const u16 = (n: number) => (little ? [n & 255, n >> 8] : [n >> 8, n & 255]);
  const u32 = (n: number) =>
    little ? [...u16(n & 65535), ...u16(n >>> 16)] : [...u16(n >>> 16), ...u16(n & 65535)];
  const entry = (tag: number, value: number) => [...u16(tag), ...u16(4), ...u32(1), ...u32(value)];
  const main = [entry(0x0112, 1), ...(tags ? [entry(0x8825, 38)] : [])];
  // 8 for the head, then a list of two entries: 2 + 2 × 12 + 4.
  return [
    ...(little ? [0x49, 0x49] : [0x4d, 0x4d]),
    ...u16(42),
    ...u32(8),
    ...u16(main.length),
    ...main.flat(),
    ...u32(0),
    ...(tags ? [...u16(tags.length), ...tags.flatMap((t) => entry(t, 1)), ...u32(0)] : []),
  ];
}
const jpeg = (tiff: number[]) => {
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const jfif = [0xff, 0xe0, 0, 4, 1, 1];
  const size = exif.length + 2;
  return new Blob([
    new Uint8Array([
      ...[0xff, 0xd8, ...jfif, 0xff, 0xe1, size >> 8, size & 255, ...exif],
      ...[0xff, 0xda, 0, 2, 1, 2, 3],
    ]),
  ]);
};
const png = (tiff: number[]) =>
  new Blob([
    new Uint8Array([
      ...[0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10],
      ...[0, 0, 0, tiff.length, 0x65, 0x58, 0x49, 0x66, ...tiff, 0, 0, 0, 0],
      ...[0, 0, 0, 0, 0x49, 0x44, 0x41, 0x54, 0, 0, 0, 0],
    ]),
  ]);

describe("the place in a photo", () => {
  it("is found in a JPEG and a PNG, in either order of bytes", async () => {
    for (const little of [true, false]) {
      expect(await hasPlace(jpeg(notes([1, 2, 3, 4], little)))).toBe(true);
      expect(await hasPlace(png(notes([1, 2, 3, 4], little)))).toBe(true);
    }
  });
  it("is not claimed when the camera had no signal, or notes no place", async () => {
    expect(await hasPlace(jpeg(notes([0], true)))).toBe(false);
    expect(await hasPlace(jpeg(notes(null, true)))).toBe(false);
    expect(await hasPlace(png(notes(null, false)))).toBe(false);
  });
  it("is not claimed for other or damaged files", async () => {
    expect(await hasPlace(new Blob([]))).toBe(false);
    expect(await hasPlace(new Blob(["words, not a picture"]))).toBe(false);
    expect(await hasPlace(jpeg(notes([1, 2, 3, 4], true)).slice(0, 60))).toBe(false);
  });
});
