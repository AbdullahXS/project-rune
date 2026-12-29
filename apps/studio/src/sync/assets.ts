/**
 * Images and fonts travel with their project: uploaded before the document that names them, and
 * downloaded (verified) before a downloaded document is stored.
 *
 * The server re-encodes rasters to strip metadata, so an uploaded file can come back with a
 * different hash. The local document is never rewritten for that; the ledger remembers
 * local hash -> server copy and only the outgoing document refers to the server's.
 *
 * Footage and sound above the server's upload limit (or refused by it) stay on this device: the
 * project syncs without them, and the ledger remembers which they are.
 */
import { type Asset, type AssetFile, assetFiles, type RuneDocument } from "@rune/document";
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
  /** Files of a project that are only on this device: remote id -> hash -> why. */
  local: Record<string, Record<string, LocalOnlyReason>>;
}

export type LocalOnlyReason = "too-large" | "refused";

/** The server's default, used when it does not say. */
export const DEFAULT_UPLOAD_LIMIT = 25 * 1024 * 1024;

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
      memory = {
        projects: parsed?.projects ?? {},
        known: parsed?.known ?? {},
        local: parsed?.local ?? {},
      };
    } catch {
      memory = { projects: {}, known: {}, local: {} };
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
    localOnly: (remoteId: string): Readonly<Record<string, LocalOnlyReason>> =>
      data().local[remoteId] ?? {},
    setLocalOnly(remoteId: string, sha: string, reason: LocalOnlyReason | null) {
      const all = data().local;
      if ((all[remoteId]?.[sha] ?? null) === reason) return;
      all[remoteId] ??= {};
      if (reason) all[remoteId][sha] = reason;
      else delete all[remoteId][sha];
      save();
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

/** Every file once; one that something needs whole is not counted as large. */
function storedFiles(doc: RuneDocument): AssetFile[] {
  const files = new Map<string, AssetFile>();
  for (const file of Object.values(doc.assets).flatMap(assetFiles)) {
    if (!files.get(file.sha256) || !file.large) files.set(file.sha256, file);
  }
  return [...files.values()];
}

type StoredAsset = Extract<RuneDocument["assets"][string], { storage: unknown }>;

function storedAssets(doc: RuneDocument): StoredAsset[] {
  return Object.values(doc.assets).filter((a): a is StoredAsset => "storage" in a);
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
    const moved = <T extends { sha256: string }>(storage: T): T => {
      const file = ledger.file(remoteId, storage.sha256);
      if (!file || file.sha256 === storage.sha256) return storage;
      changed = true;
      return { ...storage, ...file, key: `local/${file.sha256}` };
    };
    for (const asset of storedAssets(doc)) {
      const layers = asset.kind === "image" ? asset.layers : undefined;
      assets[asset.id] = {
        ...asset,
        storage: moved(asset.storage),
        ...(layers && { layers: { ...layers, original: moved(layers.original) } }),
      } as StoredAsset;
    }
    for (const asset of Object.values(assets)) {
      const proof = asset.credit?.proof;
      const file = proof && ledger.file(remoteId, proof.sha256);
      if (!file || file.sha256 === proof.sha256) continue;
      changed = true;
      const { sha256, bytes } = file;
      const mime = file.mime as typeof proof.mime;
      const credit = {
        ...asset.credit,
        proof: { ...proof, sha256, bytes, mime, key: `local/${sha256}` },
      };
      assets[asset.id] = { ...asset, credit } as Asset;
    }
    return changed ? { ...doc, assets } : doc;
  };

  let limit: number | undefined;
  async function uploadLimit(): Promise<number> {
    if (limit !== undefined) return limit;
    const res = await api.capabilities?.();
    if (!res?.ok) return DEFAULT_UPLOAD_LIMIT;
    limit = res.data.max_upload_bytes;
    return limit;
  }
  /** Refused since this page loaded; asked again only by a later one, whose server may differ. */
  const refused = new Set<string>();

  /** Sends one file. A media file the server will not take is left here, which is no error. */
  async function uploadOne(
    remoteId: string,
    sha: string,
    media: boolean,
  ): Promise<ApiError | undefined> {
    const blob = await platform.blobs.get(sha);
    // Nothing to send: the server may still have it, and the document stays as it is.
    if (!blob) return undefined;
    const res = await api.projects.uploadAsset(remoteId, blob.bytes, blob.mime);
    if (!res.ok) {
      if (!media || (res.error.status !== 413 && res.error.status !== 415)) return res.error;
      refused.add(`${remoteId}:${sha}`);
      ledger.setLocalOnly(remoteId, sha, "refused");
      return undefined;
    }
    ledger.setLocalOnly(remoteId, sha, null);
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
      for (const { sha256: sha, bytes, large: media } of storedFiles(doc)) {
        if (ledger.file(remoteId, sha)) continue;
        if (media) {
          if (bytes > (await uploadLimit())) {
            ledger.setLocalOnly(remoteId, sha, "too-large");
            continue;
          }
          if (refused.has(`${remoteId}:${sha}`)) continue;
        }
        if (ledger.knows(tenant, sha)) {
          unconfirmed.push(sha);
          continue;
        }
        const error = await uploadOne(remoteId, sha, media);
        if (error) return { ok: false, error };
      }
      return { ok: true, document: rewrite(remoteId, doc), unconfirmed };
    },

    /**
     * After the document is saved, the server links files it already holds. Check that it did;
     * upload the ones it did not. Returns true when the document must be sent again.
     */
    async confirm(
      remoteId: string,
      shas: string[],
      /** Which of them are footage or sound. */
      media: ReadonlySet<string> = new Set(),
    ): Promise<boolean | ApiError> {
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
        const error = await uploadOne(remoteId, sha, media.has(sha));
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
      for (const { sha256, mime, large } of storedFiles(doc)) {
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
        if (large) {
          await platform.blobs.putFile(new Blob([bytes]), mime, { sha256 });
        } else await platform.blobs.put(bytes, mime);
        ledger.record(remoteId, sha256, { sha256, mime, bytes: bytes.byteLength });
      }
      return { ok: true, missing };
    },
  };
}

export type AssetSync = ReturnType<typeof createAssetSync>;
