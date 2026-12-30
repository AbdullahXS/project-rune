/** Every picture writer is read back by a decoder that is not ours. */
import { inflateSync } from "node:zlib";
import jpeg from "jpeg-js";
import { GifReader } from "omggif";
import { PNG } from "pngjs";
import UTIF from "utif2";
import { describe, expect, it } from "vitest";
import {
  ApngWriter,
  flatten,
  GifWriter,
  Histogram,
  indexPixels,
  packSprites,
  type Raster,
  webpChunks,
  writeAnimatedWebp,
  writeBmp,
  writeIco,
  writeJpeg,
  writePng,
  writeTiff,
} from "../src/index.ts";

/** Smooth gradients, hard edges and, when asked, a see-through corner. */
function picture(width = 61, height = 43, clear = false): Raster {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const see = clear && x < width / 3 && y < height / 3;
      const block = x > width / 2 && y > height / 2;
      const opaque = block ? [200, 30, 60, 255] : [(x * 255) / width, (y * 255) / height, 120, 255];
      data.set(see ? [0, 0, 0, 0] : opaque, (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

function meanError(a: ArrayLike<number>, b: ArrayLike<number>) {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < a.length; i += 4) {
    if ((a[i + 3] as number) === 0) continue;
    for (let c = 0; c < 3; c++) sum += Math.abs((a[i + c] as number) - (b[i + c] as number));
    count += 3;
  }
  return sum / count;
}

const readPng = (bytes: Uint8Array) => PNG.sync.read(Buffer.from(bytes), { checkCRC: true });

describe("PNG", () => {
  it.each([false, true])("keeps every pixel, interlaced: %s", (interlace) => {
    const source = picture(61, 43, true);
    const image = readPng(writePng(source, { interlace, dpi: 300, text: { Title: "Ünïcode" } }));
    expect([image.width, image.height]).toEqual([61, 43]);
    expect(Buffer.from(image.data).equals(Buffer.from(source.data))).toBe(true);
  });

  it("carries a colour profile, but not in a grey picture", () => {
    const icc = Uint8Array.from({ length: 300 }, (_, i) => i % 251);
    const source = picture();
    const bytes = Buffer.from(writePng(source, { icc }));
    expect(bytes.includes("sRGB")).toBe(false);
    const at = bytes.indexOf("iCCP");
    const body = bytes.subarray(at + 4, at + 4 + bytes.readUInt32BE(at - 4));
    expect(body.subarray(0, 5)).toEqual(Buffer.from("ICC\0\0"));
    expect(inflateSync(body.subarray(5)).equals(Buffer.from(icc))).toBe(true);
    expect(Buffer.from(readPng(bytes).data).equals(Buffer.from(source.data))).toBe(true);
    expect(Buffer.from(writePng(source, { icc, colour: "grey" })).includes("iCCP")).toBe(false);
  });

  it("splits a long colour profile over several JPEG markers", () => {
    const icc = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
    const bytes = writeJpeg(picture(), { icc, quality: 95 });
    const parts: Uint8Array[] = [];
    for (let at = 2; bytes[at + 1] !== 0xda; ) {
      const length = bytes[at + 2]! * 256 + bytes[at + 3]!;
      if (bytes[at + 1] === 0xe2) parts.push(bytes.subarray(at + 18, at + 2 + length));
      at += 2 + length;
    }
    expect(parts.length).toBe(2);
    expect(Buffer.concat(parts).equals(Buffer.from(icc))).toBe(true);
    expect(jpeg.decode(bytes).width).toBe(61);
  });

  it("writes the size in dots per inch and the title", () => {
    const bytes = Buffer.from(writePng(picture(), { dpi: 300, text: { Title: "Poster" } }));
    const at = bytes.indexOf("pHYs");
    expect(bytes.readUInt32BE(at + 4)).toBe(11811);
    expect(bytes.includes("Poster")).toBe(true);
  });

  it.each([false, true])("reduces to a palette, interlaced: %s", (interlace) => {
    const source = picture(61, 43, true);
    const bytes = writePng(source, { colour: "palette", interlace });
    expect(bytes[25]).toBe(3);
    const image = readPng(bytes);
    expect(meanError(source.data, image.data)).toBeLessThan(5);
    expect(image.data[3]).toBe(0);
  });

  it("drops colour for grey", () => {
    const image = readPng(writePng(picture(), { colour: "grey" }));
    expect(image.data[0]).toBe(image.data[1]);
    expect(image.data[1]).toBe(image.data[2]);
  });
});

it("APNG holds its frames and delays, and its first frame is a PNG", () => {
  const writer = new ApngWriter(20, 10, 0);
  writer.add({ raster: picture(20, 10), delay: 40 });
  writer.add({ raster: picture(20, 10, true), delay: 80 });
  const bytes = Buffer.from(writer.finish());
  expect(bytes.readUInt32BE(bytes.indexOf("acTL") + 4)).toBe(2);
  const first = readPng(bytes);
  expect(Buffer.from(first.data).equals(Buffer.from(picture(20, 10).data))).toBe(true);
  expect(bytes.readUInt16BE(bytes.indexOf("fcTL") + 4 + 20)).toBe(40);
  expect(bytes.includes("fdAT")).toBe(true);
});

describe("GIF", () => {
  const animation = (frames: Raster[], dither: "none" | "diffusion" | "ordered") => {
    const histogram = new Histogram();
    for (const f of frames) histogram.add(f);
    const palette = histogram.palette();
    const writer = new GifWriter(frames[0]!.width, frames[0]!.height, palette, 0, "Rune");
    for (const f of frames) writer.add(indexPixels(f, palette, dither), 100);
    return writer.finish();
  };

  /** Frames as a viewer shows them, one over the other. */
  const decode = (bytes: Uint8Array) => {
    const reader = new GifReader(Buffer.from(bytes));
    const canvas = new Uint8Array(reader.width * reader.height * 4);
    return Array.from({ length: reader.numFrames() }, (_, i) => {
      const info = reader.frameInfo(i);
      reader.decodeAndBlitFrameRGBA(i, canvas);
      const shown = canvas.slice();
      if (info.disposal === 2) canvas.fill(0);
      return { shown, delay: info.delay, width: info.width };
    });
  };

  it.each(["none", "diffusion", "ordered"] as const)("plays back, dither %s", (dither) => {
    const one = picture(61, 43);
    const two = picture(61, 43);
    two.data.set([0, 255, 0, 255], (10 * 61 + 10) * 4);
    const frames = decode(animation([one, two, one], dither));
    expect(frames).toHaveLength(3);
    expect(frames[0]!.delay).toBe(10);
    expect(meanError(one.data, frames[0]!.shown)).toBeLessThan(9);
    expect(meanError(two.data, frames[1]!.shown)).toBeLessThan(9);
    expect(meanError(one.data, frames[2]!.shown)).toBeLessThan(9);
    // Only what changed is stored.
    if (dither !== "diffusion") expect(frames[1]!.width).toBeLessThan(61);
  });

  it("keeps see-through parts and merges frames that are alike", () => {
    const frames = decode(animation([picture(30, 30, true), picture(30, 30, true)], "diffusion"));
    expect(frames).toHaveLength(1);
    expect(frames[0]!.delay).toBe(20);
    expect(frames[0]!.shown[3]).toBe(0);
    expect(frames[0]!.shown.at(-1)).toBe(255);
  });

  it("survives more colours than a code table holds", () => {
    let seed = 1;
    const data = new Uint8Array(200 * 200 * 4).map((_, i) => {
      seed = (seed * 48271) % 2147483647;
      return i % 4 === 3 ? 255 : seed % 256;
    });
    const noise = { width: 200, height: 200, data };
    const [frame] = decode(animation([noise], "none"));
    const histogram = new Histogram();
    histogram.add(noise);
    const palette = histogram.palette();
    const indexes = indexPixels(noise, palette, "none");
    for (let p = 0; p < 200 * 200; p += 997) {
      expect(frame!.shown[p * 4]).toBe(palette.colours[indexes[p]! * 3]);
    }
  });
});

describe("JPEG", () => {
  const sampling = { "4:4:4": 0x11, "4:2:2": 0x21, "4:2:0": 0x22 } as const;
  for (const chroma of ["4:4:4", "4:2:2", "4:2:0"] as const) {
    for (const progressive of [false, true]) {
      it(`${chroma}, progressive: ${progressive}`, () => {
        const source = picture(61, 43);
        const bytes = writeJpeg(source, { quality: 92, chroma, progressive, dpi: 300 });
        const image = jpeg.decode(bytes, { useTArray: true, tolerantDecoding: false });
        expect([image.width, image.height]).toEqual([61, 43]);
        expect(meanError(source.data, image.data)).toBeLessThan(6);
        const file = Buffer.from(bytes);
        const frame = file.indexOf(Buffer.from([0xff, progressive ? 0xc2 : 0xc0]));
        expect(frame).toBeGreaterThan(0);
        expect(file[frame + 11]).toBe(sampling[chroma]);
        expect(file.readUInt16BE(file.indexOf("JFIF") + 8)).toBe(300);
      });
    }
  }
  it("is smaller at a lower quality", () => {
    expect(writeJpeg(picture(), { quality: 30 }).length).toBeLessThan(
      writeJpeg(picture(), { quality: 95 }).length,
    );
  });
});

describe("TIFF", () => {
  const read = (bytes: Uint8Array) => {
    const ifds = UTIF.decode(bytes as unknown as ArrayBuffer);
    UTIF.decodeImage(bytes as unknown as ArrayBuffer, ifds[0]!);
    return ifds[0]!;
  };

  it("keeps colours and transparency", () => {
    const source = picture(33, 21, true);
    const image = read(writeTiff(source, { dpi: 300, text: { title: "Card" } }));
    expect([image.width, image.height]).toEqual([33, 21]);
    const last = Buffer.from(UTIF.toRGBA8(image)).subarray(-4);
    expect(last).toEqual(Buffer.from(source.data.slice(-4)));
    const [over, under] = (image as unknown as Record<string, number[]>).t282!.flat();
    expect(over! / under!).toBeCloseTo(300);
  });

  it("writes four inks with their profile", () => {
    const image = read(
      writeTiff(picture(8, 8), {
        colour: "cmyk",
        compress: false,
        cmyk: (r, _g, _b, out) => out.set([r / 255, 0, 0, 1]),
        profile: new Uint8Array([1, 2, 3, 4, 5]),
      }),
    ) as unknown as Record<string, ArrayLike<number>> & { data: Uint8Array };
    expect(image.t262![0]).toBe(5);
    expect(image.t277![0]).toBe(4);
    expect(Array.from(image.data.subarray(0, 4))).toEqual([0, 0, 0, 255]);
    expect(Array.from(image.t34675!)).toEqual([1, 2, 3, 4, 5]);
  });
});

it("BMP states its size, depth and rows from the bottom", () => {
  const opaque = Buffer.from(writeBmp(picture(5, 3)));
  expect(opaque.toString("latin1", 0, 2)).toBe("BM");
  expect(opaque.readUInt32LE(2)).toBe(opaque.length);
  const stated = [opaque.readInt32LE(18), opaque.readInt32LE(22), opaque.readUInt16LE(28)];
  expect(stated).toEqual([5, 3, 24]);
  const at = opaque.readUInt32LE(10) + 2 * 16;
  // The first row of the picture is the last row of the file, blue first.
  expect([opaque[at], opaque[at + 1], opaque[at + 2]]).toEqual([120, 0, 0]);
  const clear = Buffer.from(writeBmp(picture(9, 9, true)));
  expect(clear.readUInt16LE(28)).toBe(32);
  // Version 5, which macOS opens; the picture starts right after it.
  expect([clear.readUInt32LE(14), clear.readUInt32LE(10)]).toEqual([124, 138]);
  expect(clear.length).toBe(138 + 9 * 9 * 4);
});

it("ICO points at each PNG", () => {
  const images = [16, 256].map((size) => ({ size, png: writePng(picture(size, size)) }));
  const bytes = Buffer.from(writeIco(images));
  expect(bytes.readUInt16LE(4)).toBe(2);
  images.forEach(({ size, png }, i) => {
    const entry = 6 + i * 16;
    expect(bytes[entry]).toBe(size % 256);
    const at = bytes.readUInt32LE(entry + 12);
    const file = bytes.subarray(at, at + bytes.readUInt32LE(entry + 8));
    expect(file.length).toBe(png.length);
    expect(readPng(file).width).toBe(size);
  });
});

it("animated WebP wraps each still in a frame", () => {
  // Only the container is ours; the pictures inside come from the browser (see e2e).
  const still = Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.from([18, 0, 0, 0]),
    Buffer.from("WEBPVP8 "),
    Buffer.from([6, 0, 0, 0, 1, 2, 3, 4, 5, 6]),
  ]);
  const file = writeAnimatedWebp(10, 8, [
    { file: still, delay: 40 },
    { file: still, delay: 60 },
  ]);
  expect(webpChunks(file).map((c) => c.type)).toEqual(["VP8X", "ANIM", "ANMF", "ANMF"]);
  expect(new DataView(file.buffer).getUint32(4, true)).toBe(file.length - 8);
  expect(() => webpChunks(new Uint8Array(30))).toThrow("Not a WebP");
});

it("flattens onto a colour and packs sprites without overlap", () => {
  expect(flatten(picture(3, 3, true), [255, 0, 0]).data.slice(0, 4)).toEqual(
    new Uint8Array([255, 0, 0, 255]),
  );
  const sizes = Array.from({ length: 9 }, (_, i) => ({
    name: `f${i}`,
    width: 20 + i,
    height: 30 - i,
  }));
  const sheet = packSprites(sizes);
  for (const a of sheet.frames) {
    expect(a.x + a.width).toBeLessThanOrEqual(sheet.width);
    expect(a.y + a.height).toBeLessThanOrEqual(sheet.height);
    for (const b of sheet.frames) {
      if (a === b) continue;
      const apart =
        a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y;
      expect(apart).toBe(true);
    }
  }
});
