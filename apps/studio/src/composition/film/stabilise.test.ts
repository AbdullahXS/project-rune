import { createLayer, type LayerOf } from "@rune/document";
import { describe, expect, it } from "vitest";
import { sample } from "../testing.ts";
import { usedStretch } from "./stabilise.ts";

const clip = (props: object, end = 4) => {
  const made = sample(["A"]);
  const comp = made.doc.compositions?.[made.compId];
  if (!comp) throw new Error("missing");
  return createLayer(comp, "video", {
    start: 0,
    end,
    props: { assetId: "a_abcdefgh", ...props },
  }) as LayerOf<"video">;
};

describe("what stabilising looks at", () => {
  it("is the stretch of the file the clip plays", () => {
    expect(usedStretch(clip({ offset: 2, speed: 2 }), 60)).toEqual([2, 10]);
    expect(usedStretch(clip({ offset: 8 }), 10)).toEqual([8, 10]);
    expect(usedStretch(clip({ offset: 8, loop: true }), 10)).toEqual([0, 10]);
  });
});
