import type { RuneNode } from "../schema/nodes.ts";
import { type DocDraft, getNode, type OpContext, OpError, plainCopy } from "./core.ts";

/** Deep-copy a subtree with fresh ids. The caller links the returned root into its parent. */
export function cloneSubtree(
  draft: DocDraft,
  id: string,
  parentId: string | null,
  ctx: OpContext,
  options: {
    rootId?: string | undefined;
    edit?: (copy: RuneNode, originalId: string) => void;
    keepAnchors?: boolean;
  } = {},
): string {
  const copy = plainCopy(getNode(draft, id)) as RuneNode;
  const cloneId = options.rootId ?? ctx.ids("n");
  if (Object.hasOwn(draft.nodes, cloneId)) {
    throw new OpError("CONFLICT", `Node id ${cloneId} is already in use`);
  }
  copy.id = cloneId;
  copy.parentId = parentId;
  // A copy made by the AI never inherits a lock it isn't allowed to set.
  if (ctx.actor === "ai") delete copy.locked;
  // Anchors are unique per page; only a whole-page copy may keep them.
  if (!options.keepAnchors) delete copy.anchor;
  options.edit?.(copy, id);
  draft.nodes[cloneId] = copy;
  copy.children = copy.children.map((child) =>
    cloneSubtree(draft, child, cloneId, ctx, {
      ...(options.edit && { edit: options.edit }),
      ...(options.keepAnchors && { keepAnchors: true }),
    }),
  );
  // Inserted by reference above; write the children through the draft so patches see them.
  (draft.nodes[cloneId] as RuneNode).children = copy.children;
  return cloneId;
}
