import {
  commit,
  defaultDNA,
  type Operation,
  type RuneDocument,
  VisualDNASchema,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { applyDnaOperations, diffDNA } from "../src/index.ts";
import { applyAndUndo, newDoc } from "./helpers.ts";

function withUsage(): RuneDocument {
  const doc = newDoc();
  const root = (doc.pages[doc.pageOrder[0] as string] as { rootId: string }).rootId;
  const ops: Operation[] = [
    { type: "token.upsert", params: { group: "color", key: "brand", value: { value: "#FF00AA" } } },
    { type: "token.upsert", params: { group: "color", key: "spare", value: { value: "#00FFAA" } } },
    {
      type: "node.insert",
      params: {
        parentId: root,
        node: {
          id: "n_sec0000001",
          type: "section",
          style: { base: { backgroundColor: { token: "color.brand" } } },
        },
      },
    },
  ];
  const r = commit(doc, ops, { actor: "user" });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.doc;
}

describe("diffDNA / applyDnaOperations", () => {
  it("empty diff for identical DNA", () => {
    const doc = newDoc();
    expect(diffDNA(doc.dna, structuredClone(doc.dna))).toEqual([]);
    expect(applyDnaOperations(doc, structuredClone(doc.dna))).toEqual({ ops: [], diff: [] });
  });

  it("reports added / changed / removed", () => {
    const cur = defaultDNA();
    const tgt = defaultDNA();
    tgt.color.accent = { value: "#FF0000", role: "accent" };
    tgt.color.extra = { value: "#123456" };
    delete (tgt.radius as Record<string, number>).lg;
    tgt.layout.maxWidth = 1100;
    const d = diffDNA(cur, tgt);
    const by = Object.fromEntries(d.map((e) => [e.path, e.change]));
    expect(by).toEqual({
      "color.accent": "changed",
      "color.extra": "added",
      "radius.lg": "removed",
      layout: "changed",
    });
  });

  it("never deletes tokens in use; deletes unused ones; result stays valid and undoable", () => {
    const doc = withUsage();
    const target = defaultDNA(); // lacks color.brand and color.spare
    const { ops, diff } = applyDnaOperations(doc, target);
    expect(diff).toContainEqual(
      expect.objectContaining({ path: "color.brand", change: "kept-in-use" }),
    );
    expect(diff).toContainEqual(
      expect.objectContaining({ path: "color.spare", change: "removed" }),
    );
    expect(diffDNA(doc.dna, target, doc)).toEqual(diff);
    const next = applyAndUndo(doc, ops);
    expect(next.dna.color.brand).toBeDefined();
    expect(next.dna.color.spare).toBeUndefined();
    expect(VisualDNASchema.safeParse(next.dna).success).toBe(true);
    // Without document knowledge both are plain removals.
    expect(diffDNA(doc.dna, target).filter((e) => e.change === "removed")).toHaveLength(2);
  });

  it("applies a full brand kit: fonts before text, text/font deletions ordered", () => {
    const doc = newDoc();
    const target = defaultDNA();
    target.font = {
      display: { family: "Fraunces", source: "google", weights: [600, 700], fallback: "serif" },
      body: { family: "Inter", source: "google", weights: [400, 600], fallback: "sans-serif" },
    };
    delete (target.text as Record<string, unknown>).label;
    target.color.accent = { value: "#C2410C", role: "accent" };
    target.illustration.palette = [{ token: "color.accent" }];
    const { ops, diff } = applyDnaOperations(doc, target);
    expect(diff.find((e) => e.path === "font.mono")?.change).toBe("removed");
    expect(diff.find((e) => e.path === "text.label")?.change).toBe("removed");
    const next = applyAndUndo(doc, ops);
    expect(next.dna).toEqual(target);
  });

  it("keeps a font still used by a kept text style", () => {
    const doc = withUsage();
    const root = Object.values(doc.nodes).find((n) => n.type === "root")?.id as string;
    const used = commit(
      doc,
      [
        {
          type: "node.insert",
          params: {
            parentId: root,
            node: {
              id: "n_txt0000001",
              type: "section",
              style: { base: { color: { token: "color.text" } } },
            },
          },
        },
      ],
      { actor: "user" },
    );
    if (!used.ok) throw new Error(JSON.stringify(used.error));
    const target = defaultDNA();
    delete (target.color as Record<string, unknown>).text;
    const { diff, ops } = applyDnaOperations(used.doc, target);
    expect(diff.find((e) => e.path === "color.text")?.change).toBe("kept-in-use");
    expect(commit(used.doc, ops, { actor: "user" }).ok).toBe(true);
  });
});
