/** The four sample films that were made to try the engine, as projects to open and take apart. */
import { createDocument, createId, type Operation, type RuneDocument } from "@rune/document";
import { filmDocument } from "@rune/patterns/film";
import type { Theme } from "@rune/patterns/theme";

type Made = { doc: RuneDocument; id: string };
const SAMPLES: Record<string, () => Promise<Made>> = {
  "film-halo": async () => (await import("@rune/render/samples/halo")).haloFilm(createId),
  "film-undertow": async () => {
    const [{ undertowFilm }, { UNDERTOW_STORED }] = await Promise.all([
      import("@rune/render/samples/undertow"),
      import("@rune/render/samples/undertow-stored"),
    ]);
    return undertowFilm(createId, UNDERTOW_STORED);
  },
  "film-vesper": async () => (await import("@rune/render/samples/vesper")).vesperFilm(createId),
  "film-cinder": async () => (await import("@rune/render/samples/cinder")).cinderFilm(createId),
};

/** The film in a project of its own, with an empty poster like every other film. */
export async function sampleFilm(id: string, name: string, theme: Theme): Promise<RuneDocument> {
  const make = SAMPLES[id];
  if (!make) throw new Error(`Unknown sample "${id}"`);
  const { doc, id: main } = await make();
  const comps = Object.values(doc.compositions ?? {});
  const film = comps.find((c) => c.id === main);
  if (!film) throw new Error("The sample has no film");
  // What is shown inside others comes first.
  const inOrder = [...comps.filter((c) => c !== film), film];
  const ops: Operation[] = [
    ...Object.values(doc.assets).map(
      (asset) => ({ type: "asset.add", params: { asset } }) as const,
    ),
    ...Object.values(doc.scenes ?? {}).map(
      (scene) => ({ type: "scene.add", params: { scene } }) as const,
    ),
    ...inOrder.map(
      (composition) => ({ type: "composition.add", params: { composition } }) as const,
    ),
  ];
  const { width, height, fps, duration } = film;
  const made = filmDocument(theme, { name, width, height, fps, seconds: duration }, ops);
  // Its own typeface; the colours are part of the scenes.
  const { font } = createDocument({ name }).dna;
  return { ...made, dna: { ...made.dna, font: { ...made.dna.font, ...font } } };
}
