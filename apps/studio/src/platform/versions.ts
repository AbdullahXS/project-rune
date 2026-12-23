/** Earlier versions of a project on this device, on top of any store of records. */
import { createId, type RuneDocument } from "@rune/document";
import type { VersionInfo, VersionStore } from "./types.ts";
import { referencedHashes } from "./web-blobs.ts";

/**
 * One list per project in `history`, and one packed document per version in `versions`. The lists
 * name the files their versions use, so cleaning up unused files never has to unpack a version.
 */
export interface VersionRecords {
  readList(projectId: string): Promise<VersionInfo[] | undefined>;
  writeList(projectId: string, list: VersionInfo[]): Promise<void>;
  readDocument(key: string): Promise<Uint8Array | undefined>;
  writeDocument(key: string, bytes: Uint8Array): Promise<void>;
  removeDocument(key: string): Promise<void>;
  /** Runs one change of a list at a time. */
  exclusive<T>(work: () => Promise<T>): Promise<T>;
}

const through = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(
    await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer(),
  );

export const versionKey = (projectId: string, id: string) => `${projectId}_${id}`;

export function createVersionStore(records: VersionRecords): VersionStore {
  const list = async (projectId: string) => (await records.readList(projectId)) ?? [];
  return {
    list,
    async get(projectId, id) {
      const packed = await records.readDocument(versionKey(projectId, id));
      if (!packed) return undefined;
      const bytes = await through(packed, new DecompressionStream("gzip"));
      return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    },
    async add(doc: RuneDocument, { label = "", reason, at = new Date().toISOString() }) {
      const files = new Set<string>();
      referencedHashes(doc.assets, files);
      const bytes = new TextEncoder().encode(JSON.stringify(doc));
      const packed = await through(bytes, new CompressionStream("gzip"));
      const info: VersionInfo = {
        id: createId("v"),
        at,
        label,
        reason,
        pages: doc.pageOrder.length,
        size: packed.length,
        files: [...files],
      };
      return records.exclusive(async () => {
        // The document first: a crash in between leaves an unlisted record, never an empty entry.
        await records.writeDocument(versionKey(doc.id, info.id), packed);
        await records.writeList(doc.id, [info, ...(await list(doc.id))]);
        return info;
      });
    },
    rename: (projectId, id, label) =>
      records.exclusive(async () => {
        const all = await list(projectId);
        await records.writeList(
          projectId,
          all.map((v) => (v.id === id ? { ...v, label } : v)),
        );
      }),
    remove: (projectId, ids) =>
      records.exclusive(async () => {
        const all = await list(projectId);
        await records.writeList(
          projectId,
          all.filter((v) => !ids.includes(v.id)),
        );
        for (const id of ids) await records.removeDocument(versionKey(projectId, id));
      }),
  };
}
