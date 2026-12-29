/** Films for a review: made here from the cloud copy, by the same export as in the Studio. */
import { type Composition, loadDocument, outputPages, type RuneDocument } from "@rune/document";
import { writeSubtitles } from "@rune/motion";
import { api } from "../../api/client.ts";
import { errorMessage } from "../../api/messages.ts";
import { sendInPieces } from "../../api/pieces.ts";
import { type CaptionLayer, cuesForFile } from "../../composition/film/captions.ts";
import { reportError } from "../../engine/errors.ts";
import { production } from "../query.ts";
import type { PageChoice } from "./PagePicker.tsx";

export interface FilmChoice {
  id: string;
  name: string;
  seconds: number;
  /** Part of another film, so nobody is asked about it on its own unless wanted. */
  inside: boolean;
}

export function filmsOf(doc: RuneDocument): FilmChoice[] {
  const all = Object.values(doc.compositions ?? {});
  const used = new Set(
    all.flatMap((c) =>
      Object.values(c.layers).flatMap((l) =>
        l.type === "comp" && l.props.compId !== c.id ? [l.props.compId as string] : [],
      ),
    ),
  );
  return all
    .map((c) => ({ id: c.id, name: c.name, seconds: c.duration, inside: used.has(c.id) }))
    .sort((a, b) => Number(a.inside) - Number(b.inside) || a.name.localeCompare(b.name));
}

/** The films and pages of a cloud project, without fetching its files. */
export async function projectParts(
  projectId: string,
): Promise<{ films: FilmChoice[]; pages: PageChoice[] }> {
  const remote = await api.projects.get(projectId);
  if (!remote.ok) throw new Error(errorMessage(remote.error));
  const loaded = loadDocument(remote.data.document);
  if (!loaded.ok) throw new Error(loaded.message);
  const { doc } = loaded;
  return {
    films: filmsOf(doc),
    pages: outputPages(doc).map((id) => ({ id, name: doc.pages[id]?.name || "Page" })),
  };
}

/** Subtitles that are not part of the picture, for the player. Empty when there are none. */
export function subtitlesOf(comp: Composition): string {
  const layers = Object.values(comp.layers).filter(
    (l): l is CaptionLayer => l.type === "captions" && !l.hidden && !l.props.burn,
  );
  const cues = layers.flatMap((l) => cuesForFile(comp, l)).sort((a, b) => a.start - b.start);
  return cues.length ? writeSubtitles(cues, "vtt", layers[0]?.props.language) : "";
}

const LONG_SIDE = 1920;

/** Seen on a phone, too: at most Full HD, so that nobody waits for more than they can see. */
export const reviewScale = (c: { width: number; height: number }) =>
  Math.min(1, LONG_SIDE / Math.max(c.width, c.height));

export type Step = { name: string; doing: "making" | "sending"; done: number };

export interface MakeFilms {
  orgId: string;
  projectId: string;
  filmIds: string[];
  signal: AbortSignal;
  onStep: (step: Step) => void;
}

/** Something the person can act on, in words for them. */
class Told extends Error {}

/** Renders and uploads the films. Gives the ids for the review, or what went wrong. */
export async function makeFilms(ask: MakeFilms): Promise<{ ids: string[] } | { problem: string }> {
  try {
    return { ids: await make(ask) };
  } catch (error) {
    if (
      error instanceof Told ||
      ["ExportError", "NoEncoder"].includes((error as Error | null)?.name ?? "")
    )
      return { problem: (error as Error).message };
    if (ask.signal.aborted) return { problem: "Stopped." };
    return { problem: reportError(error, "film for a review").message };
  }
}

async function make(ask: MakeFilms): Promise<string[]> {
  const { orgId, projectId, filmIds, signal, onStep } = ask;
  if (filmIds.length === 0) return [];
  const before = await api.projects.get(projectId);
  if (!before.ok) throw new Told(errorMessage(before.error));
  const [{ withFiles }, { filmFile }] = await Promise.all([
    import("../deliveries/render.ts"),
    import("../render-film.ts"),
  ]);
  const doc = await withFiles(projectId, before.data.document);
  const made: string[] = [];
  for (const id of filmIds) {
    const comp = doc.compositions?.[id];
    if (!comp) throw new Told("A film is no longer in this project.");
    const step = (doing: Step["doing"], done: number) => onStep({ name: comp.name, doing, done });
    step("making", 0);
    const scale = reviewScale(comp);
    const { blob, width, height } = await filmFile(doc, comp, {
      scale,
      quality: "standard",
      signal,
      onProgress: (done) => step("making", done),
    });
    step("sending", 0);
    const sent = await sendInPieces(api.http, orgId, blob, `${comp.name}`.slice(0, 200), {
      signal,
      onProgress: (done) => step("sending", done),
    });
    if (!sent.ok) throw new Told(errorMessage(sent.error));
    const added = await production.reviews.addFilm(orgId, {
      upload_id: sent.data,
      project_id: projectId,
      composition_id: id,
      name: comp.name.trim().slice(0, 200) || "Film",
      width,
      height,
      fps: comp.fps,
      duration_ms: Math.max(1, Math.round(comp.duration * 1000)),
      subtitles: subtitlesOf(comp),
    });
    if (!added.ok) throw new Told(errorMessage(added.error));
    made.push(added.data.id);
  }
  // The review freezes the project as it is now; the film has to show the same.
  const after = await api.projects.get(projectId);
  if (!after.ok) throw new Told(errorMessage(after.error));
  if (after.data.revision !== before.data.revision)
    throw new Told(
      "The project was changed while the film was made. Send it again to include that.",
    );
  return made;
}
