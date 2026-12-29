// @vitest-environment node
import { type Asset, commit, createDocument, createId, loadDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { withoutLost } from "./old-versions.ts";

let count = 0;
function picture(name: string): Asset & { kind: "image" } {
  const sha256 = (++count).toString(16).padStart(64, "0");
  const file = { mime: "image/png" as const, bytes: 9, width: 4, height: 3, sha256 };
  return {
    id: createId("a"),
    kind: "image",
    name,
    origin: "upload",
    storage: { key: `local/${sha256}`, ...file },
  };
}

/** A project that holds `unused` and shows `used`. */
function project(unused: Asset[], used: Asset[] = []) {
  const doc = createDocument({ name: "Poster" });
  const parentId = doc.pages[doc.pageOrder[0]!]!.rootId;
  const section = createId("n");
  const result = commit(
    doc,
    [
      ...[...unused, ...used].map((asset) => ({ type: "asset.add", params: { asset } })),
      { type: "node.insert", params: { parentId, node: { id: section, type: "section" } } },
      ...used.map((asset) => ({
        type: "node.insert",
        params: { parentId: section, node: { type: "image", props: { assetId: asset.id } } },
      })),
    ],
    { actor: "user" },
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
}
const gone = (...lost: Asset[]) => {
  const files = new Set(lost.map((a) => (a.kind === "vector" ? "" : a.storage.sha256)));
  return { has: async (sha: string) => !files.has(sha) };
};

describe("an earlier version whose files are gone", () => {
  it("comes without the unused entries, and can be brought back whole", async () => {
    const [free, here, shown] = [picture("free"), picture("here"), picture("shown")];
    const then = project([free, here], [shown]);
    const read = await withoutLost(then, gone(free));
    const both = [here.id, shown.id].sort();
    expect(Object.keys(read.assets).sort()).toEqual(both);
    expect(loadDocument(read).ok).toBe(true);
    const back = commit(
      { ...project([]), id: then.id },
      [{ type: "version.restore", params: { document: read } }],
      { actor: "user" },
    );
    expect(back.ok && Object.keys(back.doc.assets).sort()).toEqual(both);
    // What is stored is not changed.
    expect(then.assets[free.id]).toBeDefined();
  });

  it("keeps an entry it uses, so that it is told as missing", async () => {
    const shown = picture("shown");
    const then = project([], [shown]);
    expect(await withoutLost(then, gone(shown))).toBe(then);
  });

  it("keeps what a picture that is still there was made from", async () => {
    const source = picture("source");
    const edit = { source: source.id, adjust: {} };
    const copy = { ...picture("copy"), edit } as unknown as Asset;
    const then = project([source]);
    const all = { ...then, assets: { ...then.assets, [copy.id]: copy } };
    expect(Object.keys((await withoutLost(all, gone(source))).assets)).toContain(source.id);
    expect(Object.keys((await withoutLost(all, gone(source, copy))).assets)).toEqual([]);
  });
});
