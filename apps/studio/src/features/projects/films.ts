/** Projects that are compositions: flat films, scenes in 3D, and empty ones. */
import {
  type Composition,
  commit,
  createComposition,
  createId,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { getEntry, LOOKS } from "@rune/patterns/catalog";
import { createFilm, type FilmSettings, filmDocument } from "@rune/patterns/film";
import { resolveTheme } from "@rune/patterns/theme";
import { newSceneLayer } from "../../composition/scene/build.ts";
import { setupOf } from "../../workspaces/setup.ts";
import { BLANK, type BuildInput } from "./project-builder.ts";

/** A film that begins as a scene with one box in it, ready to be changed. */
function boxed(doc: RuneDocument, composition: Composition): RuneDocument {
  const { ops } = newSceneLayer(doc, composition, { type: "shape", shape: "box" });
  const result = commit(doc, ops, { actor: "user", ids: createId });
  if (!result.ok) throw new Error(`Scene failed: ${result.error.message}`);
  return result.doc;
}

export function buildFilm(
  input: BuildInput,
  size: { width: number; height: number },
): RuneDocument {
  const film = setupOf(input.workspace ?? "video").film ?? { fps: 30, seconds: 5 };
  const entry = input.templateId === BLANK ? undefined : getEntry(input.templateId);
  const fps = input.fps ?? film.fps;
  if (entry) return createFilm(entry.id, { ...input, ...size, fps });
  const settings: FilmSettings = {
    name: input.name,
    ...size,
    fps,
    seconds: input.seconds ?? film.seconds,
  };
  const theme = resolveTheme(LOOKS.neutral, input);
  const composition = createComposition({
    name: "Film",
    ...size,
    fps,
    duration: settings.seconds,
  });
  const doc = filmDocument(theme, settings, [{ type: "composition.add", params: { composition } }]);
  return input.workspace === "three-d" ? boxed(doc, composition) : doc;
}

/** Operations that give a project without a film its first one. */
export function firstFilm(
  doc: RuneDocument,
  workspace: string,
): { composition: Composition; ops: Operation[] } {
  const film = setupOf(workspace).film ?? { fps: 30, seconds: 5 };
  const board = Object.values(doc.pages).find((p) => p.artboard)?.artboard;
  // Films have even sides, and an artboard such as a banner makes no useful frame.
  const usable = board && Math.min(board.width, board.height) >= 480;
  const composition = createComposition({
    name: "Film",
    width: usable ? board.width - (board.width % 2) : 1920,
    height: usable ? board.height - (board.height % 2) : 1080,
    fps: film.fps,
    duration: film.seconds,
  });
  const ops: Operation[] = [{ type: "composition.add", params: { composition } }];
  if (workspace === "three-d") {
    ops.push(...newSceneLayer(doc, composition, { type: "shape", shape: "box" }).ops);
  }
  return { composition, ops };
}
