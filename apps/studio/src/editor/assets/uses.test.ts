import { type Asset, commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { expect, it } from "vitest";
import { placesOf, swapOps } from "./uses.ts";

const picture = (id: string, extra: object = {}) =>
  ({
    id,
    kind: "image",
    name: id,
    origin: "upload",
    storage: {
      key: `local/${id}`,
      mime: "image/png",
      bytes: 1,
      width: 4,
      height: 4,
      sha256: "b".repeat(64),
    },
    ...extra,
  }) as unknown as Asset;

const apply = (doc: ReturnType<typeof createDocument>, ops: Operation[]) => {
  const r = commit(doc, ops, { actor: "user", ids: sequentialIds("zz") });
  if (!r.ok) throw new Error(r.error.message);
  return r.doc;
};

it("treats a picture and its adjusted copy as one, and clears the copy away", () => {
  const empty = createDocument({ name: "Test", ids: sequentialIds("t") });
  const rootId = empty.pages[empty.pageOrder[0] as string]?.rootId;
  const show = (id: string, assetId: string) => ({
    type: "node.insert",
    params: { parentId: "n_sec0000001", node: { id, type: "image", name: id, props: { assetId } } },
  });
  const doc = apply(empty, [
    { type: "asset.add", params: { asset: picture("a_plain000001") } },
    {
      type: "asset.add",
      params: {
        asset: picture("a_adjust00001", {
          edit: { source: "a_plain000001", adjust: { exposure: 1 } },
        }),
      },
    },
    {
      type: "node.insert",
      params: {
        parentId: rootId,
        node: { id: "n_sec0000001", type: "section", name: "Section", props: {} },
      },
    },
    show("n_one0000001", "a_plain000001"),
    show("n_two0000001", "a_adjust00001"),
  ]);
  const places = placesOf(doc, "a_plain000001");
  expect(places.map((p) => [p.name, p.adjusted])).toEqual([
    ["n_one0000001", false],
    ["n_two0000001", true],
  ]);
  // A picture from outside is added with the same step, so one undo takes back everything.
  const next = picture("a_fresh000001");
  const all = apply(doc, swapOps(doc, places, next));
  expect(placesOf(all, next.id)).toHaveLength(2);
  expect(Object.keys(all.assets).sort()).toEqual(["a_fresh000001", "a_plain000001"]);
  const one = apply(doc, swapOps(doc, places.slice(0, 1), next));
  expect(placesOf(one, "a_plain000001").map((p) => p.name)).toEqual(["n_two0000001"]);
});
