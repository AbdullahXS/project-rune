import type { Role, RuneDocument, VisualDNA } from "@rune/document";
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
  /** The role of this person in the organisation of the project; null in a project of their own. */
  role?: Role | null;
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
  /** Another one each time a version from the cloud takes the place of the stored one. */
  copy?: string;
  /** The open editor that wrote it last, when it was one. */
  by?: string;
  /** ISO time. It lies among the deleted projects, whole, until it is brought back or removed. */
  deletedAt?: string;
}

/**
 * Whether the stored project is still the one that was opened as `copy`. When a version from the
 * cloud has taken its place since, in any tab, nothing of the older design may go over it.
 */
export const sameCopy = (stored: ProjectSummary | undefined, copy: string | undefined): boolean =>
  !stored?.copy || stored.copy === copy;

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

/** What a clean-up did. */
export interface Cleanup {
  /** Files deleted. */
  removed: number;
  /**
   * Stored things that could not be read in full, as `collection/key`. Which files they need is
   * not known, so then nothing is deleted.
   */
  unreadable: string[];
}

/** Hashes by the id of the version that lists them. */
export type OnlyListed = ReadonlyMap<string, ReadonlySet<string>>;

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
  /** The hashes of all stored files, without reading one. */
  keys(): Promise<string[]>;
  /**
   * Deletes blobs that no stored project, brand kit or record mentions and that are not in `keep`.
   * Does nothing while something stored cannot be read, nor while any editor is open in this
   * browser, because its undo history may still need a blob the saved document no longer references.
   * `onlyListed`: files that an automatic version, by its id, lists without using them. That version
   * then does not keep them, unless it has been given a name since.
   */
  collectGarbage(keep?: Iterable<string>, onlyListed?: OnlyListed): Promise<Cleanup>;
  /** What a clean-up would call unreadable, without deleting anything. */
  unreadable(): Promise<string[]>;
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

/** Where a project is also kept, on a computer with the app. */
export interface ProjectFile {
  name: string;
  folder: string;
  /** `changed`: written by somebody else since. `missing`: moved, deleted, or its disk is not there. */
  now: "ready" | "changed" | "missing";
  /** `updatedAt` of the project that is in the file; null before it was written. */
  version: string | null;
}

/**
 * Small things of one's own that belong to no project: My assets, presets, templates. A file is kept
 * as long as its SHA-256 stands anywhere in a value.
 */
export interface RecordStore {
  /** The names that hold at least one record, those of a newer Rune too. */
  collections(): Promise<string[]>;
  /** A collection: lower-case letters, digits and `-`, at most 30. A key: letters, digits, `_`, `-`, at most 64. */
  list(collection: string): Promise<{ key: string; value: unknown }[]>;
  /** As it was stored; callers validate it before use (storage is a trust boundary). */
  get(collection: string, key: string): Promise<unknown | undefined>;
  /** `value` is plain JSON. */
  put(collection: string, key: string, value: unknown): Promise<void>;
  remove(collection: string, key: string): Promise<void>;
}

export interface Steps {
  signal: AbortSignal;
  /** Between 0 and 1. */
  onStep: (share: number) => void;
}

export interface PlatformAdapter {
  blobs: BlobStore;
  storage: {
    info(): Promise<StorageInfo>;
    /** Asks for the data to be kept. Resolves to whether it now is. */
    persist(): Promise<boolean>;
  };
  projects: {
    /** Without the deleted ones. */
    list(): Promise<ProjectSummary[]>;
    /** Those with `deletedAt`. Writing one with `put` brings it back. */
    deleted(): Promise<ProjectSummary[]>;
    /** `null` brings it back. No-op for unknown projects. */
    setDeleted(id: string, at: string | null): Promise<void>;
    /** Raw stored value (unvalidated) so a damaged project can still be offered for recovery. */
    get(id: string): Promise<unknown | undefined>;
    /**
     * Writes the document and its summary. A linked project keeps its link and is marked dirty,
     * unless `cloud` is given: a `CloudLink` replaces the link, `null` removes it. `when` is asked
     * in the same step: if it says no, nothing is written. `updatedAt`: when a project that comes
     * back from a backup was last changed; it counts only where none is stored yet. Resolves to whether it was written.
     */
    put(
      doc: RuneDocument,
      options?: {
        cloud?: CloudLink | null;
        when?: (stored: ProjectSummary | undefined) => boolean;
        updatedAt?: string;
        /** Which open editor writes. */
        by?: string;
      },
    ): Promise<boolean>;
    getSummary(id: string): Promise<ProjectSummary | undefined>;
    /** Atomic read-modify-write of the link (return `null` to unlink). No-op for unknown projects. */
    updateCloud(
      id: string,
      update: (summary: ProjectSummary) => CloudLink | null | undefined,
    ): Promise<ProjectSummary | undefined>;
    /** For good, with everything that belongs to it. */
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
  records: RecordStore;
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
    /**
     * Fetches and installs what `check` found. The app closes and opens again. False: the person
     * wants to finish something first.
     */
    install(onPercent: (percent: number) => void): Promise<void | false>;
    /** `install` only opens the page of the new version; the person installs it. */
    byHand?: boolean;
  };
  /** The workspace on this computer, with a backup of its own. Only in the Windows app. */
  workspaceFolder?: {
    /** Whether somebody ever opened it here. */
    kept(): Promise<boolean>;
    /** Shows its folder in the Explorer. */
    show(): Promise<void>;
    /** Asks for a file and writes all of it there. How many files were missing; null: cancelled. */
    backup(suggestedName: string, steps: Steps): Promise<number | null>;
    /** Asks for such a file. It takes the place of this workspace, which is put aside. False: cancelled. */
    restore(steps: Steps): Promise<boolean>;
  };
  /** Projects in `.rune` files of the person's choice. Only where the app may write one again unasked. */
  projectFiles?: {
    /** By project. */
    list(): Promise<Record<string, ProjectFile>>;
    /** Asks for a file and keeps the project there from now on. Its name, or null when cancelled. */
    choose(id: string, suggestedName: string): Promise<string | null>;
    /** `over`: also when somebody else changed the file. */
    write(id: string, file: Blob, version: string, over?: boolean): Promise<void>;
    /** The file stays, and Rune no longer writes it. */
    forget(id: string): Promise<void>;
  };
  files: {
    save(blob: Blob, suggestedName: string): Promise<void>;
    open(accept: string[]): Promise<File | null>;
  };
}
