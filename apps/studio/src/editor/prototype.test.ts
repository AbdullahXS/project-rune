import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { expect, it } from "vitest";
import { op } from "./interface/ops.ts";
import { beginsElsewhere, previewStart, screenSize, setPrototype } from "./prototype.ts";

const base = createDocument({ name: "App", kind: "ui", ids: sequentialIds() });
const home = base.pageOrder[0] as string;
const apply = (doc: typeof base, ops: Operation[]) => {
  const r = commit(doc, ops, { actor: "user", ids: sequentialIds("x") });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};
const doc = apply(base, [
  op("page.update", { pageId: home, artboard: { width: 390, height: 1600 } }),
  op("page.add", { pageId: "p_two00001", name: "Two", slug: "two", rootId: "n_two000001" }),
]);

it("begins where the person is until a starting screen is chosen", () => {
  expect(previewStart(doc, home)).toBe(home);
  expect(beginsElsewhere(doc, home)).toBe(false);
  const next = apply(doc, [setPrototype(doc, { startPageId: "p_two00001" })]);
  expect(previewStart(next, home)).toBe("p_two00001");
  expect(beginsElsewhere(next, home)).toBe(true);
  expect(beginsElsewhere(next, "p_two00001")).toBe(false);
});

it("shows a screen at the size of the device, or its own", () => {
  expect(screenSize(doc, home)).toEqual({ width: 390, height: 1600 });
  const phone = { name: "Phone", width: 390, height: 844 };
  const next = apply(doc, [setPrototype(doc, { device: phone })]);
  expect(screenSize(next, home)).toEqual({ width: 390, height: 844 });
  // Without anything left to say, the settings are gone as well.
  const back = apply(next, [setPrototype(next, { device: undefined })]);
  expect(back.settings.prototype).toBeUndefined();
});
