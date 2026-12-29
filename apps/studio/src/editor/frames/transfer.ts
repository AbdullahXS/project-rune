/** Moving elements from one frame to another by dragging. */
import { createId, type Operation, placeProblem } from "@rune/document";
import { artboardSection, backgroundToken } from "../../features/projects/artboards.ts";
import { elementRect, nodeElement } from "../canvas/dom.ts";
import { containerAt, flowPlace, type GestureEnv } from "../canvas/gestures.ts";
import { run } from "../commands.ts";
import type { Point } from "../geometry/rect.ts";
import { isFree } from "../selection.ts";

const FLOW_UNSET = ["position", "left", "top", "right", "bottom"] as const;

/**
 * Moves `ids` to `pageId` as one undo step. `start` is where the drag began in the source frame,
 * `drop` where it ended in the target frame. False when nothing could be moved.
 */
export function transferNodes(
  source: GestureEnv,
  target: GestureEnv,
  pageId: string,
  ids: readonly string[],
  start: Point,
  drop: Point,
): boolean {
  const { store } = source;
  const from = store.getState().activePageId;
  const items = ids.flatMap((id) => {
    const el = nodeElement(source.frame, id);
    const node = store.getState().doc.nodes[id];
    return el && node ? [{ id, node, rect: elementRect(el) }] : [];
  });
  if (items.length === 0) return false;

  // Geometry helpers read the active page.
  store.getState().setActivePage(pageId);
  const { doc } = store.getState();
  const page = doc.pages[pageId]!;
  const ops: Operation[] = [];
  let fallback: string | null = null;
  const sectionFor = () => {
    const types = items.map((i) => i.node.type);
    fallback ??=
      doc.nodes[page.rootId]?.children.findLast((id) => !placeProblem(doc, id, types)) ?? null;
    if (fallback) return fallback;
    fallback = createId("n");
    const op = page.artboard
      ? artboardSection(page.rootId, page.artboard, backgroundToken(doc))
      : { type: "node.insert", params: { parentId: page.rootId, node: { type: "section" } } };
    const params = op.params as { node: Record<string, unknown> };
    params.node.id = fallback;
    ops.push(op);
    return fallback;
  };

  for (const { id, node, rect } of items) {
    const hit = containerAt(target, drop, [node.type]);
    const parentId = hit && hit !== page.rootId ? hit : sectionFor();
    const free = isFree(node) || Boolean(page.artboard);
    const index = !free && hit === parentId ? flowPlace(target, parentId, drop).index : undefined;
    ops.push({
      type: "node.move",
      params: {
        nodeId: id,
        parentId,
        index: index ?? doc.nodes[parentId]?.children.length ?? 0,
      },
    });
    if (free) {
      const el = nodeElement(target.frame, parentId);
      const origin = el ? elementRect(el) : { x: 0, y: 0 };
      ops.push({
        type: "node.updateStyle",
        params: {
          nodeId: id,
          target: "base",
          set: {
            position: "absolute",
            left: Math.round(drop.x + (rect.x - start.x) - origin.x),
            top: Math.round(drop.y + (rect.y - start.y) - origin.y),
          },
          unset: ["right", "bottom"],
        },
      });
    } else {
      ops.push({
        type: "node.updateStyle",
        params: { nodeId: id, target: "base", unset: [...FLOW_UNSET] },
      });
    }
  }

  if (!run(store, ops, "Move to frame")) {
    store.getState().setActivePage(from);
    return false;
  }
  store.getState().selectMany(items.map((i) => i.id));
  return true;
}
