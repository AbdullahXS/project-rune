/** Changes to the same file in all projects that hold it. */
import { commit, loadDocument, type Operation, type RuneDocument } from "@rune/document";
import { getPlatform } from "../platform/index.ts";
import { whileNotOpen } from "../sync/editor-lock.ts";
import type { InProject } from "./catalogue.ts";

/**
 * Asks for the operations of each project and stores them. A project that is open in an editor, or
 * was changed meanwhile, is left as it is; its name is returned.
 */
export async function changeProjects(
  places: readonly Pick<InProject, "id" | "name">[],
  opsFor: (doc: RuneDocument, id: string) => Operation[],
): Promise<string[]> {
  const { projects } = getPlatform();
  const left: string[] = [];
  for (const { id, name } of new Map(places.map((p) => [p.id, p])).values()) {
    let stored = false;
    const free = await whileNotOpen(async () => {
      const before = await projects.getSummary(id);
      const loaded = loadDocument(await projects.get(id));
      if (!loaded.ok) return;
      const ops = opsFor(loaded.doc, id);
      if (ops.length === 0) {
        stored = true;
        return;
      }
      const result = commit(loaded.doc, ops, { actor: "user" });
      if (!result.ok) return;
      stored = await projects.put(result.doc, {
        when: (now) => now?.updatedAt === before?.updatedAt && now?.copy === before?.copy,
      });
    }, id);
    if (!free || !stored) left.push(name);
  }
  return left;
}
