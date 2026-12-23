import type { RuneNode } from "@rune/document";
import { expect, it } from "vitest";
import { designColours, splitAlpha, withAlpha } from "./colour-value.ts";

it("separates a colour from its opacity and puts them back", () => {
  expect(splitAlpha("#abc")).toEqual({ base: "#aabbcc", opacity: 100 });
  expect(splitAlpha("#11223380")).toEqual({ base: "#112233", opacity: 50 });
  expect(splitAlpha("transparent")).toBeUndefined();
  expect(splitAlpha({ token: "color.accent" })).toBeUndefined();
  for (let o = 0; o <= 100; o++) expect(splitAlpha(withAlpha("#112233", o))?.opacity).toBe(o);
  expect(withAlpha("#112233", 100)).toBe("#112233");
});

it("lists the design's own colours, most used first, without those of the design system", () => {
  const node = (style: unknown) => ({ style }) as RuneNode;
  const nodes = {
    a: node({ base: { color: "#ABCDEF", backgroundColor: "#ff0000" } }),
    b: node({ base: { color: { token: "color.text" } }, hover: { color: "#ff0000" } }),
    c: node({ base: { backgroundColor: "#123" } }),
  };
  expect(designColours(nodes, ["#112233"])).toEqual(["#ff0000", "#abcdef"]);
  expect(designColours(nodes, [], 1)).toEqual(["#ff0000"]);
});
