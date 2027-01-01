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

const unpack = async (packed: Uint8Array): Promise<unknown> =>
  JSON.parse(new TextDecoder().decode(await through(packed, new DecompressionStream("gzip"))));

const infoOf = (
  doc: RuneDocument,
  rest: Pick<VersionInfo, "id" | "at" | "label" | "reason" | "size">,
): VersionInfo => {
  const files = new Set<string>();
  referencedHashes(doc.assets, files);
  return { ...rest, pages: doc.pageOrder.length, files: [...files] };
};

/**
 * The list of a project from its version documents, for a list that cannot be read. The names are
 * lost, and which ones a person made: all count as theirs, so that none is cleaned away.
 */
export async function listAgain(
  projectId: string,
  keys: readonly string[],
  readDocument: VersionRecords["readDocument"],
): Promise<VersionInfo[]> {
  const start = versionKey(projectId, "");
  const found: VersionInfo[] = [];
  for (const key of keys) {
    if (!key.startsWith(start)) continue;
    try {
      const packed = await readDocument(key);
      if (!packed) continue;
      const doc = (await unpack(packed)) as RuneDocument;
      const id = key.slice(start.length);
      const { updatedAt: at } = doc.meta;
      found.push(infoOf(doc, { id, at, label: "", reason: "manual", size: packed.length }));
    } catch {
      // This one is damaged itself.
    }
  }
  return found.sort((a, b) => (a.at < b.at ? 1 : -1));
}

export function createVersionStore(records: VersionRecords): VersionStore {
  const list = async (projectId: string) => (await records.readList(projectId)) ?? [];
  return {
    list,
    async get(projectId, id) {
      const packed = await records.readDocument(versionKey(projectId, id));
      return packed && unpack(packed);
    },
    async add(doc: RuneDocument, { label = "", reason, at = new Date().toISOString() }) {
      const bytes = new TextEncoder().encode(JSON.stringify(doc));
      const packed = await through(bytes, new CompressionStream("gzip"));
      const info = infoOf(doc, { id: createId("v"), at, label, reason, size: packed.length });
      return records.exclusive(async () => {
        // The document first: a crash in between leaves an unlisted record, never an empty entry.
        await records.writeDocument(versionKey(doc.id, info.id), packed);
        // A list made again from the documents has this one already.
        const others = (await list(doc.id)).filter((v) => v.id !== info.id);
        await records.writeList(doc.id, [info, ...others]);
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
