import { createDocument, loadDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { WORKSPACES, workspaceOf } from "./registry.ts";

describe("workspaces", () => {
  it("every workspace can be stored in a project and read again", () => {
    for (const w of WORKSPACES) {
      const doc = createDocument({ name: w.label, kind: w.kind });
      doc.meta.workspace = w.id;
      const loaded = loadDocument(JSON.parse(JSON.stringify(doc)));
      expect(loaded.ok && workspaceOf(loaded.doc).id).toBe(w.id);
    }
  });
  it("falls back to the type for older projects and unknown workspaces", () => {
    const doc = createDocument({ name: "Old", kind: "ui" });
    expect(workspaceOf(doc).id).toBe("app");
    doc.meta.workspace = "from-the-future";
    expect(workspaceOf(doc).id).toBe("app");
  });
});
