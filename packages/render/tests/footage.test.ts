import type { FrameLayer } from "@rune/motion";
import { describe, expect, it } from "vitest";
import { holdFootage, videoUses } from "../src/footage/collect.ts";

const video = (id: string, time: number, matte?: FrameLayer) =>
  ({
    id,
    content: { type: "video", assetId: "a", time },
    ...(matte && { matte: { layer: matte, mode: "alpha" } }),
  }) as unknown as FrameLayer;

const nested = (layers: FrameLayer[]) =>
  ({ id: "n", content: { type: "comp", frame: { layers } } }) as unknown as FrameLayer;

describe("footage of a frame", () => {
  it("finds mattes and nested compositions, each moment once", () => {
    const uses = videoUses([video("x", 1, video("m", 2)), nested([video("y", 1), video("z", 3)])]);
    expect(uses.map((u) => u.time)).toEqual([1, 2, 3]);
  });

  it("holds the middle of the shutter's picture through motion blur", () => {
    const held = holdFootage(video("x", 1, video("m", 1)), video("x", 1.1, video("m", 1.2)));
    expect(videoUses([held]).map((u) => u.time)).toEqual([1]);
    const inside = holdFootage(nested([video("y", 1)]), nested([video("y", 1.1)]));
    expect(videoUses([inside]).map((u) => u.time)).toEqual([1]);
    const own = video("x", 1.1);
    expect(holdFootage(undefined, own)).toBe(own);
  });
});
