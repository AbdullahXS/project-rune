/** One design, many records: a document with the pages repeated for each row of its data. */
import { outputPages, type Page, type RuneDocument, type RuneNode } from "@rune/document";

export const recordCount = (doc: RuneDocument): number => doc.data?.rows.length ?? 0;

/** Pages of the chosen records, in order. Parent pages stay shared. */
export function mergeRecords(
  doc: RuneDocument,
  records: readonly number[],
  /** Column that names the pages, and with them the files made of them. */
  nameBy?: string,
): RuneDocument {
  if (!doc.data) return doc;
  const nodes = { ...doc.nodes };
  const column = nameBy === undefined ? -1 : doc.data.columns.indexOf(nameBy);
  const nameOf = (page: Page, record: number) => {
    const own = doc.data?.rows[record]?.[column]?.replace(/\s+/g, " ").trim().slice(0, 80);
    if (own) return originals.length > 1 ? `${own} ${page.name}` : own;
    return records.length > 1 ? `${page.name} ${record + 1}` : page.name;
  };
  const pages: Record<string, Page> = {};
  const pageOrder: string[] = [];
  const flows = { ...doc.flows };
  const originals = outputPages(doc);
  for (const page of Object.values(doc.pages)) if (page.role) pages[page.id] = page;
  for (const [nth, record] of records.entries()) {
    const suffix = nth === 0 ? "" : `m${record}`;
    const made = new Set<string>();
    const copy = (id: string, parentId: string | null) => {
      const node = doc.nodes[id];
      if (!node) return;
      made.add(id);
      nodes[`${id}${suffix}`] = {
        ...node,
        id: `${id}${suffix}`,
        parentId: parentId === null ? null : `${parentId}${suffix}`,
        children: node.children.map((child) => `${child}${suffix}`),
      } as RuneNode;
      for (const child of node.children) copy(child, id);
    };
    for (const [i, pageId] of originals.entries()) {
      const page = doc.pages[pageId]!;
      const id = `${pageId}${suffix}`;
      copy(page.rootId, null);
      pages[id] = {
        ...page,
        id,
        rootId: `${page.rootId}${suffix}`,
        name: nameOf(page, record),
        slug: suffix ? `${page.slug || "page"}-${record + 1}` : page.slug,
        // Each record is a piece of its own and counts its pages from the start.
        ...(i === 0 && nth > 0 && !page.numbering && { numbering: { start: 1 } }),
        record,
      } as Page;
      pageOrder.push(id);
    }
    if (!suffix) continue;
    for (const flow of Object.values(doc.flows ?? {})) {
      if (!flow.boxes.every((box) => made.has(box))) continue;
      const id = `${flow.id}${suffix}`;
      flows[id] = { id, boxes: flow.boxes.map((box) => `${box}${suffix}`) };
    }
  }
  return { ...doc, nodes, pages, pageOrder, ...(doc.flows && { flows }) };
}
