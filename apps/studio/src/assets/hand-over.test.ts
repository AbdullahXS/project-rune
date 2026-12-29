// @vitest-environment node
import { commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { strFromU8 } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openZip } from "../features/zip.ts";
import type { PlatformAdapter } from "../platform/types.ts";
import { createWebPlatform } from "../platform/web.ts";

let platform: PlatformAdapter;
vi.mock("../platform/index.ts", async (load) => ({
  ...(await load<object>()),
  getPlatform: () => platform,
}));
const { handOver, named, namer } = await import("./hand-over.ts");

let count = 0;
beforeEach(() => {
  platform = createWebPlatform(`hand-${++count}`);
});

async function job(): Promise<RuneDocument> {
  const { sha256 } = await platform.blobs.put(new TextEncoder().encode("pixels"), "image/jpeg");
  const proof = await platform.blobs.put(new TextEncoder().encode("%PDF"), "application/pdf");
  const doc = createDocument({ name: "Bakery: Menu" });
  const parentId = doc.pages[doc.pageOrder[0] ?? ""]?.rootId ?? "";
  const picture = (name: string, credit?: object) => ({
    id: createId("a"),
    kind: "image" as const,
    name,
    origin: "upload" as const,
    storage: { key: `local/${sha256}`, mime: "image/jpeg", bytes: 6, width: 4, height: 3, sha256 },
    ...(credit && { credit }),
  });
  const bread = picture("Bread.jpg", {
    author: "=Ana",
    license: "CC BY 4.0",
    proof: {
      name: "receipt.pdf",
      key: `local/${proof.sha256}`,
      mime: "application/pdf",
      bytes: 4,
      sha256: proof.sha256,
    },
  });
  const [cake, spare] = [picture("bread"), picture("Spare")];
  const result = commit(
    doc,
    [
      ...[bread, cake, spare].map((asset) => ({ type: "asset.add", params: { asset } })),
      {
        type: "node.insert",
        params: {
          parentId,
          node: {
            type: "section",
            children: [bread, cake].map((a) => ({ type: "image", props: { assetId: a.id } })),
          },
        },
      },
    ],
    { actor: "user" },
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.doc;
}
const all = { added: [], finals: true, project: true, originals: true, fonts: true };
const options = {
  activePageId: "",
  signal: new AbortController().signal,
  onProgress: () => {},
  finals: async () => ({ files: [{ name: "Menu.pdf", data: new Uint8Array([1]) }], notes: [] }),
};

describe("collect for hand-over", () => {
  it("puts everything into named folders with a list of licences", async () => {
    const film = new File(["film"], "Menu.pdf");
    const result = await handOver(await job(), { ...all, added: [film] }, options);
    expect(result.name).toBe("Bakery Menu hand-over.zip");
    expect(result.notes).toEqual([]);
    const zip = await openZip(result.file, 100);
    expect(zip.entries.map((e) => e.name).sort()).toEqual([
      "Bakery Menu/Final files/Menu-2.pdf",
      "Bakery Menu/Final files/Menu.pdf",
      "Bakery Menu/Licences/Bread.jpg proof.pdf",
      "Bakery Menu/Licences/Licences.csv",
      "Bakery Menu/Originals/Pictures/Bread.jpg",
      "Bakery Menu/Originals/Pictures/bread-2.jpg",
      expect.stringMatching(/^Bakery Menu\/Project\/.+\.rune$/),
    ]);
    const list = zip.entries.find((e) => e.name.endsWith(".csv"));
    const text = strFromU8(await zip.bytes(list!));
    expect(text).toContain(`"'=Ana","CC BY 4.0"`);
    expect(text).toContain('"Licence unknown"');
    expect(text).not.toContain("Spare");
  });

  it("says how many files are not here", async () => {
    const doc = await job();
    platform = createWebPlatform(`hand-${++count}`);
    const { notes } = await handOver(doc, { ...all, project: false }, options);
    expect(notes).toEqual(["3 files are not on this device."]);
  });

  it("names files so that every system keeps them apart", () => {
    const free = namer();
    expect([free("a/One.png"), free("a/one.png"), free("a/one.png")]).toEqual([
      "a/One.png",
      "a/one-2.png",
      "a/one-3.png",
    ]);
    expect(named("Bread.PNG", "image/jpeg")).toBe("Bread.jpg");
    expect(named("Logo", "font/woff2")).toBe("Logo.woff2");
  });
});
