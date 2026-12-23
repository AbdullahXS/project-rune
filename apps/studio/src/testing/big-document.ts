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

/** Many device-sized frames on one canvas, for the pan and zoom measurement. */
export async function seedFrames(frames = 40, perFrame = 49) {
  const doc = createDocument({ name: "Frames", kind: "ui" });
  const ops: Operation[] = [];
  const first = doc.pageOrder[0]!;
  for (let f = 0; f < frames; f++) {
    const pageId = f === 0 ? first : createId("p");
    const rootId = f === 0 ? doc.pages[first]!.rootId : createId("n");
    if (f > 0) {
      ops.push({
        type: "page.add",
        params: {
          pageId,
          rootId,
          name: `Screen ${f}`,
          slug: `screen-${f}`,
          artboard: { width: 390, height: 844 },
        },
      });
    } else {
      ops.push({
        type: "page.update",
        params: { pageId, artboard: { width: 390, height: 844 } },
      });
    }
    const section = createId("n");
    ops.push({
      type: "node.insert",
      params: {
        parentId: rootId,
        node: {
          id: section,
          type: "section",
          style: { base: { gap: 2, paddingTop: 16, paddingLeft: 16 } },
        },
      },
    });
    for (let i = 0; i < perFrame; i++) {
      ops.push({
        type: "node.insert",
        params: {
          parentId: section,
          node: {
            type: "text",
            props: { text: `Screen ${f} row ${i}` },
            style: { base: { fontSize: 12 } },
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
