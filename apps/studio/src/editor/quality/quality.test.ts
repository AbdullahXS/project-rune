import { createDocument } from "@rune/document";
import { analyze } from "@rune/quality";
import { describe, expect, it } from "vitest";
import { combineFixes, componentOf, pageOf } from "./model.ts";

describe("fixing", () => {
  it("applies every fix that still fits, as one list of operations", () => {
    const base = createDocument({ name: "Demo" });
    const pageId = base.pageOrder[0]!;
    const findings = analyze(base);
    const { ops, count } = combineFixes(base, [
      ...findings,
      {
        id: "gone",
        rule: "image-alt",
        severity: "error",
        message: "",
        fix: [{ type: "node.delete", params: { nodeId: "n_missing" } }],
      },
    ]);
    expect(count).toBeLessThanOrEqual(findings.filter((f) => f.fix).length);
    expect(ops.every((op) => JSON.stringify(op).includes("n_missing"))).toBe(false);
    const rootId = base.pages[pageId]!.rootId;
    expect(pageOf(base, rootId)).toBe(pageId);
    expect(componentOf(base, rootId)).toBeNull();
  });
});
