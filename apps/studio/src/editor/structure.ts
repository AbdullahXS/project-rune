import { canContain, type RuneDocument } from "@rune/document";

/** Pure helpers that turn UI gestures into `node.move` parameters. */

export type DropPosition = "before" | "after" | "on";

export interface MoveParams {
  nodeId: string;
  parentId: string;
  /** Index among the target parent's children *after* the node has been removed from its old slot. */
  index: number;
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

/**
 * Translate "drop `nodeId` before/after/on `targetId`" into the `node.move` parameters.
 * `node.move` removes the node first and then applies the index, so the index is computed against
 * the target parent's children with the dragged node left out. This is what makes a move further
 * down inside the same parent land in the right place.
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
  if (!canContain(parent.type, node.type)) {
    return fail(`A ${node.type} cannot be placed inside a ${parent.type}.`);
  }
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
  const next = at + dir;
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
