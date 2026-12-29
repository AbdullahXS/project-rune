/** Place, camera and hidden previews leave no picture file, whatever its kind; pixels stay. */
import { decode } from "jpeg-js";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import {
  concat,
  copyrightOf,
  crc32,
  jpegFacts,
  stripPicture,
  writeJpeg,
  writePng,
} from "../src/index.ts";

const SECRET = "GPS 52.5200N 13.4050E CameraMaker X100";
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const latin = (b: Uint8Array) => Buffer.from(b).toString("latin1");
const raster = (() => {
  const data = new Uint8Array(24 * 16 * 4);
  for (let i = 0; i < 24 * 16; i++) data.set([i % 256, (i * 7) % 256, 90, 255], i * 4);
  return { width: 24, height: 16, data };
})();

/** Cleans a file that holds the notes so many times: a search that finds nothing proves nothing. */
const cleaned = (file: Uint8Array, notes: number) => {
  expect(latin(file).split(SECRET)).toHaveLength(notes + 1);
  return stripPicture(file)!;
};

/** Exif as a camera writes it: a turn, then whatever else, here in plain words. */
const exif = (turn: number, order: "II" | "MM" = "II") => {
  const head = new Uint8Array(26);
  const view = new DataView(head.buffer);
  const little = order === "II";
  head.set(bytes(order));
  view.setUint16(2, 42, little);
  view.setUint32(4, 8, little);
  view.setUint16(8, 1, little);
  view.setUint16(10, 0x0112, little);
  view.setUint16(12, 3, little);
  view.setUint32(14, 1, little);
  view.setUint16(18, turn, little);
  return concat([head, bytes(SECRET)]);
};
const segment = (marker: number, body: Uint8Array) =>
  concat([new Uint8Array([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);

describe("JPEG", () => {
  const plain = writeJpeg(raster, { quality: 90, comment: SECRET });
  const withNotes = (turn: number) =>
    concat([
      plain.subarray(0, 2),
      segment(0xe1, concat([bytes("Exif\0\0"), exif(turn)])),
      segment(0xe1, bytes(`http://ns.adobe.com/xap/1.0/\0<x>${SECRET}</x>`)),
      segment(0xed, bytes(`Photoshop 3.0\0${SECRET}`)),
      segment(0xe2, bytes(`ICC_PROFILE\0\x01\x01colours`)),
      plain.subarray(2),
      // A phone appends the whole photo again, or a film, behind the end.
      plain,
      bytes(SECRET),
    ]);

  it("loses its notes and what follows its end, and keeps its pixels and profile", () => {
    const out = cleaned(withNotes(1), 6);
    expect(latin(out)).not.toContain("GPS");
    expect(latin(out)).not.toContain("Exif");
    expect(latin(out)).toContain("ICC_PROFILE");
    expect(latin(out).split("\xff\xd8\xff")).toHaveLength(2);
    expect(Buffer.from(decode(out).data)).toEqual(Buffer.from(decode(plain).data));
  });

  it("keeps the turn a camera noted, and nothing else of Exif", () => {
    const out = cleaned(withNotes(6), 6);
    expect(latin(out)).not.toContain("GPS");
    expect(jpegFacts(out)).toEqual({ parts: 3, turn: 6, profile: true });
    // Cleaning twice changes nothing.
    expect(stripPicture(out)).toEqual(out);
  });

  it("reads scans with restart marks and several scans", () => {
    const progressive = writeJpeg(raster, { quality: 90, progressive: true });
    expect(Buffer.from(decode(stripPicture(progressive)!).data)).toEqual(
      Buffer.from(decode(progressive).data),
    );
  });
});

describe("the photographer's copyright line", () => {
  const preview = writeJpeg(raster, { quality: 60 });
  const plain = writeJpeg(raster, { quality: 90 });
  /** What a camera writes about itself, its owner and the day, a preview, and the copyright line. */
  const camera = (line: string, order: "II" | "MM", turn = 1) => {
    const little = order === "II";
    const own = new TextEncoder().encode(`${line}\0`);
    const words = [0x010f, 0x9286, 0xa430, 0x0132].map(
      (tag) => [tag, bytes(`${SECRET} ${tag}\0`)] as const,
    );
    const texts = [...words, [0x8298, own] as const].sort(([a], [b]) => a - b);
    const first = 8 + 2 + (texts.length + 1) * 12 + 4;
    const second = first + texts.reduce((sum, [, t]) => sum + Math.max(t.length, 5), 0);
    const out = new Uint8Array(second + 2 + 24 + 4 + preview.length);
    const view = new DataView(out.buffer);
    const entry = (at: number, tag: number, type: number, count: number) => {
      view.setUint16(at, tag, little);
      view.setUint16(at + 2, type, little);
      view.setUint32(at + 4, count, little);
    };
    out.set(bytes(order));
    view.setUint16(2, 42, little);
    view.setUint32(4, 8, little);
    view.setUint16(8, texts.length + 1, little);
    entry(10, 0x0112, 3, 1);
    view.setUint16(18, turn, little);
    let put = first;
    for (const [i, [tag, body]] of texts.entries()) {
      const at = 22 + i * 12;
      entry(at, tag, 2, body.length);
      if (body.length > 4) view.setUint32(at + 8, put, little);
      out.set(body, body.length > 4 ? put : at + 8);
      put += Math.max(body.length, 5);
    }
    view.setUint32(first - 4, second, little);
    view.setUint16(second, 2, little);
    entry(second + 2, 0x0201, 4, 1);
    view.setUint32(second + 10, second + 30, little);
    entry(second + 14, 0x0202, 4, 1);
    view.setUint32(second + 22, preview.length, little);
    out.set(preview, second + 30);
    return out;
  };
  const photo = (exifPart: Uint8Array) =>
    concat([
      plain.subarray(0, 2),
      segment(0xe1, concat([bytes("Exif\0\0"), exifPart])),
      plain.subarray(2),
    ]);

  it("stays alone, without owner, serial number, day, place or preview", () => {
    for (const order of ["II", "MM"] as const) {
      const noted = photo(camera("© 2026 Ada Marsh", order, 6));
      expect(latin(noted).split("\xff\xd8\xff")).toHaveLength(3);
      const out = cleaned(noted, 4);
      expect(latin(out).split("\xff\xd8\xff")).toHaveLength(2);
      expect(latin(out)).not.toMatch(/GPS|Camera/);
      expect(copyrightOf(out)).toBe("© 2026 Ada Marsh");
      expect(jpegFacts(out)?.turn).toBe(6);
      expect(stripPicture(out)).toEqual(out);
      expect(Buffer.from(decode(out).data)).toEqual(Buffer.from(decode(plain).data));
    }
  });

  it("is one short line of plain text", () => {
    const kept = (line: string) => copyrightOf(stripPicture(photo(camera(line, "MM")))!);
    expect(kept("Ada\0Print\nWorks\u0007\u202e ")).toBe("Ada Print Works");
    expect(kept("é".repeat(900))).toBe("é".repeat(200));
    expect(kept("A")).toBe("A");
    for (const empty of ["", "   ", "\0\0"]) {
      expect(latin(stripPicture(photo(camera(empty, "II")))!)).not.toContain("Exif");
    }
    // A length that points past the end is not followed.
    const wrong = camera("Ada Marsh", "MM");
    expect(latin(stripPicture(photo(wrong))!)).toMatch(/Exif.*Ada/s);
    const at = latin(wrong).indexOf("\x82\x98");
    new DataView(wrong.buffer).setUint32(at + 4, 1 << 30);
    expect(latin(stripPicture(photo(wrong))!)).not.toMatch(/Exif|Ada/);
  });

  it("goes to a part cut out of the photo", () => {
    const line = copyrightOf(photo(camera("© Ada", "II")));
    const cut = stripPicture(plain, line)!;
    expect(copyrightOf(cut)).toBe("© Ada");
    const png = stripPicture(writePng(raster), line)!;
    expect(copyrightOf(png)).toBe("© Ada");
    expect(PNG.sync.read(Buffer.from(png)).width).toBe(raster.width);
  });
});

const chunk = (type: string, body: Uint8Array) => {
  const inner = concat([bytes(type), body]);
  const out = new Uint8Array(inner.length + 8);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(inner, 4);
  view.setUint32(inner.length + 4, crc32(inner));
  return out;
};

it("cleans a PNG and leaves its pixels alone", () => {
  const plain = writePng(raster);
  const noted = concat([
    plain.subarray(0, 33),
    chunk("tEXt", bytes(`Comment\0${SECRET}`)),
    chunk("iTXt", bytes(SECRET)),
    chunk("eXIf", exif(3, "MM")),
    plain.subarray(33),
    bytes(SECRET),
  ]);
  const out = cleaned(noted, 4);
  expect(latin(out)).not.toContain("GPS");
  expect(latin(out)).toContain("eXIf");
  expect(PNG.sync.read(Buffer.from(out)).data).toEqual(PNG.sync.read(Buffer.from(plain)).data);
});

it("cleans a WebP and takes back what its header promised", () => {
  const riff = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(8 + body.length + (body.length % 2));
    out.set(bytes(type));
    new DataView(out.buffer).setUint32(4, body.length, true);
    out.set(body, 8);
    return out;
  };
  const body = concat([
    riff("VP8X", new Uint8Array([0x2c, 0, 0, 0, 1, 0, 0, 1, 0, 0])),
    riff("ICCP", bytes("profile")),
    riff("VP8L", new Uint8Array(9)),
    riff("EXIF", exif(1)),
    riff("XMP ", bytes(SECRET)),
  ]);
  const head = concat([bytes("RIFF"), new Uint8Array(4), bytes("WEBP")]);
  new DataView(head.buffer).setUint32(4, body.length + 4, true);
  const out = cleaned(concat([head, body]), 2);
  expect(latin(out)).not.toMatch(/GPS|EXIF|XMP/);
  expect(latin(out)).toContain("ICCP");
  expect(out[20]).toBe(0x20);
  expect(new DataView(out.buffer, out.byteOffset).getUint32(4, true)).toBe(out.length - 8);
});

it("cleans a GIF and keeps that it repeats", () => {
  const plain = bytes("GIF89a\x02\0\x02\0\x80\0\0\0\0\0\xff\xff\xff");
  const loop = bytes("!\xff\x0bNETSCAPE2.0\x03\x01\0\0\0");
  const note = bytes(`!\xfe${String.fromCharCode(SECRET.length)}${SECRET}\0`);
  const xmp = bytes(`!\xff\x0bXMP DataXMP${String.fromCharCode(SECRET.length)}${SECRET}\0`);
  const picture = bytes(",\0\0\0\0\x02\0\x02\0\0\x02\x02\x84\x51\0;");
  const out = cleaned(concat([plain, loop, note, xmp, picture, bytes(SECRET)]), 3);
  expect(latin(out)).toBe(latin(concat([plain, loop, picture])));
});

it("blanks the notes of an AVIF where they stand, so that nothing else moves", () => {
  const box = (type: string, ...body: Uint8Array[]) => {
    const inner = concat(body);
    const out = new Uint8Array(8 + inner.length);
    new DataView(out.buffer).setUint32(0, out.length);
    out.set(bytes(type), 4);
    out.set(inner, 8);
    return out;
  };
  const u16 = (v: number) => new Uint8Array([v >> 8, v & 255]);
  const u32 = (v: number) => new Uint8Array([v >>> 24, v >> 16, v >> 8, v]);
  const full = (version = 0) => new Uint8Array([version, 0, 0, 0]);
  const infe = (id: number, type: string) =>
    box("infe", full(2), u16(id), u16(0), bytes(type), new Uint8Array(1));
  const made = (at: number) => {
    const iloc = box(
      "iloc",
      full(0),
      new Uint8Array([0x44, 0]),
      u16(2),
      concat([u16(1), u16(0), u16(1), u32(at), u32(6)]),
      concat([u16(2), u16(0), u16(1), u32(at + 6), u32(SECRET.length)]),
    );
    const meta = box(
      "meta",
      full(),
      box("iinf", full(), u16(2), infe(1, "av01"), infe(2, "Exif")),
      iloc,
    );
    return [box("ftyp", bytes("avif\0\0\0\0")), meta];
  };
  const at = concat(made(0)).length + 8;
  const file = concat([...made(at), box("mdat", bytes("pixels"), bytes(SECRET))]);
  const out = cleaned(file, 1);
  expect(out).toHaveLength(file.length);
  expect(latin(out)).not.toMatch(/GPS|Exif/);
  expect(latin(out)).toContain("pixels");
});

it("says so when it cannot be sure", () => {
  expect(stripPicture(bytes("not a picture"))).toBeNull();
  expect(stripPicture(writePng(raster).subarray(0, 60))).toBeNull();
  expect(stripPicture(bytes("GIF89a\x02"))).toBeNull();
});
