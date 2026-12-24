import { loadDocument, sequentialIds, validateDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { entrySizes, FILM_ENTRIES } from "../src/catalog.ts";
import { createFilm, FILMS } from "../src/film/index.ts";

describe("films", () => {
  for (const entry of FILM_ENTRIES.filter((e) => FILMS[e.id])) {
    it(`${entry.id} is a valid composition at every size and frame rate`, () => {
      for (const { width, height } of entrySizes(entry)) {
        for (const fps of [24, 60]) {
          const doc = createFilm(entry.id, { name: "F", width, height, fps, ids: sequentialIds() });
          expect(validateDocument(doc)).toMatchObject({ ok: true });
          expect(loadDocument(JSON.parse(JSON.stringify(doc)))).toMatchObject({ ok: true });
          const [comp] = Object.values(doc.compositions ?? {});
          expect(comp).toMatchObject({ width, height, fps, duration: entry.seconds });
          for (const layer of Object.values(comp?.layers ?? {})) {
            expect(layer.end, layer.name).toBeGreaterThan(layer.start);
            expect(layer.end, layer.name).toBeLessThanOrEqual(comp!.duration + 1e-6);
          }
        }
      }
    });
  }
  it("follows the chosen colours", () => {
    const make = (paletteId?: string) =>
      createFilm("film-logo", { name: "F", width: 1920, height: 1080, fps: 30, paletteId });
    expect(make("midnight").dna.color.accent?.value).not.toBe(make().dna.color.accent?.value);
  });
});
