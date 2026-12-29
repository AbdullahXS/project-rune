/** Where an element may go: one answer for the operations and for the editor. */
import { flowOf } from "./editorial/flows.ts";
import type { RuneDocument } from "./schema/document.ts";
import {
  canContain,
  fillsSlot,
  MAX_CHILDREN,
  type NodeType,
  type RuneNode,
} from "./schema/nodes.ts";

type Doc = Pick<RuneDocument, "nodes" | "flows" | "components">;

export interface Place {
  parentId: string;
  /** At the end when left out. */
  index?: number;
}

/** What an element counts as when a place is looked for: an instance is like what it shows. */
export function placeType(doc: Doc, node: { type: NodeType; props?: object }): NodeType {
  if (node.type !== "instance") return node.type;
  const id = (node.props as { componentId?: string } | undefined)?.componentId ?? "";
  const root = doc.nodes[doc.components?.[id]?.rootId ?? ""];
  return root?.type === "section" ? "section" : "frame";
}

/** Why a frame that draws something of its own, instead of elements, has no room for any. */
function ownContent(doc: Doc, node: RuneNode): string | null {
  if (node.type !== "frame") return null;
  if (node.props.form) return "A form holds nothing but its own fields";
  if (node.props.table) return "A table cannot hold other elements";
  if (node.props.contents) return "A list of contents cannot hold other elements";
  return flowOf(doc, node.id) ? "A box that a table runs on into cannot hold other elements" : null;
}

/**
 * Why a container cannot take these elements, in words. An instance takes what fills a slot. Null when it can. `more` is how
 * many it gets: none when they are in it already.
 */
export function placeProblem(
  doc: Doc,
  parentId: string,
  elements: readonly (NodeType | { type: NodeType; fills?: string | undefined })[],
  more = elements.length,
): string | null {
  const parent = Object.hasOwn(doc.nodes, parentId) ? doc.nodes[parentId] : undefined;
  if (!parent) return "This element does not exist";
  const misfit = elements
    .map((e) => (typeof e === "string" ? { type: e } : e))
    .find((e) => !canContain(parent.type, e.type) && !fillsSlot(parent.type, e));
  if (misfit) return `A ${misfit.type} cannot be placed inside a ${parent.type}`;
  const own = ownContent(doc, parent);
  if (own) return own;
  return parent.children.length + more > MAX_CHILDREN
    ? `A container can hold ${MAX_CHILDREN} elements`
    : null;
}

/**
 * The nearest place for elements aimed at a container: in it, or directly after it when it cannot
 * take them, and so on outwards. Null when nothing around can. The index does not count what is
 * `moving`, as in `node.move`.
 */
export function placeFor(
  doc: Doc,
  types: readonly NodeType[],
  at: Place,
  moving: readonly string[] = [],
): Place | null {
  let place = at;
  for (;;) {
    const here = doc.nodes[place.parentId];
    const more = types.length - (here?.children.filter((id) => moving.includes(id)).length ?? 0);
    if (!placeProblem(doc, place.parentId, types, more)) return place;
    const around = doc.nodes[here?.parentId ?? ""];
    if (!here || !around) return null;
    const rest = around.children.filter((id) => !moving.includes(id));
    place = { parentId: around.id, index: rest.indexOf(here.id) + 1 };
  }
}
