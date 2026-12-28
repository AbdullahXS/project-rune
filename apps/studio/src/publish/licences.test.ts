import { type Asset, createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { licences } from "./licences.ts";

describe("recorded licences", () => {
  it("lists only what is used, and says which have run out", () => {
    const doc = createDocument({ name: "L", kind: "website", ids: sequentialIds() });
    const root = doc.pages[doc.pageOrder[0] as string]?.rootId as string;
    const picture = (id: string, until?: string) => ({
      id,
      kind: "image" as const,
      name: id,
      storage: {
        key: "k",
        mime: "image/png" as const,
        bytes: 1,
        width: 1,
        height: 1,
        sha256: "0".repeat(64),
      },
      credit: { license: "Stock", ...(until && { until }) },
    });
    const ids = ["a_oldold01", "a_lastday1", "a_nodate01", "a_unused01"];
    const dates = ["2026-01-31", "2026-02-01", undefined, "2000-01-01"];
    ids.forEach((id, i) => {
      doc.assets[id] = picture(id, dates[i]) as Asset;
    });
    ids.slice(0, 3).forEach((assetId, i) => {
      const id = `n_picture${i}`;
      doc.nodes[root]?.children.push(id);
      doc.nodes[id] = {
        id,
        type: "image",
        parentId: root,
        children: [],
        props: { assetId },
        style: { base: {} },
      };
    });
    expect(licences(doc, "2026-02-01").map((l) => [l.assetId, l.expired])).toEqual([
      ["a_oldold01", true],
      ["a_lastday1", false],
      ["a_nodate01", false],
    ]);
  });
});
