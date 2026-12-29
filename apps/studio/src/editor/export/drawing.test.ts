import { expect, it } from "vitest";
import { asMeasured } from "./drawing.ts";

it("sets words as wide as they were measured, and leaves pieces alone that end in a space", () => {
  expect(asMeasured('<tspan x="4" data-w="81.5" data-b="0">walks.example</tspan>')).toBe(
    '<tspan x="4" textLength="81.5" lengthAdjust="spacingAndGlyphs" data-b="0">walks.example</tspan>',
  );
  // The measured width is that of the words without the space after them.
  const open = '<tspan x="4" data-w="30">and </tspan>';
  expect(asMeasured(open)).toBe(open);
  const holder = '<text data-w="30"><tspan>a</tspan></text>';
  expect(asMeasured(holder)).toBe(holder);
});
