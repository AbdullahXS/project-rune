import {
  createDocument,
  createId,
  DEFAULT_FORM,
  type RuneDocument,
  validateDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { exportReact, exportSite, validateExport } from "../src/index.ts";

/** A website with one section holding a form whose words try to become markup. */
function withForm(): { doc: RuneDocument; id: string } {
  const doc = createDocument({ name: "Forms", kind: "website" });
  const page = doc.pages[doc.pageOrder[0]!]!;
  const section = createId("n");
  const id = createId("n");
  doc.nodes[page.rootId]!.children.push(section);
  doc.nodes[section] = {
    id: section,
    type: "section",
    parentId: page.rootId,
    children: [id],
    props: {},
    style: { base: {} },
  };
  doc.nodes[id] = {
    id,
    type: "frame",
    parentId: section,
    children: [],
    props: { form: { ...DEFAULT_FORM, thanks: '"><script>alert(1)</script>' } },
    style: { base: {} },
  };
  return { doc, id };
}

describe("contact forms", () => {
  it("are exported as a disabled preview that carries its definition as data", () => {
    const { doc, id } = withForm();
    const { files, warnings } = exportSite(doc);
    const html = String(files.get("index.html"));
    expect(html).toContain(`data-form="{&quot;id&quot;:&quot;${id}&quot;`);
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain('<input type="email" disabled="">');
    expect(html).toContain('<textarea disabled=""></textarea>');
    expect(String(files.get("styles.css"))).toContain(".rfm{");
    expect(warnings).toContain("A contact form only sends on a published page");
    expect(validateExport(files).problems).toEqual([]);
  });

  it("stay disabled in the React export", () => {
    const { files } = exportReact(withForm().doc);
    const source = [...files.values()].filter((v) => typeof v === "string").join("\n");
    expect(source).toContain("disabled={true}");
    expect(source).not.toContain('disabled=""');
  });

  it("have no password or hidden kind, and no two fields of one name", () => {
    const { doc, id } = withForm();
    expect(validateDocument(doc).ok).toBe(true);
    const node = doc.nodes[id] as { props: { form: unknown } };
    for (const fields of [
      [{ id: "fa", label: "A", kind: "password" }],
      [{ id: "fa", label: "A", kind: "hidden" }],
      [
        { id: "fa", label: "A", kind: "text" },
        { id: "fa", label: "B", kind: "text" },
      ],
    ]) {
      node.props.form = { ...DEFAULT_FORM, fields };
      expect(validateDocument(doc).ok).toBe(false);
    }
  });
});
