/**
 * https://fontsource.org/docs/api. The whole list is fetched once and searched here, so the search
 * words are never sent.
 */
import { type Json, list, record, text, words } from "./json.ts";
import { licenceOf } from "./licence.ts";
import { type Ask, getJson, OnlineError } from "./net.ts";
import type { Result } from "./types.ts";

const API = "https://api.fontsource.org/v1/fonts";
let families: Json[] | null = null;

export const forgetFonts = () => {
  families = null;
};

export async function searchFonts(query: string, ask: Ask): Promise<Result[]> {
  families ??= list(await getJson("fontsource", API, ask)).map(record);
  const wanted = words(query);
  return families
    .filter((font) => {
      const about = `${String(font.family)} ${String(font.category)}`.toLowerCase();
      return wanted.every((word) => about.includes(word));
    })
    .slice(0, 16)
    .flatMap((font): Result[] => {
      const id = /^[a-z0-9-]+$/.exec(String(font.id))?.[0];
      const name = text(font.family, 80);
      const licence = licenceOf(text(font.license));
      if (!id || !name || !licence) return [];
      return [
        {
          source: "fontsource",
          id,
          kind: "font",
          name,
          licence,
          page: `https://fontsource.org/fonts/${id}`,
        },
      ];
    });
}

/** The regular upright WOFF2 of the family's own alphabet (Latin where it has one). */
export async function fontFile(id: string, ask: Ask): Promise<string> {
  const font = record(await getJson("fontsource", `${API}/${encodeURIComponent(id)}`, ask));
  const variants = record(font.variants);
  const weight = "400" in variants ? "400" : Object.keys(variants)[0];
  const styles = record(variants[weight ?? ""]);
  const subsets = record(styles.normal ?? Object.values(styles)[0]);
  const file = record(
    subsets.latin ?? subsets[String(font.defSubset)] ?? Object.values(subsets)[0],
  );
  const url = text(record(file.url).woff2, 2000);
  if (!url) throw new OnlineError("This font has no web file.");
  return url;
}
