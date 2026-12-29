import {
  canContain,
  isContainerType,
  type NodeType,
  type Place,
  placeFor,
  placeProblem,
  placeType,
  type RuneDocument,
  type RuneNode,
  slotContents,
  slotsOf,
} from "@rune/document";
import type { EditorState } from "../store/editor-store.ts";
import { viewRootId } from "./selection.ts";

/** Pure helpers that turn UI gestures into places in the document. */

export type DropPosition = "before" | "after" | "on";

export interface MoveParams {
  nodeId: string;
  parentId: string;
  /** Index among the target parent's children *after* the node has been removed from its old slot. */
  index: number;
  /** In an instance: the slot. */
  fills?: string;
}

/** The slot of an instance that something dropped on it goes to: the first one still empty. */
export function freeSlot(doc: RuneDocument, node: RuneNode | undefined): string | null {
  if (node?.type !== "instance") return null;
  const slots = slotsOf(doc, node.props.componentId);
  const filled = slotContents(doc, node);
  return (slots.find((s) => !filled.has(s.id)) ?? slots[0])?.id ?? null;
}

export type MoveResult =
  { ok: true; params: MoveParams; noop: boolean } | { ok: false; reason: string };

const fail = (reason: string): MoveResult => ({ ok: false, reason });

function isInSubtree(doc: RuneDocument, ancestorId: string, id: string): boolean {
  let at: string | null | undefined = id;
  let guard = 0;
  while (at && guard++ < 10000) {
    if (at === ancestorId) return true;
    at = doc.nodes[at]?.parentId;
  }
  return false;
}

type View = Pick<EditorState, "doc" | "componentId" | "activePageId" | "selection">;

/**
 * Where elements of these types go when they are aimed at an element: into it, or directly after it
 * when it cannot take them, and so on outwards. Without one, or when nothing around it can: into
 * what is on screen. Null when nothing there can take them.
 */
export function placeAtElement(
  state: View,
  types: readonly NodeType[],
  id: string | null | undefined,
): Place | null {
  const { doc } = state;
  const near = id && doc.nodes[id] ? placeFor(doc, types, { parentId: id }) : null;
  if (near) return near;
  const root = viewRootId(state);
  const fits = (at: string) => !placeProblem(doc, at, types);
  const parentId = fits(root) ? root : doc.nodes[root]?.children.find(fits);
  return parentId ? { parentId } : null;
}

/** Right after the selected element when that fills a slot: new things go into the same slot. */
export function placeInSlot({ doc, selection }: View): (Place & { fills: string }) | null {
  const node = doc.nodes[selection ?? ""];
  const parent = doc.nodes[node?.parentId ?? ""];
  if (!node?.fills || parent?.type !== "instance") return null;
  return { parentId: parent.id, index: parent.children.indexOf(node.id) + 1, fills: node.fills };
}

/** Where something new goes: into the container that is selected or holds the selection. */
export function placeForNew(state: View, types: readonly NodeType[]): Place | null {
  const { doc, selection } = state;
  let at = doc.nodes[selection ?? ""];
  while (at && !isContainerType(at.type)) at = doc.nodes[at.parentId ?? ""];
  return placeAtElement(state, types, at?.id);
}

/**
 * Translate "drop `nodeId` before/after/on `targetId`" into the `node.move` parameters.
 * `node.move` removes the node first and then applies the index, so the index is computed against
 * the target parent's children with the dragged node left out. This is what makes a move further
 * down inside the same parent land in the right place. Dropped on a frame that takes no elements,
 * such as a form or a table, it lands directly after that frame.
 */
export function computeMove(
  doc: RuneDocument,
  nodeId: string,
  targetId: string,
  position: DropPosition,
): MoveResult {
  const node = doc.nodes[nodeId];
  const target = doc.nodes[targetId];
  if (!node || !target) return fail("That layer no longer exists.");
  if (node.parentId === null) return fail("Pages cannot be moved.");
  if (isInSubtree(doc, nodeId, targetId)) return fail("A layer cannot be moved inside itself.");

  let parentId: string;
  let index: number;
  if (position === "on") {
    parentId = target.id;
    index = target.children.filter((c) => c !== nodeId).length;
  } else {
    if (target.parentId === null) return fail("Drop inside the page, not beside it.");
    parentId = target.parentId;
    const siblings = (doc.nodes[parentId]?.children ?? []).filter((c) => c !== nodeId);
    index = siblings.indexOf(target.id) + (position === "after" ? 1 : 0);
  }

  const parent = doc.nodes[parentId];
  if (!parent) return fail("That layer no longer exists.");
  const type = placeType(doc, node);
  if (parent.type === "instance") {
    const fills = position === "on" ? freeSlot(doc, parent) : target.fills;
    if (!fills) return fail("This component has no slot.");
    if (type === "section") return fail("A section cannot fill a slot.");
    const same = node.parentId === parentId && node.fills === fills;
    const noop = same && index === parent.children.indexOf(nodeId);
    return { ok: true, params: { nodeId, parentId, index, fills }, noop };
  }
  if (!canContain(parent.type, type)) {
    return fail(`A ${node.type} cannot be placed inside a ${parent.type}.`);
  }
  const place = placeFor(doc, [type], { parentId, index }, [nodeId]);
  if (!place) return fail(`${placeProblem(doc, parentId, [type])}.`);
  parentId = place.parentId;
  index = place.index ?? index;
  const oldIndex = doc.nodes[node.parentId]?.children.indexOf(nodeId) ?? -1;
  const noop = parentId === node.parentId && index === oldIndex;
  return { ok: true, params: { nodeId, parentId, index }, noop };
}

/** Parameters to move a node one step among its siblings, or null at either end. */
export function siblingMove(doc: RuneDocument, nodeId: string, dir: -1 | 1): MoveParams | null {
  const node = doc.nodes[nodeId];
  if (!node || node.parentId === null) return null;
  const parent = doc.nodes[node.parentId];
  if (!parent) return null;
  const at = parent.children.indexOf(nodeId);
  let next = at + dir;
  // Within an instance the neighbours are those in the same slot.
  while (next in parent.children && doc.nodes[parent.children[next] ?? ""]?.fills !== node.fills) {
    next += dir;
  }
  if (at < 0 || next < 0 || next >= parent.children.length) return null;
  return { nodeId, parentId: parent.id, index: next };
}

/** Parent to select on Escape. Page roots are not selectable, so top-level nodes yield null. */
export function selectableParent(doc: RuneDocument, nodeId: string): string | null {
  const parentId = doc.nodes[nodeId]?.parentId;
  if (!parentId) return null;
  const parent = doc.nodes[parentId];
  return parent && parent.parentId !== null ? parent.id : null;
}

export function firstChild(doc: RuneDocument, nodeId: string): string | null {
  return doc.nodes[nodeId]?.children[0] ?? null;
}
