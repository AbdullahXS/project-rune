import { expect } from "vitest";
import {
  type Actor,
  type CommitResult,
  commit,
  createDocument,
  type Operation,
  type RuneDocument,
  sequentialIds,
  validateDocument,
} from "../src/index.ts";

export const NOW = "2026-01-01T00:00:00.000Z";

export function fixture(seed = "test") {
  const ids = sequentialIds(seed);
  const doc = createDocument({ name: "Test", ids, now: NOW });
  return { doc, ids, rootId: rootOf(doc) };
}

export const rootOf = (doc: RuneDocument, page = 0): string =>
  (doc.pages[doc.pageOrder[page] as string] as { rootId: string }).rootId;

export const expectValid = (doc: unknown) => {
  const result = validateDocument(doc);
  if (!result.ok) throw new Error(`Invalid document: ${JSON.stringify(result.issues.slice(0, 5))}`);
};

/** Commit and assert guarantee 2 on failure / guarantee 1 on success. Returns the raw result. */
export function strictCommit(
  doc: RuneDocument,
  ops: Operation[],
  actor: Actor,
  ids = sequentialIds("zz"),
): CommitResult {
  const snapshot = structuredClone(doc);
  const result = commit(doc, ops, { actor, ids });
  if (result.ok) {
    expectValid(result.doc);
  } else {
    expect(doc).toEqual(snapshot);
    expect(typeof result.error.code).toBe("string");
    expect(typeof result.error.opIndex).toBe("number");
    expect(typeof result.error.opType).toBe("string");
    expect(typeof result.error.message).toBe("string");
  }
  return result;
}

export function mustCommit(
  doc: RuneDocument,
  ops: Operation[],
  actor: Actor = "user",
  ids = sequentialIds("zz"),
): RuneDocument {
  const r = strictCommit(doc, ops, actor, ids);
  if (!r.ok) throw new Error(`commit failed: ${JSON.stringify(r.error)}`);
  return r.doc;
}

export function failCode(
  doc: RuneDocument,
  ops: Operation[],
  actor: Actor = "user",
  ids = sequentialIds("zz"),
): string {
  const r = strictCommit(doc, ops, actor, ids);
  if (r.ok) throw new Error("expected failure");
  return r.error.code;
}

export const insert = (parentId: string, node: Record<string, unknown>, index?: number) => ({
  type: "node.insert",
  params: { parentId, node, ...(index !== undefined && { index }) },
});
