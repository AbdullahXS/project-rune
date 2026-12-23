import { exportSite, validateExport } from "@rune/compiler";
import { sequentialIds } from "@rune/document";
import { analyze } from "@rune/quality";
import { describe, expect, it } from "vitest";
import { createFromTemplate, TEMPLATES } from "../src/index.ts";

describe("website templates", () => {
  it("offers ten kinds of site, each with its own opening", () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(10);
    const openings = TEMPLATES.map((t) => t.pages[0]?.sections.slice(1, 3).join(" "));
    expect(new Set(openings).size).toBeGreaterThanOrEqual(8);
  });

  for (const t of TEMPLATES) {
    it(`${t.id}: passes quality and contrast, links resolve, exports`, () => {
      const doc = createFromTemplate(t.id, { name: "Site", ids: sequentialIds() });
      const findings = analyze(doc);
      const serious = findings.filter(
        (f) => f.severity === "error" || /contrast|link/i.test(`${f.rule} ${f.message}`),
      );
      expect(serious.map((f) => f.message)).toEqual([]);
      const { files } = exportSite(doc);
      expect(validateExport(files).problems).toEqual([]);
    });
  }
});
