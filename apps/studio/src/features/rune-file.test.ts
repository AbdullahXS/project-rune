// @vitest-environment node
import {
  cameraPathId,
  commit,
  createComposition,
  createDocument,
  createLayer,
  loadDocument,
  type Operation,
  packCameraPath,
  sequentialIds,
} from "@rune/document";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { splitLayers } from "../composition/edits.ts";
import { sha256Hex } from "../platform/hash.ts";
import { documentBlobs, packRune, readRunePackage } from "./rune-file.ts";

const doc = createDocument({ name: "Pack", ids: sequentialIds() });
const manifest = (v: unknown) => strToU8(JSON.stringify(v));

describe("rune package", () => {
  it("round-trips", async () => {
    const r = await readRunePackage(await packRune(doc));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.doc).toEqual(doc);
  });

  it("carries the layers of a picture and its untouched original", async () => {
    const files = [1, 2, 3].map((n) => new Uint8Array(40).fill(n));
    const [shown, original, layers] = (await Promise.all(files.map(sha256Hex))) as [
      string,
      string,
      string,
    ];
    const picture = (sha256: string) => ({
      key: `local/${sha256}`,
      mime: "image/png" as const,
      bytes: 40,
      width: 4,
      height: 4,
      sha256,
    });
    const asset = {
      id: "a_picture0001",
      kind: "image" as const,
      name: "Picture",
      origin: "upload" as const,
      storage: picture(shown),
      layers: {
        key: `local/${layers}`,
        mime: "application/vnd.rune.layers" as const,
        bytes: 40,
        sha256: layers,
        original: picture(original),
      },
    };
    const layered = { ...doc, assets: { [asset.id]: asset } };
    expect(documentBlobs(layered).size).toBe(3);
    const r = await readRunePackage(
      await packRune(
        layered,
        new Map<string, Uint8Array | Blob>([
          [shown, files[0] as Uint8Array],
          [original, files[1] as Uint8Array],
          [layers, new Blob([files[2] as BlobPart])],
        ]),
      ),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.assets).toEqual(layered.assets);
    expect(r.blobs.get(original)).toEqual(files[1]);
    expect([...new Uint8Array((await r.media.get(layers)?.arrayBuffer()) as ArrayBuffer)]).toEqual([
      ...(files[2] as Uint8Array),
    ]);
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
    const big = new Uint8Array(65 * 1024 * 1024).fill(32);
    const bytes = zipSync({
      "manifest.json": manifest({ format: "rune-package", version: 1 }),
      "document.json": big,
    });
    expect(bytes.byteLength).toBeLessThan(1024 * 1024);
    expect(await readRunePackage(bytes)).toMatchObject({ ok: false, reason: "document-too-large" });
  });

  it("writes no file that it could not open again", async () => {
    const huge = { ...doc, meta: { ...doc.meta, name: "x".repeat(65 * 1024 * 1024) } };
    await expect(packRune(huge)).rejects.toThrow(/too large/);
  });

  it("holds a design as large as the apps and a backup can store", async () => {
    const large = { ...doc, meta: { ...doc.meta, name: "x".repeat(21 * 1024 * 1024) } };
    // Opened again it only fails for the name, which no design may have.
    expect(await readRunePackage(await packRune(large))).toMatchObject({ reason: "invalid" });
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

describe("ten minutes of stabilised footage with forty cuts", () => {
  const [FPS, FILM] = [30, "a_film00000001"];
  /** A hand that shakes and wanders, as it is measured. */
  const list = (wide: number, by: number) => {
    let [seed, drift] = [7, 0];
    const next = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return seed / 0x7fffffff - 0.5;
    };
    return Array.from({ length: 600 * FPS }, (_, i) => {
      const t = i / FPS;
      drift += next() * wide * 0.1;
      const hand = Math.sin(t * 2.1) + 0.4 * Math.sin(t * 9.7 + wide) + 0.15 * Math.sin(t * 31);
      return Math.round((hand * wide + drift + next() * wide * 0.05) * by) / by;
    });
  };
  const measured = {
    ...{ from: 0, step: 1 / FPS, x: list(22, 100), y: list(15, 100) },
    ...{ angle: list(0.006, 1e5), scale: list(0.003, 1e5) },
  };
  const settings = { strength: 1, smoothness: 1.5, zoom: 1.15 };

  function film() {
    const camera = packCameraPath(measured);
    const path = cameraPathId(camera);
    const composition = createComposition({ name: "Film", duration: 600, fps: FPS });
    const clip = createLayer(composition, "video", {
      ...{ start: 0, end: 600 },
      props: { assetId: FILM, stabilise: { ...settings, path } } as never,
    });
    const asset = {
      ...{ id: FILM, kind: "video", name: "Film", origin: "upload" },
      storage: {
        ...{ key: "local/film", sha256: "a".repeat(64), mime: "video/mp4", bytes: 9 },
        ...{ width: 1920, height: 1080, duration: 600, fps: FPS, hasAudio: true },
      },
      cameraPaths: { [path]: camera },
    };
    let now = doc;
    const run = (ops: Operation[]) => {
      const made = commit(now, ops, { actor: "user" });
      if (!made.ok) throw new Error(made.error.message);
      now = made.doc;
    };
    const comp = () => {
      const found = now.compositions?.[composition.id];
      if (!found) throw new Error("no film");
      return found;
    };
    run([
      { type: "asset.add", params: { asset } },
      { type: "composition.add", params: { composition } },
      { type: "layer.add", params: { compositionId: composition.id, layers: [clip] } },
    ] as Operation[]);
    for (let i = 1; i <= 40; i++) run(splitLayers(comp(), comp().layerOrder, (i * 600) / 41).ops);
    expect(comp().layerOrder).toHaveLength(41);
    return now;
  }

  it("fits the server and a file, and is read back whole", async () => {
    const cut = film();
    const [text, file] = [JSON.stringify(cut), await packRune(cut)];
    // The server takes 5 MB.
    expect(text.length).toBeLessThan(200_000);
    expect(file.size).toBeLessThan(200_000);
    const read = await readRunePackage(file);
    if (!read.ok) throw new Error(read.message);
    expect(read.doc).toEqual(cut);
  });

  it("opens from a project that had the path in every clip", () => {
    const cut = film();
    const older = structuredClone(cut);
    delete (older.assets[FILM] as { cameraPaths?: unknown }).cameraPaths;
    for (const comp of Object.values(older.compositions ?? {})) {
      for (const layer of Object.values(comp.layers)) {
        Object.assign(layer.props, { stabilise: { ...settings, ...measured } });
      }
    }
    const text = JSON.stringify(older);
    expect(text.length).toBeGreaterThan(20_000_000);
    const opened = loadDocument(older);
    if (!opened.ok) throw new Error(opened.message);
    expect(opened.doc).toEqual(cut);
  }, 60_000);
});
