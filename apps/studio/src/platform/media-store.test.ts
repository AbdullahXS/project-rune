// @vitest-environment node
import "fake-indexeddb/auto";
import { createHash } from "node:crypto";
import { createDocument } from "@rune/document";
import { forceCloseDatabase } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { CHUNK_BYTES, sha256File } from "./hash.ts";
import { Sha256 } from "./sha256.ts";
import { createWebPlatform } from "./web.ts";

const nodeHash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const noise = (length: number) => {
  const out = new Uint8Array(length);
  let x = 12345;
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
};

describe("incremental SHA-256", () => {
  it("matches the platform for every length around a block and any split", () => {
    for (const length of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 100_003]) {
      const data = noise(length);
      expect(new Sha256().update(data).hex(), `${length}`).toBe(nodeHash(data));
      const split = new Sha256();
      for (let at = 0; at < length; at += 37) split.update(data.subarray(at, at + 37));
      expect(split.hex(), `${length} split`).toBe(nodeHash(data));
    }
  });

  it("hashes a file in pieces, reports progress and can be cancelled", async () => {
    const data = noise(CHUNK_BYTES * 2 + 5);
    const seen: number[] = [];
    const sha = await sha256File(new Blob([data]), { onProgress: (done) => seen.push(done) });
    expect(sha).toBe(nodeHash(data));
    expect(seen).toEqual([CHUNK_BYTES, CHUNK_BYTES * 2, data.length]);
    const stop = new AbortController();
    stop.abort();
    await expect(sha256File(new Blob([data]), { signal: stop.signal })).rejects.toThrow();
  });
});

let counter = 0;
describe("stored media", () => {
  const data = noise(70_000);
  const file = () => new Blob([data], { type: "video/mp4" });
  const fresh = () => createWebPlatform(`media-${++counter}`);

  it("is stored once, read back as a file, and seen by the ordinary methods", async () => {
    const { blobs } = fresh();
    const info = await blobs.putFile(file(), "video/mp4");
    expect(info).toEqual({ sha256: nodeHash(data), mime: "video/mp4", size: data.length });
    await blobs.putFile(file(), "video/mp4");
    expect(await blobs.has(info.sha256)).toBe(true);
    const back = await blobs.getFile(info.sha256);
    expect(back?.size).toBe(data.length);
    expect(nodeHash(new Uint8Array(await (back as Blob).arrayBuffer()))).toBe(info.sha256);
    expect((await blobs.get(info.sha256))?.bytes.length).toBe(data.length);
  });

  it("is collected only when nothing refers to it", async () => {
    const p = fresh();
    const { sha256 } = await p.blobs.putFile(file(), "video/mp4");
    const doc = createDocument({ name: "Film" });
    await p.backups.put({ ...doc, meta: { ...doc.meta, name: sha256 } });
    expect((await p.blobs.collectGarbage()).removed).toBe(0);
    await p.projects.remove(doc.id);
    const release = p.blobs.holdForEditor();
    expect((await p.blobs.collectGarbage()).removed).toBe(0);
    release();
    await new Promise((done) => setTimeout(done, 10));
    expect((await p.blobs.collectGarbage()).removed).toBe(1);
    expect(await p.blobs.getFile(sha256)).toBeUndefined();
  });

  it("leaves nothing behind when cancelled", async () => {
    const { blobs } = fresh();
    const stop = new AbortController();
    const put = blobs.putFile(file(), "video/mp4", {
      signal: stop.signal,
      onProgress: () => stop.abort(),
    });
    await expect(put).rejects.toThrow();
    expect(await blobs.has(nodeHash(data))).toBe(false);
    expect((await blobs.collectGarbage()).removed).toBe(0);
  });

  it("stores the bytes where the browser refuses a Blob", async () => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (value, key) {
      if (value.data instanceof Blob) throw new DOMException("No blobs", "DataCloneError");
      return put.call(this, value, key);
    };
    try {
      const { blobs } = fresh();
      const { sha256 } = await blobs.putFile(file(), "video/mp4");
      const kept = await blobs.getFile(sha256);
      expect(kept?.type).toBe("video/mp4");
      expect(nodeHash(new Uint8Array((await kept?.arrayBuffer()) as ArrayBuffer))).toBe(sha256);
    } finally {
      IDBObjectStore.prototype.put = put;
    }
  });
});

describe("a database connection that is gone", () => {
  /** The connections opened from now on. */
  function connections() {
    const made: IDBDatabase[] = [];
    const { open } = IDBFactory.prototype;
    const spy = vi.spyOn(IDBFactory.prototype, "open").mockImplementation(function (
      this: IDBFactory,
      ...args
    ) {
      const request = open.apply(this, args);
      request.addEventListener("success", () => made.push(request.result));
      return request;
    });
    return { made, stop: () => spy.mockRestore() };
  }

  it("is opened again, so that the next save works", async () => {
    const { made, stop } = connections();
    try {
      const p = createWebPlatform(`cut-${Math.random()}`);
      const doc = createDocument({ name: "Slept" });
      await p.projects.put(doc);
      forceCloseDatabase(made[0] as unknown as Parameters<typeof forceCloseDatabase>[0]);
      await new Promise((done) => setTimeout(done, 10));
      const later = { ...doc, meta: { ...doc.meta, name: "Awake" } };
      await p.projects.put(later);
      expect(await p.projects.get(doc.id)).toEqual(later);
      expect(made).toHaveLength(2);
    } finally {
      stop();
    }
  });

  it("is tried again when it could not be opened", async () => {
    const spy = vi.spyOn(IDBFactory.prototype, "open").mockImplementationOnce(() => {
      throw new DOMException("Not now", "UnknownError");
    });
    try {
      const p = createWebPlatform(`refused-${Math.random()}`);
      await expect(p.projects.list()).rejects.toThrow("Not now");
      expect(await p.projects.list()).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
});
