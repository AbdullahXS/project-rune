import type { RuneDocument } from "@rune/document";

export interface ProjectSummary {
  id: string;
  name: string;
  kind: RuneDocument["meta"]["kind"];
  /** ISO time of the last write through the persistence layer (not `meta.updatedAt`). */
  updatedAt: string;
  pageCount: number;
}

export interface PlatformAdapter {
  projects: {
    list(): Promise<ProjectSummary[]>;
    /** Raw stored value (unvalidated) so a damaged project can still be offered for recovery. */
    get(id: string): Promise<unknown | undefined>;
    put(doc: RuneDocument): Promise<void>;
    remove(id: string): Promise<void>;
  };
  files: {
    save(blob: Blob, suggestedName: string): Promise<void>;
    open(accept: string[]): Promise<File | null>;
  };
}
