/**
 * The files that left this device from a project, so that one can be recognised later. Only what
 * says where a file came from is kept, never what is in it (ADR-0054).
 *
 * One record for each export and project, so that two windows never write over each other's list.
 */
import { z } from "zod";
import { getPlatform } from "../platform/index.ts";

export const EXPORTS = "exports";
/** The oldest go first. */
export const MAX_EXPORTS = 500;
/** With those inside ZIPs. */
const MAX_FILES = 10_000;
/** A file that shows more pages than this is noted as one of the whole project. */
export const MAX_PARTS = 2000;
/** The list is looked through after this many exports, not after each. */
export const LOOK_EVERY = 20;

const Hash = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const Name = z.string().max(200);
const Id = z.string().regex(/^[a-z]_[A-Za-z0-9]{1,40}$/);

const ExportSchema = z.object({
  v: z.literal(1),
  hash: Hash,
  name: Name,
  size: z.number().int().min(0),
  format: z.string().max(40),
  at: z.iso.datetime(),
  project: z.object({ id: Id, name: Name }),
  /** The pages or the film it shows. None: the project itself. */
  parts: z.array(z.object({ id: Id, name: Name, mark: Hash.optional() })).max(MAX_PARTS),
  /** How the design looked, see mark.ts: `parts` together, or the whole project. */
  mark: Hash,
  whole: z.boolean(),
  /** What was in the ZIP: hash, name and, where it shows one page, which of `parts`. */
  inside: z
    .array(z.object({ hash: Hash, name: Name, part: z.number().int().min(0).optional() }))
    .max(2000)
    .optional(),
});
export type Export = z.infer<typeof ExportSchema>;

/**
 * A name as it may stand in a record. Somebody may call a file by its hash, and 64 such digits
 * anywhere in a record keep a stored file from being cleaned up.
 */
export const plain = (text: string): string =>
  text.replace(/[0-9a-f]{64}/g, (hash) => `${hash.slice(0, 12)}…`).slice(0, 200);

/** Newest first. What is damaged, or from a newer Rune, is passed over and stays where it is. */
async function stored(): Promise<{ key: string; value: Export }[]> {
  const all = await getPlatform().records.list(EXPORTS);
  return all
    .flatMap(({ key, value }) => {
      const read = ExportSchema.safeParse(value);
      return read.success ? [{ key, value: read.data }] : [];
    })
    .sort((a, b) => (a.value.at < b.value.at ? 1 : -1));
}
export const listExports = async (): Promise<Export[]> => (await stored()).map((r) => r.value);

let left = 0;
export async function keepExport(made: Export): Promise<void> {
  const { records } = getPlatform();
  await records.put(
    EXPORTS,
    `${made.hash}-${made.project.id.slice(-20)}`,
    ExportSchema.parse(made),
  );
  if (left-- > 0) return;
  let files = 0;
  let count = 0;
  for (const { key, value } of await stored()) {
    files += 1 + (value.inside?.length ?? 0);
    if (++count > MAX_EXPORTS || files > MAX_FILES) await records.remove(EXPORTS, key);
  }
  left = LOOK_EVERY - 1;
}

/** All of it, also what cannot be read. */
export async function forgetExports(): Promise<void> {
  const { records } = getPlatform();
  for (const { key } of await records.list(EXPORTS)) await records.remove(EXPORTS, key);
}
