/** Asks every source of a kind at once and reports each answer as it comes. */
import type { StockKind } from "../kinds.ts";
import { searchAmbient } from "./ambientcg.ts";
import { searchCleveland } from "./cleveland.ts";
import { searchCommons, searchDrawings, searchFilms, searchSounds } from "./commons.ts";
import { searchFonts } from "./fontsource.ts";
import { searchIconify } from "./iconify.ts";
import { searchMet } from "./met.ts";
import { searchNasa } from "./nasa.ts";
import { type Ask, OnlineError } from "./net.ts";
import { searchScene, searchTextures } from "./polyhaven.ts";
import { type Source, type SourceId, sourcesFor } from "./sources.ts";
import type { Result } from "./types.ts";

type Adapter = (query: string, ask: Ask) => Promise<Result[]>;

const ADAPTERS: Record<SourceId, Partial<Record<StockKind, Adapter>>> = {
  commons: {
    pictures: searchCommons,
    illustrations: searchDrawings,
    films: searchFilms,
    sounds: searchSounds,
  },
  cleveland: { pictures: searchCleveland },
  nasa: { pictures: searchNasa },
  ambientcg: { textures: searchAmbient },
  met: { pictures: searchMet },
  iconify: { icons: searchIconify },
  fontsource: { fonts: searchFonts },
  polyhaven: { textures: searchTextures, scene: searchScene },
};

export type Answer =
  | { state: "waiting" }
  | { state: "done"; results: Result[] }
  | { state: "failed"; message: string };

export async function searchOnline(
  kind: StockKind,
  query: string,
  signal: AbortSignal,
  report: (source: Source, answer: Answer) => void,
): Promise<void> {
  const asked = query.trim().slice(0, 200);
  if (!asked) return;
  await Promise.all(
    sourcesFor(kind).map(async (source) => {
      const adapter = ADAPTERS[source.id][kind];
      if (!adapter) return;
      let answer: Answer;
      try {
        answer = { state: "done", results: await adapter(asked, { signal }) };
      } catch (error) {
        const message = error instanceof OnlineError ? error.message : "The search failed.";
        answer = { state: "failed", message };
      }
      if (!signal.aborted) report(source, answer);
    }),
  );
}
