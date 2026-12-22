import { compilePageCss } from "@rune/compiler";
import {
  commit,
  defaultDNA,
  loadDocument,
  sequentialIds,
  type VisualDNA,
  validateDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { createFromTemplate, getPattern, TEMPLATES } from "../src/index.ts";

const NOW = "2026-01-01T00:00:00.000Z";

const trimmedDNA = (): VisualDNA => {
  const dna = defaultDNA();
  delete dna.color.surface;
  delete dna.color.muted;
  delete dna.color.onAccent;
  delete dna.shadow.md;
  delete dna.radius.lg;
  delete dna.space.huge;
  delete dna.text.display;
  delete dna.text.label;
  dna.illustration.palette = [{ token: "color.accent" }];
  return dna;
};

describe("template registry", () => {
  it("has at least 6 uniquely identified templates with 1-4 pages", () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(6);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) {
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(0);
      expect(t.pages.length).toBeGreaterThanOrEqual(1);
      expect(t.pages.length).toBeLessThanOrEqual(4);
    }
  });
  it("only references existing patterns, and the first page is the home page", () => {
    for (const t of TEMPLATES) {
      expect(t.pages[0]?.slug, t.id).toBe("");
      for (const p of t.pages) {
        for (const id of p.sections) expect(getPattern(id), `${t.id}/${id}`).toBeDefined();
      }
    }
  });
  it("rejects an unknown template", () => {
    expect(() => createFromTemplate("nope", { name: "x" })).toThrow(/Unknown template/);
  });
});

for (const t of TEMPLATES) {
  describe(`template ${t.id}`, () => {
    const make = (dna?: VisualDNA) =>
      createFromTemplate(t.id, {
        name: "Site",
        now: NOW,
        ids: sequentialIds(),
        ...(dna && { dna }),
      });

    it("produces a valid document with the template's pages", () => {
      const doc = make();
      expect(validateDocument(doc)).toMatchObject({ ok: true });
      expect(loadDocument(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true });
      expect(doc.meta.kind).toBe("website");
      expect(doc.meta.name).toBe("Site");
      expect(doc.pageOrder.map((id) => doc.pages[id]?.name)).toEqual(t.pages.map((p) => p.name));
      const slugs = doc.pageOrder.map((id) => doc.pages[id]?.slug);
      expect(new Set(slugs).size).toBe(slugs.length);
    });

    it("gives every page its sections in order", () => {
      const doc = make();
      t.pages.forEach((tp, i) => {
        const page = doc.pages[doc.pageOrder[i] as string];
        const root = doc.nodes[page?.rootId as string];
        expect(root?.children.length, tp.name).toBeGreaterThanOrEqual(1);
        expect(root?.children.length).toBe(tp.sections.length);
        for (const childId of root?.children ?? [])
          expect(doc.nodes[childId]?.type).toBe("section");
        const names = root?.children.map((c) => doc.nodes[c]?.name);
        expect(names).toEqual(tp.sections.map((s) => getPattern(s)?.build({ dna: doc.dna }).name));
      });
    });

    it("still validates with a trimmed DNA", () => {
      const doc = make(trimmedDNA());
      expect(validateDocument(doc)).toMatchObject({ ok: true });
    });

    it("compiles CSS for every page", () => {
      const doc = make();
      for (const pageId of doc.pageOrder) {
        const css = compilePageCss(doc, pageId, { mode: "export" });
        expect(css.length).toBeGreaterThan(0);
        expect(css).toMatch(/@media \(max-width:640px\)/);
      }
    });

    it("is deterministic with sequential ids", () => {
      expect(make()).toEqual(make());
    });

    it("is a normal document: edits commit", () => {
      const doc = make();
      const rootId = doc.pages[doc.pageOrder[0] as string]?.rootId as string;
      const first = doc.nodes[rootId]?.children[0] as string;
      const r = commit(doc, [{ type: "node.delete", params: { nodeId: first } }], {
        actor: "user",
      });
      expect(r.ok).toBe(true);
    });
  });
}
