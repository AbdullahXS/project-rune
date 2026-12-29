/** Makes the files of a new version from the designs as they are now, one after the other. */
import type { RuneDocument } from "@rune/document";
import type { ApiResult } from "../../api/errors.ts";
import { errorMessage } from "../../api/messages.ts";
import type { DeliveryDetail, DeliverySource, OutdatedFile } from "../../api/production.ts";

export interface Made {
  draftId: string;
  /** The sent file and the delivery it was sent with. */
  oldDelivery: string;
  oldItem: string;
  name: string;
  file: File | null;
  /** Why there is no file. */
  problem: string | null;
}

export interface Todo {
  draftId: string;
  oldDelivery: string;
  itemId: string;
  name: string;
}

/** What still has to be made for these drafts. */
export const todoOf = (drafts: DeliveryDetail[]): Todo[] =>
  drafts.flatMap((d) =>
    d.replaces_id
      ? d.missing.map((m) => ({
          draftId: d.id,
          oldDelivery: d.replaces_id as string,
          itemId: m.item_id,
          name: m.name,
        }))
      : [],
  );

/** Chosen files that need a draft, and drafts somebody has begun already. */
export function plan(files: OutdatedFile[]): { start: string[]; drafts: string[] } {
  return {
    start: files.filter((f) => !f.draft_id).map((f) => f.item_id),
    drafts: [...new Set(files.flatMap((f) => (f.draft_id ? [f.draft_id] : [])))],
  };
}

export interface NewFile {
  file: File;
  preview: Blob | null;
}

export interface Tools {
  source: (delivery: string, item: string) => Promise<ApiResult<DeliverySource>>;
  open: (projectId: string, document: unknown) => Promise<RuneDocument>;
  render: (doc: RuneDocument, source: DeliverySource) => Promise<NewFile>;
  add: (todo: Todo, made: NewFile, source: DeliverySource) => Promise<ApiResult<unknown>>;
}

/** The design may be saved by somebody while its files are made: then they are made once more. */
const TRIES = 3;

async function makeOne(todo: Todo, tools: Tools, designs: Map<string, RuneDocument>) {
  for (let attempt = 1; ; attempt++) {
    const got = await tools.source(todo.oldDelivery, todo.itemId);
    if (!got.ok) throw new Error(errorMessage(got.error));
    const source = got.data;
    const key = `${source.project_id}:${source.revision}`;
    const doc = designs.get(key) ?? (await tools.open(source.project_id, source.document));
    designs.set(key, doc);
    const made = await tools.render(doc, source);
    const added = await tools.add(todo, made, source);
    if (added.ok) return made.file;
    if (added.error.code !== "design_moved" || attempt === TRIES)
      throw new Error(errorMessage(added.error));
  }
}

export async function makeFiles(
  todos: Todo[],
  tools: Tools,
  progress: (done: number) => void,
): Promise<Made[]> {
  const designs = new Map<string, RuneDocument>();
  const out: Made[] = [];
  for (const todo of todos) {
    progress(out.length);
    const made = {
      draftId: todo.draftId,
      oldDelivery: todo.oldDelivery,
      oldItem: todo.itemId,
      name: todo.name,
    };
    try {
      out.push({ ...made, file: await makeOne(todo, tools, designs), problem: null });
    } catch (e) {
      const problem = e instanceof Error ? e.message : "It couldn't be made.";
      out.push({ ...made, file: null, problem });
    }
  }
  progress(out.length);
  return out;
}

/** Names in a sentence, never more than a line of them. */
export function someNames(names: string[], most = 4): string {
  const shown = names.slice(0, most);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length < 2 ? shown.join("") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
}
