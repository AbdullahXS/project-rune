import { createDocument, sequentialIds } from "@rune/document";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { packRune, unpackRune } from "./rune-file.ts";

const doc = createDocument({ name: "Pack", ids: sequentialIds() });
const manifest = (v: unknown) => strToU8(JSON.stringify(v));

describe("rune package", () => {
  it("round-trips", () => {
    const r = unpackRune(packRune(doc));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.doc).toEqual(doc);
  });

  it("rejects non-zip bytes", () => {
    const r = unpackRune(strToU8("hello"));
    expect(r).toMatchObject({ ok: false, reason: "not-a-package" });
  });

  it("rejects a bad manifest", () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "other", version: 1 }),
      "document.json": strToU8(JSON.stringify(doc)),
    });
    expect(unpackRune(bytes)).toMatchObject({ ok: false, reason: "bad-manifest" });
  });

  it("rejects a missing manifest", () => {
    const bytes = zipSync({ "document.json": strToU8(JSON.stringify(doc)) });
    expect(unpackRune(bytes)).toMatchObject({ ok: false, reason: "bad-manifest" });
  });

  it("reports a newer package version", () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 2 }),
      "document.json": strToU8(JSON.stringify(doc)),
    });
    const r = unpackRune(bytes);
    expect(r).toMatchObject({ ok: false, reason: "too-new" });
    expect(!r.ok && r.message).toContain("newer version");
  });

  it("reports a newer document schema", () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": strToU8(JSON.stringify({ ...doc, schemaVersion: 99 })),
    });
    expect(unpackRune(bytes)).toMatchObject({ ok: false, reason: "too-new" });
  });

  it("rejects an oversized declared document before inflating", () => {
    const big = new Uint8Array(21 * 1024 * 1024).fill(32);
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": big,
    });
    expect(bytes.byteLength).toBeLessThan(1024 * 1024);
    expect(unpackRune(bytes)).toMatchObject({ ok: false, reason: "document-too-large" });
  });

  it("rejects packages with too many entries", () => {
    const files: Record<string, Uint8Array> = {
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": strToU8(JSON.stringify(doc)),
    };
    for (let i = 0; i < 2001; i++) files[`x${i}`] = new Uint8Array(1);
    expect(unpackRune(zipSync(files))).toMatchObject({ ok: false, reason: "too-many-entries" });
  });

  it("rejects damaged documents without throwing", () => {
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": strToU8("{nope"),
    });
    expect(unpackRune(bytes)).toMatchObject({ ok: false, reason: "malformed-json" });
  });
});
