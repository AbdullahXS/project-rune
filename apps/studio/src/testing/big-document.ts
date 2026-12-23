/** A large project for the latency check in `e2e/performance.spec.ts`. Not part of the app. */
import { commit, createDocument, createId, type Operation } from "@rune/document";
import { getPlatform } from "../platform/index.ts";

export async function seedBigProject(sections = 40, perSection = 49) {
  const doc = createDocument({ name: "Big" });
  const rootId = doc.pages[doc.pageOrder[0]!]!.rootId;
  const ops: Operation[] = [];
  for (let s = 0; s < sections; s++) {
    const id = createId("n");
    ops.push({
      type: "node.insert",
      params: { parentId: rootId, node: { id, type: "section", style: { base: { gap: 4 } } } },
    });
    for (let i = 0; i < perSection; i++) {
      ops.push({
        type: "node.insert",
        params: {
          parentId: id,
          node: {
            type: "text",
            props: { text: `Row ${s}.${i}` },
            style: { base: { fontSize: 14, paddingTop: 2 } },
          },
        },
      });
    }
  }
  const result = commit(doc, ops, { actor: "user" });
  if (!result.ok) throw new Error(result.error.message);
  await getPlatform().projects.put(result.doc);
  return { id: result.doc.id, nodes: Object.keys(result.doc.nodes).length };
}
