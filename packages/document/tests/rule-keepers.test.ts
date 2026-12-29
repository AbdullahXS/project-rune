import { describe, expect, it } from "vitest";
import {
  commit,
  createDocument,
  type Operation,
  type Role,
  type RuneDocument,
  sequentialIds,
} from "../src/index.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;
const by = (doc: RuneDocument, role: Role | undefined, ...ops: Operation[]) =>
  commit(doc, ops, { actor: "user", role });

/** A headline with a rule, in a project whose rules only managers may change. */
function kept(least: string | null = "manager"): RuneDocument {
  const doc = createDocument({ name: "Brand", ids: sequentialIds() });
  const made = by(
    doc,
    "owner",
    op("node.insert", {
      parentId: doc.pages[doc.pageOrder[0] as string]?.rootId,
      node: {
        type: "section",
        id: "n_section01",
        children: [
          { type: "text", id: "n_claim0001", props: { text: "Fresh" } },
          { type: "text", id: "n_free00001", props: { text: "Bread" } },
        ],
      },
    }),
    op("node.setRules", { nodeId: "n_claim0001", rules: { lines: 2, note: "Brand guide" } }),
    op("settings.keepRules", { role: least }),
  );
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
}
const loosen = op("node.setRules", { nodeId: "n_claim0001", rules: { lines: 9 } });

describe("rules that only some may change", () => {
  it("refuses to loosen, remove or delete them below the role", () => {
    const doc = kept();
    for (const change of [
      loosen,
      op("node.setRules", { nodeId: "n_claim0001", rules: null }),
      op("node.delete", { nodeId: "n_claim0001" }),
      op("node.delete", { nodeId: "n_section01" }),
      op("settings.keepRules", { role: null }),
    ]) {
      const refused = by(doc, "creator", change);
      expect(refused.ok ? "" : `${refused.error.code} ${refused.error.message}`).toBe(
        "RULE Only managers and above can change rules here.",
      );
    }
    expect(by(doc, "guest", loosen).ok).toBe(false);
  });

  it("lets everybody work within them, and add rules elsewhere", () => {
    const doc = kept();
    const text = op("node.updateProps", { nodeId: "n_claim0001", props: { text: "Crisp" } });
    const more = op("node.setRules", { nodeId: "n_free00001", rules: { lines: 1 } });
    expect(by(doc, "creator", text, more).ok).toBe(true);
  });

  it("lets the role and those above change them, and anyone in a project of their own", () => {
    for (const role of ["manager", "admin", "owner", undefined] as const) {
      expect(by(kept(), role, loosen).ok).toBe(true);
    }
    expect(by(kept(null), "guest", loosen).ok).toBe(true);
  });

  it("nobody gives the rules to a role above their own", () => {
    const refused = by(kept(null), "manager", op("settings.keepRules", { role: "owner" }));
    expect(refused.ok ? "" : refused.error.message).toBe("Only owners can change rules here.");
    expect(by(kept(null), "manager", op("settings.keepRules", { role: "manager" })).ok).toBe(true);
  });
});
