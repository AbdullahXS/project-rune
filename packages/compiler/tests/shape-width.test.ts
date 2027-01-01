/**
 * A shape that may get narrower than it is wide. In a group that is as wide as its content, a
 * share of the group's width does not count while that width is found. Then only a picture (the
 * drawing itself) gets narrower, not the box around it.
 */
import type { RuneNode, StyleSet } from "@rune/document";
import { expect, it } from "vitest";
import { compileNodeParts } from "../src/document-css.ts";

const css = (style: object, type = "vector") =>
  compileNodeParts(
    {
      id: "n_shape0000001",
      type,
      props: {},
      children: [],
      style: style as StyleSet,
    } as never as RuneNode,
    {},
  ).base ?? "";

it("lets the drawing carry the width where the box may get narrower", () => {
  const out = css({ base: { width: 880, maxWidth: "100%" } });
  expect(out).toMatch(/\.r-n_shape0000001\{[^}]*;width:fit-content;/);
  expect(out).toContain(
    ".r-n_shape0000001>svg{width:880px;min-width:100%;max-width:100%;height:auto;}",
  );
});

it.each([
  ["a set height", { base: { width: 880, maxWidth: "100%", height: 90 } }, "vector"],
  ["no limit", { base: { width: 880 } }, "vector"],
  ["space inside", { base: { width: 880, maxWidth: "100%", paddingLeft: 8 } }, "vector"],
  [
    "another width on phones",
    { base: { width: 880, maxWidth: "100%" }, mobile: { width: 90 } },
    "vector",
  ],
  ["no shape", { base: { width: 880, maxWidth: "100%" } }, "frame"],
])("leaves the box alone with %s", (_, style, type) => {
  const out = css(style, type);
  expect(out).toContain("width:880px");
  expect(out).not.toContain("svg");
});
