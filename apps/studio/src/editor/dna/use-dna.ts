import type { Operation, TokenGroup, VisualDNA } from "@rune/document";
import { useMemo } from "react";
import { useEditor, useEditorStore } from "../store-context.tsx";

export const useDna = (): VisualDNA => useEditor((s) => s.doc.dna);

/** Result of a DNA action: `null` on success, otherwise a user-readable message. */
export type ActionResult = string | null;

/**
 * Every DNA edit goes through the store's `dispatch`, so each call is one undo step and the
 * canvas (which compiles CSS from the document) updates immediately. `coalesce` merges rapid
 * edits of the same token (typing, dragging a picker) into one step.
 */
export function useDnaActions() {
  const store = useEditorStore();
  return useMemo(() => {
    const run = (ops: Operation[], label: string, coalesceKey?: string): ActionResult => {
      const r = store
        .getState()
        .dispatch(ops, { label, ...(coalesceKey !== undefined && { coalesceKey }) });
      return r.ok ? null : r.error.message;
    };
    const upsert = (
      group: TokenGroup,
      key: string,
      value: unknown,
      coalesce = true,
    ): ActionResult =>
      run(
        [{ type: "token.upsert", params: { group, key, value } } as Operation],
        `Edit ${group} “${key}”`,
        coalesce ? `dna:${group}.${key}` : undefined,
      );
    const remove = (group: TokenGroup, key: string, reassignTo?: string): ActionResult =>
      run(
        [
          {
            type: "token.delete",
            params: { path: `${group}.${key}`, ...(reassignTo && { reassignTo }) },
          } as Operation,
        ],
        `Delete ${group} “${key}”`,
      );
    /** Add the new key (same value) and delete the old one, rewriting references: one undo step. */
    const rename = (group: TokenGroup, key: string, next: string): ActionResult => {
      const value = (store.getState().doc.dna[group] as Record<string, unknown>)[key];
      return run(
        [
          { type: "token.upsert", params: { group, key: next, value } } as Operation,
          {
            type: "token.delete",
            params: { path: `${group}.${key}`, reassignTo: `${group}.${next}` },
          } as Operation,
        ],
        `Rename ${group} “${key}”`,
      );
    };
    const update = (params: Record<string, unknown>, label: string, coalesceKey?: string) =>
      run([{ type: "dna.update", params } as Operation], label, coalesceKey);
    return { run, upsert, remove, rename, update };
  }, [store]);
}
