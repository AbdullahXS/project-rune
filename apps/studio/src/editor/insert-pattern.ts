import {
  commit,
  createDocument,
  createId,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { createAssetSink, getPattern } from "@rune/patterns";
import type { BlockDefinition } from "@rune/patterns/blocks";
import type { EditorStore } from "../store/editor-store.ts";

/**
 * Where a new section goes: right after the top-level section that contains the selection,
 * otherwise at the end of the page.
 */
export function sectionInsertIndex(
  doc: RuneDocument,
  rootId: string,
  selection: string | null,
): number | undefined {
  let id = selection;
  while (id) {
    const node = doc.nodes[id];
    if (!node) return undefined;
    if (node.parentId === rootId) {
      const index = doc.nodes[rootId]?.children.indexOf(id) ?? -1;
      return index >= 0 ? index + 1 : undefined;
    }
    id = node.parentId;
  }
  return undefined;
}

/** Runs one insert under `parentId` as a single undo step and selects what was added. */
function dispatchInsert(store: EditorStore, parentId: string, ops: Operation[], label: string) {
  const before = new Set(store.getState().doc.nodes[parentId]?.children ?? []);
  const r = store.getState().dispatch(ops, { label });
  if (!r.ok) return { ok: false as const, message: r.error.message };
  const after = store.getState().doc.nodes[parentId]?.children ?? [];
  const added = after.find((id) => !before.has(id));
  if (added) store.getState().select(added);
  return { ok: true as const };
}

/** Inserts a library pattern as one undoable step and selects the new section. */
export function insertPattern(store: EditorStore, patternId: string) {
  const s = store.getState();
  const rootId = s.doc.pages[s.activePageId]?.rootId;
  const pattern = getPattern(patternId);
  if (!rootId || !pattern) return { ok: false as const, message: "Unknown section" };
  const index = sectionInsertIndex(s.doc, rootId, s.selection);
  const assets = createAssetSink(s.doc.dna, createId);
  const node = pattern.build({ dna: s.doc.dna, assets });
  return dispatchInsert(
    store,
    rootId,
    [
      ...assets.operations(),
      {
        type: "node.insert",
        params: { parentId: rootId, ...(index === undefined ? {} : { index }), node },
      },
    ],
    `Insert ${pattern.name}`,
  );
}

/** The frame or section that should receive a part: the selected container, or the nearest one. */
function targetContainer(doc: RuneDocument, rootId: string, selection: string | null) {
  let id = selection;
  while (id && id !== rootId) {
    const node = doc.nodes[id];
    if (!node) break;
    if (node.type === "section" || node.type === "frame") return node.id;
    id = node.parentId;
  }
  return doc.nodes[rootId]?.children.at(-1);
}

/**
 * Inserts an interface part or graphic element. On a free artboard it is placed in the middle of
 * the frame; on a responsive page it joins the selected section in flow.
 */
export function insertBlock(store: EditorStore, block: BlockDefinition) {
  const s = store.getState();
  const page = s.doc.pages[s.activePageId];
  if (!page) return { ok: false as const, message: "No page is open" };
  const artboard = page.artboard;
  const assets = createAssetSink(s.doc.dna, createId);
  // Graphic elements grow with the canvas; interface parts stay at interface size.
  const scale =
    artboard && block.group === "graphic"
      ? Math.min(4, Math.max(0.5, Math.min(artboard.width, artboard.height) / 640))
      : 1;
  const node = block.build({
    dna: s.doc.dna,
    assets,
    scale,
    ...(artboard && { maxWidth: Math.max(80, artboard.width - 32) }),
  });
  // On an artboard the parent is the artboard itself unless a frame inside it is selected.
  const container = targetContainer(s.doc, page.rootId, s.selection);
  const parentId = artboard ? (s.doc.nodes[page.rootId]?.children[0] ?? page.rootId) : container;

  if (artboard && node.style?.base) {
    const width = Math.min(Math.round(block.width * scale), artboard.width - 32);
    const height = Math.round(block.height * scale);
    const siblings = s.doc.nodes[parentId ?? ""]?.children ?? [];
    // Repeats step down and right so a new copy never hides the previous one.
    const step = siblings.filter((id) => s.doc.nodes[id]?.name === node.name).length * 24;
    Object.assign(node.style.base, {
      position: "absolute",
      left: Math.max(0, Math.round((artboard.width - width) / 2) + step),
      top: Math.max(0, Math.round((artboard.height - height) / 2) + step),
    });
  }

  const ops: Operation[] = assets.operations();
  if (parentId) {
    ops.push({ type: "node.insert", params: { parentId, node } });
  } else {
    ops.push({
      type: "node.insert",
      params: { parentId: page.rootId, node: { type: "section", children: [node] } },
    });
  }
  return dispatchInsert(store, parentId ?? page.rootId, ops, `Insert ${block.name}`);
}

/** A one-page document holding just the part, in the project's own identity, for its preview. */
export function blockPreview(dna: RuneDocument["dna"], block: BlockDefinition): RuneDocument {
  const doc = createDocument({ name: "Preview", dna });
  const page = doc.pages[doc.pageOrder[0] as string]!;
  const assets = createAssetSink(dna, createId);
  const node = block.build({ dna, assets });
  const size = { width: block.width + 40, height: Math.max(block.height + 40, 120) };
  const bg = Object.entries(dna.color).find(([, c]) => c.role === "bg")?.[0];
  const result = commit(
    doc,
    [
      ...assets.operations(),
      { type: "page.update", params: { pageId: page.id, artboard: size } },
      {
        type: "node.insert",
        params: {
          parentId: page.rootId,
          node: {
            type: "section",
            style: {
              base: {
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                width: size.width,
                height: size.height,
                ...(bg && { backgroundColor: { token: `color.${bg}` } }),
              },
            },
            children: [node],
          },
        },
      },
    ],
    { actor: "user", ids: createId },
  );
  return result.ok ? result.doc : doc;
}
