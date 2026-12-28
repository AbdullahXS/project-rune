/** What is being done to a table or a linked text right now. Not part of the project. */
import type { CellRange, RuneDocument, Table } from "@rune/document";
import { flowOf } from "@rune/document";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";
import type { EditorStore } from "../../store/editor-store.ts";
import { useEditorStore } from "../store-context.tsx";

export interface CellSelection extends CellRange {
  /** The frame that holds the table. */
  nodeId: string;
  /** Where the range was begun; it stays while Shift moves the other end. */
  anchor: { row: number; column: number };
}
interface EditorialState {
  cells: CellSelection | null;
  /** The box whose text is being led on; the next box is chosen on the canvas. */
  linking: string | null;
}

const states = new WeakMap<EditorStore, StoreApi<EditorialState>>();
export function editorialState(store: EditorStore): StoreApi<EditorialState> {
  let own = states.get(store);
  if (!own) {
    own = createStore<EditorialState>(() => ({ cells: null, linking: null }));
    states.set(store, own);
    const state = own;
    // Cells belong to the selected table and end with its selection.
    store.subscribe((next) => {
      const { cells, linking } = state.getState();
      if (cells && tableHost(next.doc, next.selection) !== cells.nodeId) {
        state.setState({ cells: null });
      }
      if (linking && !next.doc.nodes[linking]) state.setState({ linking: null });
    });
  }
  return own;
}
export const useEditorial = <T>(select: (s: EditorialState) => T): T =>
  useStore(editorialState(useEditorStore()), select);

/** The frame that holds the table an element shows: itself, or the first of its linked boxes. */
export function tableHost(doc: RuneDocument, id: string | null): string | null {
  if (!id) return null;
  const head = flowOf(doc, id)?.boxes[0] ?? id;
  const node = doc.nodes[head];
  return node?.type === "frame" && node.props.table ? head : null;
}
export function tableOf(doc: RuneDocument, id: string | null): Table | null {
  const node = doc.nodes[id ?? ""];
  return node?.type === "frame" ? (node.props.table ?? null) : null;
}

export const oneCell = (nodeId: string, row: number, column: number): CellSelection => ({
  nodeId,
  row,
  column,
  rows: 1,
  columns: 1,
  anchor: { row, column },
});
