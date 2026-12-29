import { expect, it } from "vitest";
import { openSections, panelView, readView } from "./view.ts";

it("falls back to the defaults for anything unknown", () => {
  const usual = {
    density: "comfortable",
    pages: "pictures",
    swatches: true,
    spelling: true,
    sections: {},
  };
  for (const text of [null, "", "no json", "null", "[]", '{"density":7,"sections":"x"}'])
    expect(readView(text)).toEqual(usual);
  expect(
    readView('{"density":"compact","swatches":false,"sections":{"fill":false,"a":1}}'),
  ).toEqual({ ...usual, density: "compact", swatches: false, sections: { fill: false } });
});

it("remembers that spelling is not checked", () => {
  expect(readView('{"spelling":false}').spelling).toBe(false);
});

it("remembers which sections were closed and marks the density on the page", () => {
  openSections(["fill", "layout"], false);
  openSections(["layout"], true);
  panelView.setState({ density: "compact" });
  expect(readView(localStorage.getItem("rune.panel-view")).sections).toEqual({
    fill: false,
    layout: true,
  });
  expect(document.documentElement.dataset.density).toBe("compact");
});
