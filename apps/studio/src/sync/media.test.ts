// @vitest-environment node
import "fake-indexeddb/auto";
import { createDocument, type RuneDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import type { Api } from "../api/client.ts";
import { toApiError } from "../api/errors.ts";
import { sha256Hex } from "../platform/hash.ts";
import { createWebPlatform } from "../platform/web.ts";
import { createAssetLedger, createAssetSync } from "./assets.ts";

const audio = async (id: string, data: Uint8Array) => {
  const sha256 = await sha256Hex(data);
  return {
    id,
    kind: "audio" as const,
    name: id,
    origin: "upload" as const,
    storage: {
      key: `local/${sha256}`,
      mime: "audio/wav" as const,
      bytes: data.length,
      duration: 1,
      sha256,
    },
  };
};

let counter = 0;
async function setup(refuse?: number) {
  const small = await audio("a_small00001", new Uint8Array([1, 2, 3]));
  const big = await audio("a_big0000001", new Uint8Array(200).fill(7));
  const platform = createWebPlatform(`media-sync-${++counter}`);
  for (const [a, data] of [
    [small, new Uint8Array([1, 2, 3])],
    [big, new Uint8Array(200).fill(7)],
  ] as const) {
    await platform.blobs.putFile(new Blob([data]), a.storage.mime, { sha256: a.storage.sha256 });
  }
  const uploads: number[] = [];
  const api = {
    capabilities: async () => ({ ok: true, data: { max_upload_bytes: 100 } }),
    projects: {
      async uploadAsset(_id: string, bytes: Uint8Array, mime: string) {
        uploads.push(bytes.length);
        if (refuse) return { ok: false, error: toApiError(refuse, undefined) };
        return { ok: true, data: { sha256: await sha256Hex(bytes), mime, bytes: bytes.length } };
      },
    },
  } as unknown as Api;
  const ledger = createAssetLedger(undefined);
  const base = createDocument({ name: "Film", ids: sequentialIds() });
  const doc: RuneDocument = { ...base, assets: { [small.id]: small, [big.id]: big } };
  return { sync: createAssetSync(api, platform, ledger), ledger, doc, uploads, small, big };
}

describe("footage and sound in the cloud", () => {
  it("keeps a file above the upload limit on the device and still syncs", async () => {
    const { sync, ledger, doc, uploads, big } = await setup();
    const prepared = await sync.push("r1", doc);
    expect(prepared.ok).toBe(true);
    expect(uploads).toEqual([3]);
    expect(ledger.localOnly("r1")).toEqual({ [big.storage.sha256]: "too-large" });
  });

  it.each([413, 415])("treats a %i refusal as local only, and does not ask twice", async (code) => {
    const { sync, ledger, doc, uploads, small } = await setup(code);
    expect((await sync.push("r1", doc)).ok).toBe(true);
    expect((await sync.push("r1", doc)).ok).toBe(true);
    expect(uploads).toEqual([3]);
    expect(ledger.localOnly("r1")[small.storage.sha256]).toBe("refused");
  });

  it("still fails on other errors", async () => {
    const { sync, doc } = await setup(500);
    expect((await sync.push("r1", doc)).ok).toBe(false);
  });
});

describe("the proof of a licence in the cloud", () => {
  it("points at the server's copy, and stays here when the server refuses it", async () => {
    const { sync, ledger, doc, small } = await setup();
    const sha256 = "e".repeat(64);
    const proof = {
      name: "letter.pdf",
      key: `local/${sha256}`,
      mime: "application/pdf" as const,
      bytes: 9,
      sha256,
    };
    const asset = { ...small, credit: { license: "Bought", proof } };
    const own: RuneDocument = { ...doc, assets: { [asset.id]: asset } };
    expect(sync.rewrite("r1", own)).toBe(own);
    const server = { sha256: "f".repeat(64), mime: "application/pdf", bytes: 8 };
    ledger.record("r1", sha256, { ...server, width: 1, height: 1 });
    expect(sync.rewrite("r1", own).assets[asset.id]?.credit).toEqual({
      license: "Bought",
      proof: { ...proof, ...server, key: `local/${server.sha256}` },
    });
    expect(own.assets[asset.id]?.credit?.proof?.sha256).toBe(sha256);
  });
});
