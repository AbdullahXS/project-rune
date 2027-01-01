/** Answers "Which file is this?" from the list on this device. */
import { loadDocument, type RuneDocument } from "@rune/document";
import { getPlatform } from "../platform/index.ts";
import { markerOf } from "./mark.ts";
import { type Prints, short } from "./prints.ts";
import { type Export, listExports } from "./record.ts";

export interface Answer {
  /** The project, by the name it has now where it is still here. */
  project: { id: string; name: string };
  /** The page or film, by its name now. Empty: the whole project. */
  parts: string[];
  file: Pick<Export, "name" | "format" | "size" | "at">;
  /** Its path in the ZIP that is `file`. */
  inside?: string;
  /** `gone`: the project is not on this device. `removed`: the page is not in it any more. */
  state: "same" | "changed" | "removed" | "gone" | "unreadable";
}

/** Newest first, one for each project. */
export async function whichFile({ sha256, pieces }: Prints): Promise<Answer[]> {
  const asked = new Set([short(sha256), pieces]);
  const answers = new Map<string, Answer>();
  for (const made of await listExports()) {
    const { id } = made.project;
    if (answers.has(id)) continue;
    const packed = asked.has(made.hash)
      ? undefined
      : made.inside?.find((file) => asked.has(file.hash));
    if (packed || asked.has(made.hash)) answers.set(id, await answer(made, packed));
  }
  return [...answers.values()];
}

async function answer(
  made: Export,
  packed: NonNullable<Export["inside"]>[number] | undefined,
): Promise<Answer> {
  const one = packed?.part === undefined ? undefined : made.parts[packed.part];
  const shown = one ? [one] : made.parts;
  const out: Answer = {
    project: made.project,
    parts: shown.map((p) => p.name),
    file: made,
    ...(packed && { inside: packed.name }),
    state: "gone",
  };
  const raw = await getPlatform().projects.get(made.project.id);
  if (raw === undefined) return out;
  const loaded = loadDocument(raw);
  if (!loaded.ok) return { ...out, state: "unreadable" };
  const { doc } = loaded;
  out.project = { id: doc.id, name: doc.meta.name };
  const now = shown.map((p) => (doc.pages[p.id] ?? doc.compositions?.[p.id])?.name);
  out.parts = shown.map((p, i) => now[i] ?? p.name);
  if (now.length === 1 && now[0] === undefined) return { ...out, state: "removed" };
  const [mark, about] = one ? [one.mark, [one.id]] : [made.mark, shown.map((p) => p.id)];
  const same = async (design: RuneDocument) =>
    (await markerOf(design)(!one && made.whole ? [] : about)) === mark;
  // Reading may fill in what an open project does not hold, so it is compared as stored as well.
  const kept = raw as RuneDocument;
  const unchanged =
    (kept.schemaVersion === doc.schemaVersion && (await same(kept))) || (await same(doc));
  return { ...out, state: unchanged ? "same" : "changed" };
}
