import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadDocument } from "../src/index.ts";

/** Projects as earlier versions of Rune wrote them. Never edit or regenerate these files. */
const dir = new URL("./fixtures/", import.meta.url);

describe("projects from earlier versions", () => {
  it.each(readdirSync(dir).filter((f) => f.startsWith("project-")))(
    "%s opens unchanged",
    (file) => {
      const raw: unknown = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
      const loaded = loadDocument(structuredClone(raw));
      expect(loaded).toMatchObject({ ok: true });
      // Nothing is rewritten on opening, so an older Rune could still read what is saved back.
      if (loaded.ok) expect(loaded.doc).toEqual(raw);
    },
  );
});
