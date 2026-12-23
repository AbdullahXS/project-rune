// @vitest-environment node
import { createDocument, sequentialIds } from "@rune/document";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../platform/hash.ts";
import { packRune, readRunePackage } from "./rune-file.ts";

const doc = createDocument({ name: "Pack", ids: sequentialIds() });
const manifest = (v: unknown) => strToU8(JSON.stringify(v));

describe("rune package", () => {
  it("round-trips", async () => {
    const r = await readRunePackage(await packRune(doc));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.doc).toEqual(doc);
  });

  it("rejects non-zip bytes", async () => {
    const r = await readRunePackage(strToU8("hello"));
    expect(r).toMatchObject({ ok: false, reason: "not-a-package" });
  });

  it("rejects a bad manifest", async () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "other", version: 1 }),
      "document.json": strToU8(JSON.stringify(doc)),
    });
    expect(await readRunePackage(bytes)).toMatchObject({ ok: false, reason: "bad-manifest" });
  });

  it("rejects a missing manifest", async () => {
    const bytes = zipSync({ "document.json": strToU8(JSON.stringify(doc)) });
    expect(await readRunePackage(bytes)).toMatchObject({ ok: false, reason: "bad-manifest" });
  });

  it("reports a newer package version", async () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 2 }),
      "document.json": strToU8(JSON.stringify(doc)),
    });
    const r = await readRunePackage(bytes);
    expect(r).toMatchObject({ ok: false, reason: "too-new" });
    expect(!r.ok && r.message).toContain("newer version");
  });

  it("reports a newer document schema", async () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": strToU8(JSON.stringify({ ...doc, schemaVersion: 99 })),
    });
    expect(await readRunePackage(bytes)).toMatchObject({ ok: false, reason: "too-new" });
  });

  it("rejects an oversized declared document before inflating", async () => {
    const big = new Uint8Array(21 * 1024 * 1024).fill(32);
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": big,
    });
    expect(bytes.byteLength).toBeLessThan(1024 * 1024);
    expect(await readRunePackage(bytes)).toMatchObject({ ok: false, reason: "document-too-large" });
  });

  it("rejects packages with too many entries", async () => {
    const files: Record<string, Uint8Array> = {
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": strToU8(JSON.stringify(doc)),
    };
    for (let i = 0; i < 2001; i++) files[`x${i}`] = new Uint8Array(1);
    expect(await readRunePackage(zipSync(files))).toMatchObject({
      ok: false,
      reason: "too-many-entries",
    });
  });

  it("rejects damaged documents without throwing", async () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": strToU8("{nope"),
    });
    expect(await readRunePackage(bytes)).toMatchObject({ ok: false, reason: "malformed-json" });
  });
});

describe("rune package assets", () => {
  const data = new Uint8Array([1, 2, 3, 4]);
  const withAsset = async () => {
    const sha256 = await sha256Hex(data);
    const asset = {
      id: "a_test000001",
      kind: "image" as const,
      name: "Dot",
      origin: "upload" as const,
      storage: {
        key: `local/${sha256}`,
        mime: "image/png" as const,
        bytes: 4,
        width: 1,
        height: 1,
        sha256,
      },
    };
    return { sha256, doc: { ...doc, assets: { [asset.id]: asset } } };
  };

  it("carries asset bytes and verifies them", async () => {
    const { sha256, doc: d } = await withAsset();
    const r = await readRunePackage(await packRune(d, new Map([[sha256, data]])));
    expect(r.ok && [...(r.blobs.get(sha256) ?? [])]).toEqual([1, 2, 3, 4]);
  });

  it("rejects an asset whose content does not match its name", async () => {
    const { sha256, doc: d } = await withAsset();
    const r = await readRunePackage(await packRune(d, new Map([[sha256, new Uint8Array([9])]])));
    expect(r).toMatchObject({ ok: false, reason: "bad-asset" });
  });

  it("ignores files the document does not use and opens old packages", async () => {
    const extra = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": strToU8(JSON.stringify(doc)),
      [`assets/${await sha256Hex(data)}`]: data,
      "assets/../evil": data,
    });
    const r = await readRunePackage(extra);
    expect(r.ok && r.blobs.size).toBe(0);
    const old = await readRunePackage(await packRune(doc));
    expect(old.ok).toBe(true);
  });
});
