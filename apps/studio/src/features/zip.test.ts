// @vitest-environment node
import { createHash } from "node:crypto";
import { createDocument, sequentialIds } from "@rune/document";
import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../platform/hash.ts";
import { MAX_ASSET_BYTES, packRune, readRunePackage } from "./rune-file.ts";
import { crc32, openZip, writeZip, ZipError } from "./zip.ts";

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());
const pattern = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 7 + 3) & 255);
const inputs = () => [
  { name: "a.txt", data: strToU8("hello ".repeat(100)), compress: true },
  { name: "assets/film", data: new Blob([pattern(5000)]) },
  { name: "ünicode", data: new Uint8Array(0) },
];
/** Forces every zip64 field. */
const TINY = { bytes: 16, entries: 1 };

describe("zip writer and reader", () => {
  it("computes CRC-32 in pieces", () => {
    const data = strToU8("123456789");
    expect(crc32(data)).toBe(0xcbf43926);
    expect(crc32(data.subarray(4), crc32(data.subarray(0, 4)))).toBe(0xcbf43926);
  });

  it.each([
    ["plain", undefined],
    ["zip64", TINY],
  ])("writes %s files that another reader and its own open", async (_name, limits) => {
    const file = await writeZip(inputs(), limits);
    const other = unzipSync(await bytesOf(file));
    expect(Object.keys(other)).toEqual(["a.txt", "assets/film", "ünicode"]);
    expect(other["assets/film"]).toEqual(pattern(5000));
    const zip = await openZip(file, 10);
    expect(zip.entries.map((e) => [e.name, e.size, e.stored])).toEqual([
      ["a.txt", 600, false],
      ["assets/film", 5000, true],
      ["ünicode", 0, true],
    ]);
    const [text, film] = zip.entries;
    expect(new TextDecoder().decode(await zip.bytes(text!))).toBe("hello ".repeat(100));
    expect(await bytesOf(await zip.raw(film!))).toEqual(pattern(5000));
  });

  it("refuses more entries than asked for", async () => {
    await expect(openZip(await writeZip(inputs()), 2)).rejects.toThrow(
      new ZipError("too-many-entries"),
    );
  });

  it("refuses anything malformed without reading outside the file", async () => {
    const good = await bytesOf(await writeZip(inputs()));
    const view = new DataView(good.buffer);
    const eocd = good.length - 22;
    const central = view.getUint32(eocd + 16, true);
    const patched = (change: (v: DataView) => void) => {
      const copy = good.slice();
      change(new DataView(copy.buffer));
      return new Blob([copy]);
    };
    const bad = [
      new Blob([good.subarray(0, good.length - 1)]),
      new Blob([good.subarray(100)]),
      new Blob([]),
      patched((v) => v.setUint32(eocd + 16, good.length, true)), // directory outside
      patched((v) => v.setUint32(eocd + 12, 0x7fffffff, true)), // directory too long
      patched((v) => v.setUint16(eocd + 10, 9, true)), // more entries than present
      patched((v) => v.setUint16(central + 8, 1, true)), // encrypted
      patched((v) => v.setUint16(central + 10, 12, true)), // unknown method
      patched((v) => v.setUint16(central + 28, 0xffff, true)), // name past the end
    ];
    for (const [i, file] of bad.entries()) {
      await expect(openZip(file, 10), `case ${i}`).rejects.toBeInstanceOf(ZipError);
    }
    // Data that reaches into the directory is refused when it is read.
    const lying = await openZip(
      patched((v) => v.setUint32(central + 42, central - 4, true)),
      10,
    );
    await expect(lying.raw(lying.entries[0]!)).rejects.toBeInstanceOf(ZipError);
    // A stream that unpacks to more or less than it declares.
    for (const claim of [599, 601, 10]) {
      const zip = await openZip(
        patched((v) => v.setUint32(central + 24, claim, true)),
        10,
      );
      await expect(zip.bytes(zip.entries[0]!), `${claim}`).rejects.toThrow();
    }
  });
});

