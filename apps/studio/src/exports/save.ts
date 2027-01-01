/**
 * The one way out for files made from a design: saves the file and notes where it came from. A list
 * in ways-out.test.ts names every other place that saves something, and why it is not noted.
 */
import { outputPages, type RuneDocument } from "@rune/document";
import type { TargetFile } from "../composition/export/file.ts";
import { reportError } from "../engine/errors.ts";
import { getPlatform } from "../platform/index.ts";
import { markerOf } from "./mark.ts";
import { Pieces, type Prints, printsOf, short } from "./prints.ts";
import { type Export, keepExport, MAX_PARTS, plain } from "./record.ts";

export interface Origin {
  /** As it was when the file was made. */
  doc: RuneDocument;
  /** The pages or the film it shows. None: the whole project. */
  parts?: readonly string[];
  /** In words; the ending of the file when there is none. */
  format?: string;
  /** For a ZIP: the page of each file in it, by path. */
  partOf?: ReadonlyMap<string, string>;
}

const endingOf = (name: string) => /\.([^./]{1,12})$/.exec(name)?.[1]?.toUpperCase() ?? "";

type Known = Pick<Prints, "inside"> & { hash: string; size: number };

async function describe({ doc, ...from }: Origin, name: string, known: Known): Promise<Export> {
  const nameOf = (id: string) => (doc.pages[id] ?? doc.compositions?.[id])?.name;
  const named = (from.parts ?? []).filter((id) => nameOf(id));
  const shown = named.length > MAX_PARTS ? [] : named;
  // A page that is added later belongs to a file that shows all of them.
  const whole =
    shown.length === 0 || (shown.length > 1 && outputPages(doc).every((id) => shown.includes(id)));
  const inside = known.inside.map((file) => {
    const part = shown.indexOf(from.partOf?.get(file.name) ?? "");
    return { hash: file.hash, name: plain(file.name), ...(part >= 0 && { part }) };
  });
  const mark = markerOf(doc);
  const parts: Export["parts"] = [];
  for (const [i, id] of shown.entries()) {
    const alone = inside.some((file) => file.part === i);
    parts.push({ id, name: plain(nameOf(id) ?? ""), ...(alone && { mark: await mark([id]) }) });
  }
  return {
    v: 1,
    hash: known.hash,
    name: plain(name),
    size: known.size,
    format: from.format ?? endingOf(name),
    at: new Date().toISOString(),
    project: { id: doc.id, name: plain(doc.meta.name) },
    parts,
    mark: await mark(whole ? [] : shown),
    whole,
    ...(inside.length > 0 && { inside }),
  };
}

let last: Promise<void> = Promise.resolve();
/** Once the exports so far are noted. */
export const exportsNoted = (): Promise<void> => last;

/** One after another, behind the work. Nobody waits for it, and nothing fails with it. */
function note(origin: Origin, name: string, known: () => Promise<Known | null>): void {
  last = last
    .then(async () => {
      const found = await known();
      if (found) await keepExport(await describe(origin, name, found));
    })
    .catch((error) => void reportError(error, "list of exports"));
}

export async function saveExport(blob: Blob, name: string, origin: Origin): Promise<void> {
  await getPlatform().files.save(blob, name);
  note(origin, name, async () => {
    const { sha256, inside } = await printsOf(blob, /\.zip$/i.test(name));
    return { hash: short(sha256), size: blob.size, inside };
  });
}

/** For a film, which may be larger than the memory: its pieces are noted on their way out. */
export function notedFile(file: TargetFile, name: string, origin: Origin): TargetFile {
  let pieces: Pieces | null = new Pieces();
  const follow = (step: (to: Pieces) => void) => {
    try {
      if (pieces) step(pieces);
    } catch {
      // The film goes on without its note.
      pieces = null;
    }
  };
  return {
    ...file,
    write(data, position) {
      follow((p) => p.write(data, position));
      return file.write(data, position);
    },
    restart() {
      follow((p) => p.restart());
      return file.restart();
    },
    async finish(type) {
      const saved = await file.finish(type);
      const made = pieces;
      if (saved && made) {
        note(origin, name, async () => {
          const hash = await made.done();
          return hash === null ? null : { hash, size: made.size, inside: [] };
        });
      }
      return saved;
    },
  };
}
