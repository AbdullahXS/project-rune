import { commit, createDocument, createId, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { FRAME_GAP, frameAt, freeSpot, layoutFrames, tidyPositions } from "./layout.ts";

const size = () => ({ w: 100, h: 200 });

function pages(count: number, artboard: boolean): RuneDocument {
  let doc = createDocument({ name: "T" });
  const ops = Array.from({ length: count - 1 }, (_, i) => ({
    type: "page.add",
    params: {
      pageId: createId("p"),
      name: `P${i}`,
      slug: `p${i}`,
      ...(artboard && { artboard: { width: 100, height: 200 } }),
    },
  }));
  if (artboard) {
    ops.unshift({
      type: "page.update",
      params: { pageId: doc.pageOrder[0], artboard: { width: 100, height: 200 } },
    } as never);
  }
  const r = commit(doc, ops, { actor: "user" });
  if (!r.ok) throw new Error(r.error.message);
  doc = r.doc;
  return doc;
}

describe("frame layout", () => {
  it("puts unpositioned responsive pages in a row and artboards in a grid", () => {
    const row = [...layoutFrames(pages(4, false), size).values()];
    expect(row.map((r) => r.y)).toEqual([0, 0, 0, 0]);
    const grid = [...layoutFrames(pages(4, true), size).values()];
    expect(grid.map((r) => [r.x, r.y])).toEqual([
      [0, 0],
      [100 + FRAME_GAP, 0],
      [0, 200 + FRAME_GAP],
      [100 + FRAME_GAP, 200 + FRAME_GAP],
    ]);
  });

  it("keeps stored positions and puts the rest to their right", () => {
    const base = pages(2, true);
    const first = base.pageOrder[0]!;
    const doc = {
      ...base,
      pages: { ...base.pages, [first]: { ...base.pages[first]!, position: { x: 500, y: 40 } } },
    };
    const out = layoutFrames(doc, size);
    expect(out.get(first)).toMatchObject({ x: 500, y: 40 });
    expect(out.get(doc.pageOrder[1]!)).toMatchObject({ x: 600 + FRAME_GAP, y: 40 });
  });

  it("finds the frame under a point and a free spot beside one", () => {
    const frames = new Map([
      ["a", { x: 0, y: 0, w: 100, h: 100 }],
      ["b", { x: 100 + FRAME_GAP, y: 0, w: 100, h: 100 }],
    ]);
    expect(frameAt(frames, { x: 50, y: 50 })).toBe("a");
    expect(frameAt(frames, { x: 150, y: 50 })).toBeNull();
    expect(freeSpot(frames.values(), frames.get("a")!, { w: 100, h: 100 }).x).toBe(
      200 + FRAME_GAP * 2,
    );
  });

  it("tidies into rows without overlap", () => {
    const out = [...tidyPositions(["a", "b", "c", "d"], size).values()];
    expect(new Set(out.map((p) => `${p.x},${p.y}`)).size).toBe(4);
  });
});
