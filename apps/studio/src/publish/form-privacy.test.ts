import { createDocument, DEFAULT_FORM, type RuneDocument, sequentialIds } from "@rune/document";
import { expect, it } from "vitest";
import { formWithoutPrivacy } from "./form-privacy.ts";

function page(form: boolean, link?: { href: string; text: string }): RuneDocument {
  const doc = createDocument({ name: "S", kind: "website", ids: sequentialIds() });
  const root = doc.nodes[doc.pages[doc.pageOrder[0] as string]?.rootId as string];
  if (form && root)
    doc.nodes.n_form = {
      ...root,
      id: "n_form",
      type: "frame",
      props: { form: structuredClone(DEFAULT_FORM) },
      children: [],
    } as never;
  if (link && root)
    doc.nodes.n_link = { ...root, id: "n_link", type: "link", props: link, children: [] } as never;
  return doc;
}

it("asks for a privacy link only where a form is", () => {
  expect(formWithoutPrivacy(page(false))).toBe(false);
  expect(formWithoutPrivacy(page(true))).toBe(true);
  expect(formWithoutPrivacy(page(true, { href: "https://a.example/x", text: "Shop" }))).toBe(true);
  expect(formWithoutPrivacy(page(true, { href: "https://a.example/x", text: "Privacy" }))).toBe(
    false,
  );
});
