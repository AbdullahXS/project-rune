/**
 * Images and fonts travel with their project: uploaded before the document that names them, and
 * downloaded (verified) before a downloaded document is stored.
 *
 * The server re-encodes rasters to strip metadata, so an uploaded file can come back with a
 * different hash. The local document is never rewritten for that; the ledger remembers
 * local hash -> server copy and only the outgoing document refers to the server's.
 */
import type { RuneDocument } from "@rune/document";
import type { Api } from "../api/client.ts";
import type { ApiError } from "../api/errors.ts";
import { sha256Hex } from "../platform/hash.ts";
import type { PlatformAdapter } from "../platform/types.ts";

export interface ServerFile {
  sha256: string;
  mime: string;
  bytes: number;
  width?: number;
  height?: number;
}

interface LedgerData {
  projects: Record<string, { tenant: string; files: Record<string, ServerFile> }>;
  /** Hashes the server already holds per tenant (organisation id, or "personal"). */
  known: Record<string, string[]>;
}

export interface LedgerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = "rune.sync.assets";
export const PERSONAL = "personal";

/** Losing this is harmless: files are uploaded again and the server stores identical bytes once. */
export function createAssetLedger(storage: LedgerStorage | undefined) {
  let memory: LedgerData | undefined;
  const data = (): LedgerData => {
    if (memory) return memory;
    try {
      const parsed = JSON.parse(storage?.getItem(KEY) ?? "null") as LedgerData | null;
      memory = { projects: parsed?.projects ?? {}, known: parsed?.known ?? {} };
    } catch {
      memory = { projects: {}, known: {} };
    }
    return memory;
  };
  const save = () => {
    try {
      storage?.setItem(KEY, JSON.stringify(data()));
    } catch {
      // Full or unavailable storage only costs a repeat upload later.
    }
  };
  const project = (remoteId: string) => {
    const all = data().projects;
    all[remoteId] ??= { tenant: PERSONAL, files: {} };
    return all[remoteId];
  };
  return {
    tenantOf: (remoteId: string) => data().projects[remoteId]?.tenant ?? PERSONAL,
    setTenant(remoteId: string, orgId: string | null | undefined) {
      project(remoteId).tenant = orgId ?? PERSONAL;
      save();
    },
    file: (remoteId: string, sha: string) => data().projects[remoteId]?.files[sha],
    record(remoteId: string, localSha: string, file: ServerFile) {
      project(remoteId).files[localSha] = file;
      save();
      this.know(this.tenantOf(remoteId), file.sha256);
    },
    knows: (tenant: string, sha: string) => data().known[tenant]?.includes(sha) ?? false,
    know(tenant: string, sha: string) {
      const list = data().known[tenant] ?? [];
      if (!list.includes(sha)) list.push(sha);
      data().known[tenant] = list;
      save();
    },
  };
}

export type AssetLedger = ReturnType<typeof createAssetLedger>;

type StoredAsset = Extract<RuneDocument["assets"][string], { storage: unknown }>;

function storedAssets(doc: RuneDocument): StoredAsset[] {
  return Object.values(doc.assets).filter((a): a is StoredAsset => a.kind !== "vector");
}

export type Prepared =
  | {
      ok: true;
      /** The document to send: hashes are the server's. */
      document: RuneDocument;
      /** Hashes assumed to be on the server already; check them once the document is saved. */
      unconfirmed: string[];
    }
  | { ok: false; error: ApiError };

export function createAssetSync(api: Api, platform: PlatformAdapter, ledger: AssetLedger) {
  /** Point every asset at the server's copy of its file. */
  const rewrite = (remoteId: string, doc: RuneDocument): RuneDocument => {
    let changed = false;
    const assets = { ...doc.assets };
    for (const asset of storedAssets(doc)) {
      const file = ledger.file(remoteId, asset.storage.sha256);
      if (!file || file.sha256 === asset.storage.sha256) continue;
      changed = true;
      assets[asset.id] = {
        ...asset,
        storage: { ...asset.storage, ...file, key: `local/${file.sha256}` },
      } as StoredAsset;
    }
    return changed ? { ...doc, assets } : doc;
  };

  async function uploadOne(remoteId: string, sha: string): Promise<ApiError | undefined> {
    const blob = await platform.blobs.get(sha);
    // Nothing to send: the server may still have it, and the document stays as it is.
    if (!blob) return undefined;
    const res = await api.projects.uploadAsset(remoteId, blob.bytes, blob.mime);
    if (!res.ok) return res.error;
    const { sha256, mime, bytes, width, height } = res.data;
    const file: ServerFile = {
      sha256,
      mime,
      bytes,
      ...(width != null && { width }),
      ...(height != null && { height }),
    };
    ledger.record(remoteId, sha, file);
    // The server's copy points at itself, for when this document is later read back.
    ledger.record(remoteId, sha256, file);
    return undefined;
  }

  return {
    rewrite,

    /** Upload whatever the server is missing for this document. */
    async push(remoteId: string, doc: RuneDocument): Promise<Prepared> {
      const tenant = ledger.tenantOf(remoteId);
      const unconfirmed: string[] = [];
      for (const sha of new Set(storedAssets(doc).map((a) => a.storage.sha256))) {
        if (ledger.file(remoteId, sha)) continue;
        if (ledger.knows(tenant, sha)) {
          unconfirmed.push(sha);
          continue;
        }
        const error = await uploadOne(remoteId, sha);
        if (error) return { ok: false, error };
      }
      return { ok: true, document: rewrite(remoteId, doc), unconfirmed };
    },

    /**
     * After the document is saved, the server links files it already holds. Check that it did;
     * upload the ones it did not. Returns true when the document must be sent again.
     */
    async confirm(remoteId: string, shas: string[]): Promise<boolean | ApiError> {
      let resend = false;
      for (const sha of shas) {
        const res = await api.projects.getAsset(remoteId, sha);
        if (res.ok) {
          const blob = await platform.blobs.get(sha);
          ledger.record(remoteId, sha, {
            sha256: sha,
            mime: blob?.mime ?? "application/octet-stream",
            bytes: res.data.byteLength,
          });
          continue;
        }
        if (res.error.kind !== "not_found") return res.error;
        const error = await uploadOne(remoteId, sha);
        if (error) return error;
        resend = true;
      }
      return resend;
    },

    /** Fetch the files this browser does not have. `missing` counts files the server lost. */
    async pull(
      remoteId: string,
      doc: RuneDocument,
    ): Promise<{ ok: true; missing: number } | { ok: false; error: ApiError }> {
      let missing = 0;
      const tenant = ledger.tenantOf(remoteId);
      for (const asset of storedAssets(doc)) {
        const { sha256, mime } = asset.storage;
        if (await platform.blobs.has(sha256)) {
          ledger.know(tenant, sha256);
          continue;
        }
        const res = await api.projects.getAsset(remoteId, sha256);
        if (!res.ok) {
          if (res.error.kind !== "not_found") return { ok: false, error: res.error };
          missing++;
          continue;
        }
        const bytes = new Uint8Array(res.data);
        if ((await sha256Hex(bytes)) !== sha256) {
          return {
            ok: false,
            error: {
              kind: "server",
              status: 0,
              code: "asset_corrupt",
              message: "A downloaded file did not match its checksum.",
            },
          };
        }
        await platform.blobs.put(bytes, mime);
        ledger.record(remoteId, sha256, { sha256, mime, bytes: bytes.byteLength });
      }
      return { ok: true, missing };
    },
  };
}

export type AssetSync = ReturnType<typeof createAssetSync>;
