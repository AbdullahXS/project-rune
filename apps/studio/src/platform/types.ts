import type { RuneDocument, VisualDNA } from "@rune/document";
import type { FileProgress } from "./hash.ts";

/**
 * Link between a local project and its cloud copy. Absent on local-only projects and on every
 * project stored before cloud sync existed, so readers must treat it as optional.
 */
export interface CloudLink {
  /** Backend project id. */
  remoteId: string;
  /** Cloud revision this local copy was last in sync with (sent as `base_revision`). */
  baseRevision: number;
  /** ISO time of the last successful push or pull. */
  lastSyncedAt: string;
  /** Local edits exist that the cloud does not have yet. */
  dirtySinceSync: boolean;
  /** Incremented on every local write of a linked project; lets a push detect edits made while it ran. */
  changeSeq: number;
  /** The cloud moved on while this copy had unsynced edits; needs an explicit resolution. */
  conflict?: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  kind: RuneDocument["meta"]["kind"];
  /** Absent on projects without one and on summaries stored before there were any. */
  workspace?: string;
  /** ISO time of the last write through the persistence layer (not `meta.updatedAt`). */
  updatedAt: string;
  pageCount: number;
  cloud?: CloudLink;
}

/** A saved brand identity (Visual DNA) that can be applied to any project. */
export interface BrandKit {
  id: string;
  name: string;
  /** Stored as written; callers validate with `VisualDNASchema` before use (storage is a trust boundary). */
  dna: VisualDNA;
  createdAt: string;
  updatedAt: string;
}

/** A write failed for want of space; the message says what to do about it. */
export class StorageFullError extends Error {
  constructor() {
    super(
      "There is not enough free space on this device to store this file. Free some space, then try again.",
    );
    this.name = "StorageFullError";
  }
}

/** Raw bytes of an imported image or font, addressed by the SHA-256 of their content. */
export interface StoredBlob {
  sha256: string;
  mime: string;
  bytes: Uint8Array;
}

export interface BlobInfo {
  sha256: string;
  mime: string;
  size: number;
}

export interface BlobStore {
  /** Idempotent: the same bytes are stored once. */
  put(bytes: Uint8Array, mime: string): Promise<BlobInfo>;
  get(sha256: string): Promise<StoredBlob | undefined>;
  /**
   * `put` for footage and sound: the file is hashed and stored in pieces, never held whole in
   * memory. Stored completely or not at all. `sha256` may be given by a caller that has just
   * computed it from this very file.
   */
  putFile(
    file: Blob,
    mime: string,
    options?: FileProgress & { sha256?: string },
  ): Promise<BlobInfo>;
  /** A stored file of any kind, without reading it into memory where the platform allows. */
  getFile(sha256: string): Promise<Blob | undefined>;
  has(sha256: string): Promise<boolean>;
  /**
   * Deletes blobs that no stored project or brand kit mentions and that are not in `keep`.
   * Does nothing (returns 0) while any editor is open in this browser, because its undo
   * history may still need a blob the saved document no longer references.
   */
  collectGarbage(keep?: Iterable<string>): Promise<number>;
  /** Marks an editor as open until the returned function is called. */
  holdForEditor(): () => void;
}

export interface StorageInfo {
  /** Bytes used and available to this app, when the platform can say. */
  usage?: number;
  quota?: number;
  /** The platform will not evict the data under storage pressure. */
  persisted: boolean;
}

export interface VersionInfo {
  id: string;
  /** ISO time. */
  at: string;
  /** Given by a person; empty for automatic versions. */
  label: string;
  /** `restore`: how the project was right before an earlier version replaced it. */
  reason: "auto" | "manual" | "restore";
  pages: number;
  /** Bytes stored. */
  size: number;
  /** Hashes of the pictures and fonts it uses, which must outlive it. */
  files: string[];
}

/** Earlier versions of a project, on this device. They go with the project. */
export interface VersionStore {
  /** Newest first. */
  list(projectId: string): Promise<VersionInfo[]>;
  /** The stored document, unvalidated. */
  get(projectId: string, id: string): Promise<unknown | undefined>;
  add(
    doc: RuneDocument,
    info: { reason: VersionInfo["reason"]; label?: string; at?: string },
  ): Promise<VersionInfo>;
  rename(projectId: string, id: string, label: string): Promise<void>;
  remove(projectId: string, ids: readonly string[]): Promise<void>;
}

export interface PlatformAdapter {
  blobs: BlobStore;
  storage: {
    info(): Promise<StorageInfo>;
    /** Asks for the data to be kept. Resolves to whether it now is. */
    persist(): Promise<boolean>;
  };
  projects: {
    list(): Promise<ProjectSummary[]>;
    /** Raw stored value (unvalidated) so a damaged project can still be offered for recovery. */
    get(id: string): Promise<unknown | undefined>;
    /**
     * Writes the document and its summary. A linked project keeps its link and is marked dirty,
     * unless `cloud` is given: a `CloudLink` replaces the link, `null` removes it.
     */
    put(doc: RuneDocument, options?: { cloud?: CloudLink | null }): Promise<void>;
    getSummary(id: string): Promise<ProjectSummary | undefined>;
    /** Atomic read-modify-write of the link (return `null` to unlink). No-op for unknown projects. */
    updateCloud(
      id: string,
      update: (summary: ProjectSummary) => CloudLink | null | undefined,
    ): Promise<ProjectSummary | undefined>;
    remove(id: string): Promise<void>;
  };
  /** One earlier version per project, the last that opened without problems. Goes with the project. */
  backups: {
    get(id: string): Promise<unknown | undefined>;
    put(doc: RuneDocument): Promise<void>;
  };
  versions: VersionStore;
  kits: {
    /** Newest first. */
    list(): Promise<BrandKit[]>;
    get(id: string): Promise<BrandKit | undefined>;
    put(kit: BrandKit): Promise<void>;
    remove(id: string): Promise<void>;
  };
  /**
   * Where the app owns its window: waits for `ready` before closing it. When that answers false,
   * the person is asked first. Browsers have an event of their own for this.
   */
  beforeClose?(ready: () => Promise<boolean>): () => void;
  /** Where Rune is installed as an app: newer versions of it. */
  updates?: {
    current(): Promise<string>;
    /** The newer version, or null. */
    check(): Promise<string | null>;
    /** Fetches and installs what `check` found. The app closes and opens again. */
    install(onPercent: (percent: number) => void): Promise<void>;
  };
  files: {
    save(blob: Blob, suggestedName: string): Promise<void>;
    open(accept: string[]): Promise<File | null>;
  };
}
