import type { Issue } from "../integrity.ts";
import type { Page, RuneDocument } from "../schema/document.ts";
import type { RuneNode } from "../schema/nodes.ts";
import { tableProblem } from "../table/edit.ts";
import { canTake, flowKind } from "./flows.ts";
import { outputPages } from "./pages.ts";

const has = (record: object | undefined, key: string) =>
  record !== undefined && Object.hasOwn(record, key);

export function tableNodeIssues(node: RuneNode): Issue[] {
  if (node.type !== "frame") return [];
  const path = `nodes.${node.id}.props`;
  const out: Issue[] = [];
  const { table, contents, form } = node.props;
  const problem = table && tableProblem(table);
  if (problem) out.push({ code: "table", message: problem, path: `${path}.table` });
  if ((table || contents) && node.children.length > 0) {
    out.push({ code: "table", message: "A table cannot hold other elements", path });
  }
  if (table && contents) {
    out.push({
      code: "table",
      message: "A frame is a table or a list of contents, not both",
      path,
    });
  }
  if (form && (table || contents || node.children.length > 0)) {
    out.push({
      code: "form",
      message: "A form holds nothing but its own fields",
      path,
    });
  }
  return out;
}

export function editorialIssues(doc: RuneDocument): Issue[] {
  const out: Issue[] = [];
  const add = (code: string, message: string, path: string) => out.push({ code, message, path });
  if (outputPages(doc).length === 0) {
    add("parent-page", "A project needs a page that is not a parent page", "pages");
  }
  for (const page of Object.values(doc.pages)) {
    if (!page.parent) continue;
    const path = `pages.${page.id}.parent`;
    const seen = new Set([page.id]);
    for (let next: string | undefined = page.parent.pageId; next; ) {
      if (seen.has(next)) {
        add("parent-page", "A page cannot be its own parent", path);
        break;
      }
      seen.add(next);
      const parent: Page | undefined = has(doc.pages, next) ? doc.pages[next] : undefined;
      if (parent?.role !== "parent") {
        add("parent-page", `Parent page ${next} does not exist`, path);
        break;
      }
      next = parent.parent?.pageId;
    }
    for (const [id, override] of Object.entries(page.parent.overrides ?? {})) {
      if (override.assetId && !has(doc.assets, override.assetId)) {
        add("missing-asset", `Asset ${override.assetId} does not exist`, `${path}.overrides.${id}`);
      }
    }
  }
  const taken = new Set<string>();
  const componentRoots = new Set(Object.values(doc.components ?? {}).map((c) => c.rootId));
  for (const [key, flow] of Object.entries(doc.flows ?? {})) {
    const path = `flows.${key}`;
    if (flow.id !== key) add("id-mismatch", `Flow key ${key} ≠ id ${flow.id}`, path);
    const kind = flowKind(doc.nodes[flow.boxes[0] ?? ""]);
    for (const [i, id] of flow.boxes.entries()) {
      const node = has(doc.nodes, id) ? doc.nodes[id] : undefined;
      if (taken.has(id)) add("flow", "A box can be linked only once", path);
      taken.add(id);
      if (!node) add("flow", `Linked box ${id} does not exist`, path);
      else if (!kind || (i > 0 && !canTake(node, kind))) {
        add("flow", "This element cannot take the linked text", path);
      } else {
        let root: RuneNode | undefined = node;
        for (let n = 0; root?.parentId && n < 10000; n++) root = doc.nodes[root.parentId];
        if (root && componentRoots.has(root.id)) {
          add("flow", "Boxes inside a component cannot be linked", path);
        }
      }
    }
  }
  return out;
}
