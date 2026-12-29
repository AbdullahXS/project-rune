import { commit, createDocument, type Operation, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { keepOneOps, sameFiles } from "./duplicates.ts";

const file = (letter: string) => letter.repeat(64);
const image = (id: string, letter: string, more: object = {}) => ({
  id,
  kind: "image",
  name: id,
  origin: "upload",
  storage: {
    key: `local/${file(letter)}`,
    mime: "image/png",
    bytes: 10,
    width: 20,
    height: 10,
    sha256: file(letter),
  },
  ...more,
});
const [ONE, TWO, THREE, COPY] = ["a_one0001", "a_two0001", "a_three01", "a_copy001"];

const apply = (doc: RuneDocument, ops: Operation[]) => {
  const result = commit(doc, ops, { actor: "user" });
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
};
/** Shows `used`, holds all. */
function design(assets: object[], used: string[]) {
  const doc = createDocument({ name: "Twice" });
  const parentId = doc.pages[doc.pageOrder[0] as string]?.rootId;
  const children = used.map((assetId) => ({ type: "image", props: { assetId } }));
  return apply(doc, [
    ...assets.map((asset) => ({ type: "asset.add", params: { asset } })),
    { type: "node.insert", params: { parentId, node: { type: "section", children } } },
  ] as Operation[]);
}
const shown = (doc: RuneDocument) =>
  Object.values(doc.nodes).flatMap((n) => (n.type === "image" ? [n.props.assetId] : []));

describe("one file in the place of several", () => {
  it("lets go of a second one that nothing uses", () => {
    const doc = design([image(ONE, "a"), image(TWO, "a", { tags: ["sea"] })], [ONE]);
    expect(sameFiles(doc)).toHaveLength(1);
    const after = apply(doc, keepOneOps(doc, ONE));
    expect(Object.keys(after.assets)).toEqual([ONE]);
    expect(after.assets[ONE]?.tags).toEqual(["sea"]);
    expect(shown(after)).toEqual([ONE]);
  });

  it("shows the kept one everywhere", () => {
    const doc = design([image(ONE, "a"), image(TWO, "a"), image(THREE, "b")], [ONE, TWO, THREE]);
    const after = apply(doc, keepOneOps(doc, ONE));
    expect(Object.keys(after.assets).sort()).toEqual([ONE, THREE].sort());
    expect(shown(after)).toEqual([ONE, ONE, THREE]);
  });

  it("keeps a picture that an adjusted one is made from", () => {
    const edit = { source: TWO, adjust: { exposure: 0.5 } };
    const doc = design(
      [image(ONE, "a"), image(TWO, "a"), image(COPY, "c", { edit })],
      [ONE, TWO, COPY],
    );
    const after = apply(doc, keepOneOps(doc, ONE));
    expect(Object.keys(after.assets).sort()).toEqual([ONE, TWO, COPY].sort());
    expect(shown(after)).toEqual([ONE, ONE, COPY]);
  });
});
