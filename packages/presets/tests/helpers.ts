import {
  commit,
  createDocument,
  createHistory,
  type Operation,
  type RuneDocument,
  record,
  sequentialIds,
  undo,
  validateDocument,
} from "@rune/document";
import { expect } from "vitest";

export const NOW = "2026-01-01T00:00:00.000Z";

export const newDoc = () => createDocument({ name: "T", ids: sequentialIds("pr"), now: NOW });

/** Commit as ONE transaction, assert validity, then undo and assert the exact original returns. */
export function applyAndUndo(doc: RuneDocument, ops: Operation[]): RuneDocument {
  const snapshot = structuredClone(doc);
  const result = commit(doc, ops, { actor: "user" });
  if (!result.ok) throw new Error(`commit failed: ${JSON.stringify(result.error)}`);
  const valid = validateDocument(result.doc);
  if (!valid.ok) throw new Error(`invalid: ${JSON.stringify(valid.issues.slice(0, 3))}`);
  const history = record(createHistory(), {
    label: "preset",
    actor: "user",
    patches: result.patches,
    inversePatches: result.inversePatches,
    at: 0,
  });
  expect(history.past).toHaveLength(result.patches.length === 0 ? 0 : 1);
  if (result.patches.length === 0) return result.doc;
  const undone = undo(history, result.doc);
  expect(undone?.doc).toEqual(snapshot);
  expect(doc).toEqual(snapshot);
  return result.doc;
}
