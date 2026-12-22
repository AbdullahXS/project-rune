import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generatedSchemas } from "../src/index.ts";

describe("generated JSON Schemas", () => {
  it("are deterministic", () => {
    expect(JSON.stringify(generatedSchemas())).toBe(JSON.stringify(generatedSchemas()));
  });
  it("match the committed files (run `pnpm --filter @rune/document schemas` to refresh)", () => {
    const entries = Object.entries(generatedSchemas());
    expect(entries.length).toBeGreaterThanOrEqual(2);
    for (const [file, schema] of entries) {
      const disk = readFileSync(
        fileURLToPath(new URL(`../schemas/${file}`, import.meta.url)),
        "utf8",
      );
      expect(disk, file).toBe(`${JSON.stringify(schema, null, 2)}\n`);
    }
  });
});
