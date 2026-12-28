import * as fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import {
  type Actor,
  commit,
  MAX_TEXT,
  OPERATIONS,
  sequentialIds,
  validateDocument,
} from "../src/index.ts";
import { fixture, insert, mustCommit } from "./helpers.ts";

// Thousands of random cases take seconds, and longer on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const validTypes = OPERATIONS.map((o) => o.type);
const opArb = fc.record({
  type: fc.oneof(
    fc.constantFrom(...validTypes),
    fc.string(),
    fc.constantFrom("__proto__", "constructor", "toString"),
  ),
  params: fc.anything(),
});

function base() {
  const { doc, rootId } = fixture();
  return mustCommit(doc, [
    insert(rootId, {
      id: "n_sec0000001",
      type: "section",
      children: [
        { id: "n_frm0000001", type: "frame", children: [{ id: "n_txt0000001", type: "text" }] },
      ],
    }),
  ]);
}

describe("fuzz: commit never throws and never corrupts", () => {
  const doc = base();
  const snapshot = structuredClone(doc);
  const run = (ops: unknown, actor: Actor) => {
    const r = commit(doc, ops as never, { actor, ids: sequentialIds("f") });
    if (r.ok) expect(validateDocument(r.doc).ok).toBe(true);
    else expect(r.error.code).toMatch(/^[A-Z_]+$/);
    expect(doc).toEqual(snapshot);
  };
  it("random garbage ops", async () => {
    await fc.assert(
      fc.property(
        fc.array(opArb, { maxLength: 6 }),
        fc.constantFrom<Actor>("user", "ai", "system"),
        run,
      ),
      { numRuns: 1500 },
    );
  });
  it("garbage values anywhere (not even arrays/objects)", async () => {
    await fc.assert(fc.property(fc.anything(), fc.constantFrom<Actor>("user", "ai"), run), {
      numRuns: 500,
    });
    await fc.assert(
      fc.property(
        fc.array(fc.anything(), { maxLength: 4 }),
        fc.constantFrom<Actor>("user", "ai"),
        run,
      ),
      { numRuns: 500 },
    );
  });
  it("structure-aware: right type, params built from real ids + junk", async () => {
    const idArb = fc.constantFrom(
      "n_sec0000001",
      "n_frm0000001",
      "n_txt0000001",
      "n_missing0001",
      doc.pages[doc.pageOrder[0] as string]?.rootId as string,
      "__proto__",
      "",
    );
    const junk = fc.oneof(
      fc.anything(),
      fc.constantFrom(
        -1,
        0,
        1,
        1e9,
        NaN,
        null,
        "javascript:alert(1)",
        { token: "color.nope" },
        { token: "__proto__.x" },
      ),
    );
    const params = fc.record(
      {
        nodeId: idArb,
        parentId: idArb,
        index: junk,
        target: junk,
        set: junk,
        unset: junk,
        props: junk,
        node: junk,
        motion: junk,
        a11y: junk,
        name: junk,
        hidden: junk,
        locked: junk,
        newId: junk,
        path: junk,
        reassignTo: junk,
        group: junk,
        key: junk,
        value: junk,
      },
      { requiredKeys: [] },
    );
    await fc.assert(
      fc.property(
        fc.array(fc.record({ type: fc.constantFrom(...validTypes), params }), {
          minLength: 1,
          maxLength: 4,
        }),
        fc.constantFrom<Actor>("user", "ai", "system"),
        run,
      ),
      { numRuns: 2000 },
    );
  });
  it("deeply nested / huge payloads fail cleanly", () => {
    let deep: Record<string, unknown> = { type: "text" };
    for (let i = 0; i < 400; i++) deep = { type: "frame", children: [deep] };
    const r = commit(doc, [insert("n_sec0000001", deep)], { actor: "ai", ids: sequentialIds("d") });
    if (r.ok) expect(validateDocument(r.doc).ok).toBe(true);
    const big = {
      type: "frame",
      children: Array.from({ length: 500 }, () => ({
        type: "frame",
        children: Array.from({ length: 10 }, () => ({ type: "text" })),
      })),
    };
    const r2 = commit(doc, [insert("n_sec0000001", big)], { actor: "ai", ids: sequentialIds("e") });
    expect(r2.ok).toBe(false);
    if (!r2.ok) expect(r2.error.code).toBe("LIMIT");
    const text = { type: "text", props: { text: "x".repeat(MAX_TEXT + 1) } };
    expect(commit(doc, [insert("n_frm0000001", text)], { actor: "ai" }).ok).toBe(false);
  });
});
