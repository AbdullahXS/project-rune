/** Dropdowns, disclosures, switches and floating surfaces are drawn once, in ui/styles.css. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

const src = join(import.meta.dirname, "..");
const sheets = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
  (file) => file.endsWith(".css") && !/^ui[\\/]/.test(file),
);

it("no screen draws its own version of a shared control", () => {
  expect(sheets.length).toBeGreaterThan(20);
  const own = sheets.flatMap((file) => {
    const css = readFileSync(join(src, file), "utf8");
    return [
      /appearance:\s*none/,
      /summary[^{,]*::(?:before|after|marker|-webkit-details-marker)/,
      /select[^{},;]*option/,
      /backdrop-filter:\s*blur\(30px\)/,
    ].flatMap((rule) => (rule.test(css) ? [`${file}: ${rule.source}`] : []));
  });
  expect(own).toEqual([]);
});
