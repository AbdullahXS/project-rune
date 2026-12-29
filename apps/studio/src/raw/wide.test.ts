// @vitest-environment node
import { readFile } from "node:fs/promises";
import { deflateSync } from "node:zlib";
import type { RuneDocument } from "@rune/document";
import { profile } from "@rune/raw";
import { describe, expect, it } from "vitest";
import { canvasSpace, isWideAsset, isWideFile } from "./wide.ts";

const chunk = (name: string, data: Uint8Array | number[]) => {
  const out = new Uint8Array(12 + data.length);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(new TextEncoder().encode(name), 4);
  out.set(data, 8);
  return out;
};
const png = (...chunks: Uint8Array[]) =>
  new Blob([
    Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", new Uint8Array(13)),
    ...(chunks as Uint8Array<ArrayBuffer>[]),
    chunk("IDAT", [1, 2, 3]) as Uint8Array<ArrayBuffer>,
  ]);
const packed = (name: string) => {
  const words = new TextEncoder().encode(`${"x".repeat(200)}${[...name].join("\0")}`);
  return chunk("iCCP", Uint8Array.from([95, 0, 0, ...deflateSync(words)]));
};

describe("wide colours", () => {
  it("are recognised by the profile in the file", async () => {
    const start = new Uint8Array(500);
    expect(await isWideFile(new Blob([start, profile("display-p3")]))).toBe(true);
    expect(await isWideFile(new Blob([start, profile("srgb")]))).toBe(false);
    expect(await isWideFile(new Blob([start]))).toBe(false);
  });
  it("are known by what the picture says, or the one it was made from", () => {
    const picture = (more: object) => ({ kind: "image", name: "P", storage: {}, ...more });
    const assets = {
      a_plain: picture({}),
      a_wide: picture({ wide: true }),
      a_copy: picture({ edit: { source: "a_wide", adjust: {} } }),
      a_raw: picture({ raw: {} }),
    } as unknown as RuneDocument["assets"];
    expect(["a_plain", "a_wide", "a_copy", "a_raw"].map((id) => isWideAsset(assets, id))).toEqual([
      false,
      true,
      true,
      true,
    ]);
    const { a_plain } = assets;
    expect(canvasSpace({ assets } as RuneDocument)).toBe("display-p3");
    expect(canvasSpace({ assets: { a_plain } } as unknown as RuneDocument)).toBe("srgb");
  });
  it("finds the wide colours of a PNG, whose profile is packed", async () => {
    expect(await isWideFile(png(packed("Display P3")))).toBe(true);
    expect(await isWideFile(png(packed("sRGB IEC61966-2.1")))).toBe(false);
    expect(await isWideFile(png())).toBe(false);
    expect(await isWideFile(png(chunk("cICP", [12, 13, 0, 1])))).toBe(true);
    expect(await isWideFile(png(chunk("cICP", [1, 13, 0, 1])))).toBe(false);
  });

  it("answers for a profile that is broken or unpacks without end", async () => {
    expect(await isWideFile(png(chunk("iCCP", [95, 0, 0, 1, 2, 3, 4])))).toBe(false);
    expect(await isWideFile(png(chunk("iCCP", [95])))).toBe(false);
    const bomb = deflateSync(new Uint8Array(200 * 1024 * 1024));
    expect(await isWideFile(png(chunk("iCCP", Uint8Array.from([95, 0, 0, ...bomb]))))).toBe(false);
  });

  it("reads real AVIF files, with a profile or only a number", async () => {
    // Written with Pillow (libavif). Beside a profile it puts the number 2, "not said".
    const avif = (name: string) => readFile(`e2e/files/colour/${name}.avif`);
    const wide = async (bytes: Uint8Array) => isWideFile(new Blob([Uint8Array.from(bytes)]));
    expect(await wide(await avif("display-p3"))).toBe(true);
    expect(await wide(await avif("srgb"))).toBe(false);
    const plain = await avif("plain");
    expect(await wide(plain)).toBe(false);
    // The same file, saying P3 or BT.2020 where it said BT.709.
    const at = plain.indexOf("nclx") + 5;
    expect(plain[at]).toBe(1);
    for (const number of [12, 9]) {
      plain[at] = number;
      expect(await wide(plain)).toBe(true);
    }
  });

  it("reads a JPEG whose profile is split over three parts", async () => {
    // The parts Pillow writes for a profile of 150 KB, put into a tiny picture of its making.
    for (const [name, wide] of [
      ["display-p3", true],
      ["srgb", false],
    ] as const) {
      const icc = Buffer.alloc(150_000);
      icc.set(profile(name));
      const head = await readFile("e2e/files/colour/split.jpg");
      const parts = [0, 1, 2].map((n) => {
        const data = icc.subarray(n * 65_519, (n + 1) * 65_519);
        const start = Buffer.from([255, 226, 0, 0, ...Buffer.from("ICC_PROFILE\0"), n + 1, 3]);
        start.writeUInt16BE(data.length + 16, 2);
        return Buffer.concat([start, data]);
      });
      expect(await isWideFile(new Blob([head.subarray(0, 20), ...parts, head.subarray(20)]))).toBe(
        wide,
      );
    }
  });
});