describe("rune packages with media", () => {
  const film = pattern(70_000);
  const make = async (bytes = film.length) => {
    const sha256 = await sha256Hex(film);
    const asset = {
      id: "a_film000001",
      kind: "video" as const,
      name: "Film",
      origin: "upload" as const,
      storage: {
        key: `local/${sha256}`,
        mime: "video/mp4" as const,
        bytes,
        duration: 1,
        sha256,
        width: 64,
        height: 64,
        fps: 25,
        hasAudio: false,
      },
    };
    const doc = createDocument({ name: "Film", ids: sequentialIds() });
    return { sha256, doc: { ...doc, assets: { [asset.id]: asset } } };
  };
  const manifest = strToU8(JSON.stringify({ format: "rune-package", version: 1 }));

  it("carries media as a part of the file, verified", async () => {
    const { sha256, doc } = await make();
    const file = await packRune(doc, new Map([[sha256, new Blob([film])]]));
    const result = await readRunePackage(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.blobs.size).toBe(0);
    expect(await bytesOf(result.media.get(sha256)!)).toEqual(film);
  });

  it("rejects damaged media, media larger than declared and compressed media", async () => {
    const { sha256, doc } = await make();
    const wrong = film.slice();
    wrong[50_000] = 0;
    const damaged = await packRune(doc, new Map([[sha256, new Blob([wrong])]]));
    expect(await readRunePackage(damaged)).toMatchObject({ ok: false, reason: "bad-asset" });
    const small = await make(100);
    const larger = await packRune(small.doc, new Map([[sha256, new Blob([film])]]));
    expect(await readRunePackage(larger)).toMatchObject({ ok: false, reason: "bad-asset" });
    const squeezed = zipSync({
      "manifest.json": manifest,
      "document.json": strToU8(JSON.stringify(doc)),
      [`assets/${sha256}`]: film,
    });
    expect(await readRunePackage(squeezed)).toMatchObject({ ok: false, reason: "bad-asset" });
  });

  it("carries more pictures than memory should hold, and opens them again", async () => {
    // Four of 46 MB. Made of one small piece, so that the test itself holds next to nothing.
    const piece = new Uint8Array(1024 * 1024).fill(7);
    const part = new Blob([piece]);
    const files = new Map<string, Blob>();
    const assets = Object.fromEntries(
      [1, 2, 3, 4].map((i) => {
        const hash = createHash("sha256");
        for (let n = 0; n < 46; n++) hash.update(piece);
        const sha256 = hash.update(new Uint8Array([i])).digest("hex");
        const file = new Blob([...Array<Blob>(46).fill(part), new Uint8Array([i])]);
        files.set(sha256, file);
        const id = `a_photo00000${i}`;
        const storage = {
          key: `local/${sha256}`,
          mime: "image/jpeg" as const,
          bytes: file.size,
          width: 8000,
          height: 5000,
          sha256,
        };
        return [id, { id, kind: "image" as const, name: id, origin: "upload" as const, storage }];
      }),
    );
    const doc = { ...createDocument({ name: "Photos", ids: sequentialIds() }), assets };
    const result = await readRunePackage(await packRune(doc, files));
    if (!result.ok) throw new Error(result.message);
    const back = new Map<string, Blob | Uint8Array>([...result.blobs, ...result.media]);
    expect([...back.keys()].sort()).toEqual([...files.keys()].sort());
    let held = 0;
    for (const data of result.blobs.values()) held += data.byteLength;
    expect(held).toBeLessThan(180 * 1024 * 1024);
  }, 60_000);

  it("keeps the old limit for a large file the document does not declare as media", async () => {
    const big = new Uint8Array(MAX_ASSET_BYTES + 1);
    const bytes = zipSync({
      "manifest.json": manifest,
      "document.json": strToU8(JSON.stringify(createDocument({ name: "x" }))),
      [`assets/${"a".repeat(64)}`]: big,
    });
    expect(await readRunePackage(bytes)).toMatchObject({ ok: false, reason: "asset-too-large" });
  }, 30_000);
});
