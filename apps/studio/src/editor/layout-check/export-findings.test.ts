import { describe, expect, it } from "vitest";
import type { ExportSettings } from "../export/settings.ts";
import { exportNotes } from "./export-findings.ts";
import type { MeasuredPage } from "./measure.ts";

const page = (stretch: number, more: Partial<MeasuredPage> = {}): MeasuredPage => ({
  pageId: "p",
  frame: { width: 1000, height: 500 },
  elements: [],
  pictures: [{ nodeId: "n", stretch }],
  pictureText: [],
  effects: [],
  ...more,
});
const settings = (patch: Partial<ExportSettings>) =>
  ({ format: "png", scales: [1], ...patch }) as ExportSettings;
const ids = (p: MeasuredPage, patch: Partial<ExportSettings> = {}) =>
  exportNotes([p], settings(patch)).map((n) => n.id);

describe("pictures and flattening in the export check", () => {
  it("reports a picture that the chosen size enlarges", () => {
    expect(ids(page(0.8))).toEqual([]);
    expect(ids(page(0.8), { scales: [1, 2] })).toEqual(["small"]);
    expect(ids(page(0.8), { width: 2000 })).toEqual(["small"]);
    expect(ids(page(0.8), { height: 500 })).toEqual([]);
  });

  it("does not report what cannot be seen, or a format with its own measure", () => {
    expect(ids(page(1.1))).toEqual([]);
    expect(ids(page(3), { format: "website" })).toEqual([]);
    expect(ids(page(3), { format: "tiff" })).toEqual([]);
  });

  it("says which words a slide holds as pictures, and only for slides", () => {
    const turned = page(0.1, { pictureText: ["t", "t"] });
    expect(exportNotes([turned], settings({ format: "pptx" }))[0]?.nodeIds).toEqual(["t"]);
    expect(ids(turned)).toEqual([]);
  });
});
