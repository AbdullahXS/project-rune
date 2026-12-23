/** Graphic designs: one or more artboards composed for the chosen size. */
import { createId, type IdFactory, type NodeSpec, type RuneDocument } from "@rune/document";
import { getEntry } from "../catalog.ts";
import { type ProjectOptions, planFrames } from "../options.ts";
import { Scene, token } from "../scene.ts";
import { getSize } from "../sizes.ts";
import { resolveTheme } from "../theme.ts";
import { pitch } from "./decks.ts";
import { createGraphicKit, type Design } from "./kit.ts";
import { jazz } from "./posters.ts";
import { event, launch, quote, sale } from "./social.ts";

export const DESIGNS: Readonly<Record<string, Design>> = {
  "gfx-launch": launch,
  "gfx-quote": quote,
  "gfx-sale": sale,
  "gfx-event": event,
  "gfx-poster-jazz": jazz,
  "gfx-deck-pitch": pitch,
};

const GAP = 160;

export function createGraphicProject(
  id: string,
  options: ProjectOptions & { ids?: IdFactory },
): RuneDocument {
  const entry = getEntry(id);
  const design = DESIGNS[id];
  if (!entry || entry.kind !== "graphic" || !design) throw new Error(`Unknown design "${id}"`);
  const { width, height } = options.size ?? getSize(entry.sizes![0]!)!;
  const theme = resolveTheme({ ...entry.look, radius: entry.look.radius }, options);
  const scene = new Scene(theme, options.ids ?? createId);
  const g = createGraphicKit(scene, width, height);
  const planned = planFrames(entry, options.include);
  const perRow = width > height ? 3 : 4;
  return scene.document(
    { name: options.name, kind: "graphic", now: options.now },
    planned.map((f, i) => {
      const section: NodeSpec = {
        type: "section",
        name: "Artboard",
        style: {
          base: {
            position: "relative",
            width,
            height,
            overflow: "hidden",
            backgroundColor: token("bg"),
          },
        },
        children: design[f.key]!(g),
      };
      return {
        name: f.name,
        slug: f.slug,
        width,
        height,
        position: { x: (i % perRow) * (width + GAP), y: Math.floor(i / perRow) * (height + GAP) },
        sections: [section],
      };
    }),
  );
}
