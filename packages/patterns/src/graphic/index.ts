/** Graphic designs: one or more artboards composed for the chosen size. */
import { createId, type IdFactory, type NodeSpec, type RuneDocument } from "@rune/document";
import { entrySizes, getEntry } from "../catalog.ts";
import { type ProjectOptions, planFrames } from "../options.ts";
import { Scene, token } from "../scene.ts";
import { resolveTheme } from "../theme.ts";
import { adApp, adCoffee } from "./ads.ts";
import { brandSheet, logoGeometric, logoMonogram } from "./brand.ts";
import { pitch } from "./decks.ts";
import { bistro, cafeMenu, certificate, invoice, letterhead } from "./documents.ts";
import { newsletter, offer } from "./emails.ts";
import { createGraphicKit, type Design } from "./kit.ts";
import { proposal, review } from "./more-decks.ts";
import { pinRecipe, thumbCode, thumbTalk, tips } from "./more-social.ts";
import { boxPack, jarLabel, marketLabel, report } from "./packaging.ts";
import {
  contactSheet,
  landscape,
  nightCity,
  patternArches,
  patternRibbons,
  patternScales,
  patternTerrazzo,
  photoPair,
  photoPrint,
  stillLife,
} from "./pictures.ts";
import { jazz } from "./posters.ts";
import { cardClassic, cardStudio, gym, market, openHouse, show } from "./print.ts";
import { event, launch, quote, sale } from "./social.ts";
import { storyCountdown, storyDrink, storyTravel } from "./stories.ts";

export const DESIGNS: Readonly<Record<string, Design>> = {
  "gfx-launch": launch,
  "gfx-quote": quote,
  "gfx-sale": sale,
  "gfx-event": event,
  "gfx-poster-jazz": jazz,
  "gfx-deck-pitch": pitch,
  "gfx-tips": tips,
  "gfx-story-drink": storyDrink,
  "gfx-story-countdown": storyCountdown,
  "gfx-story-travel": storyTravel,
  "gfx-thumb-code": thumbCode,
  "gfx-thumb-talk": thumbTalk,
  "gfx-pin-recipe": pinRecipe,
  "gfx-deck-review": review,
  "gfx-deck-proposal": proposal,
  "gfx-poster-show": show,
  "gfx-poster-market": market,
  "gfx-flyer-gym": gym,
  "gfx-flyer-house": openHouse,
  "gfx-card-studio": cardStudio,
  "gfx-card-classic": cardClassic,
  "gfx-invoice": invoice,
  "gfx-letterhead": letterhead,
  "gfx-ad-app": adApp,
  "gfx-ad-coffee": adCoffee,
  "gfx-certificate": certificate,
  "gfx-menu-bistro": bistro,
  "gfx-menu-cafe": cafeMenu,
  "gfx-report": report,
  "gfx-email-news": newsletter,
  "gfx-email-offer": offer,
  "gfx-logo-geometric": logoGeometric,
  "gfx-logo-monogram": logoMonogram,
  "gfx-brand-sheet": brandSheet,
  "gfx-photo-print": photoPrint,
  "gfx-photo-pair": photoPair,
  "gfx-photo-sheet": contactSheet,
  "gfx-art-landscape": landscape,
  "gfx-art-still-life": stillLife,
  "gfx-art-city": nightCity,
  "gfx-pattern-scales": patternScales,
  "gfx-pattern-terrazzo": patternTerrazzo,
  "gfx-pattern-ribbons": patternRibbons,
  "gfx-pattern-arches": patternArches,
  "gfx-pack-jar": jarLabel,
  "gfx-pack-box": boxPack,
  "gfx-pack-bottle": marketLabel,
};

const GAP = 160;

export function createGraphicProject(
  id: string,
  options: ProjectOptions & { ids?: IdFactory },
): RuneDocument {
  const entry = getEntry(id);
  const design = DESIGNS[id];
  if (!entry || entry.kind !== "graphic" || !design) throw new Error(`Unknown design "${id}"`);
  const { width, height } = options.size ?? entrySizes(entry)[0]!;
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
