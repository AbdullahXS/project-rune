/** Graphic designs: one or more artboards composed for the chosen size. */
import { createId, type IdFactory, type NodeSpec, type RuneDocument } from "@rune/document";
import { entrySizes, getEntry } from "../catalog.ts";
import { type ProjectOptions, planFrames } from "../options.ts";
import { Scene, token } from "../scene.ts";
import { resolveTheme } from "../theme.ts";
import { adApp, adCoffee } from "./ads.ts";
import {
  baker,
  kayaks,
  late,
  nightTrain,
  opera,
  paint,
  repair,
  savings,
  seeds,
  swim,
} from "./adverts.ts";
import { brandSheet, logoGeometric, logoMonogram } from "./brand.ts";
import { pitch } from "./decks.ts";
import { field, lesson, nightLamp, portfolio, talk } from "./decks-talks.ts";
import { firstWeek, quarter, thesis, workshop } from "./decks-work.ts";
import { bistro, cafeMenu, certificate, invoice, letterhead } from "./documents.ts";
import { cutPaper, houseCut, wallCats, whale } from "./drawings.ts";
import { glasshouse, lighthouse, longTable, nineFish, viaduct } from "./drawings-more.ts";
import { newsletter, offer } from "./emails.ts";
import { createGraphicKit, type Design } from "./kit.ts";
import { harvest, lanes, opening, seat, shipped } from "./letters.ts";
import { batch, fromMaker, meter, nursery, places } from "./letters-more.ts";
import {
  guidelines,
  logoBakery,
  logoFerry,
  logoLine,
  logoOwl,
  logoResponsive,
  logoSpring,
  logoStencil,
} from "./marks.ts";
import { proposal, review } from "./more-decks.ts";
import { pinRecipe, thumbCode, thumbTalk, tips } from "./more-social.ts";
import { boxPack, jarLabel, marketLabel, report } from "./packaging.ts";
import {
  beerCan,
  candle,
  chocolate,
  coffeeBag,
  honey,
  matches,
  oliveOil,
  sardines,
  teaTin,
  wine,
} from "./packs.ts";
import { annual, cvPlain, cvYears, estimate, minutes, prices, programme } from "./papers.ts";
import {
  book,
  colourStudy,
  instant,
  magazine,
  mood,
  negatives,
  oneDay,
  postcard,
  specimens,
  triptych,
} from "./photo-sheets.ts";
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
import { folded, lightYear, repairPoster, seventy, wallCalendar, wedding } from "./print-more.ts";
import { event, launch, quote, sale } from "./social.ts";
import { bookStack, loafNight, podcast, recipe, record, storePictures } from "./social-more.ts";
import { storyCountdown, storyDrink, storyTravel } from "./stories.ts";
import {
  brushDabs,
  knitwear,
  lemons,
  moths,
  paintedTiles,
  quarterTurns,
  shoal,
  stairways,
  wovenCheck,
} from "./tiles.ts";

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
  "gfx-email-harvest": harvest,
  "gfx-email-shipped": shipped,
  "gfx-email-opening": opening,
  "gfx-email-lanes": lanes,
  "gfx-email-seat": seat,
  "gfx-email-places": places,
  "gfx-email-meter": meter,
  "gfx-email-batch": batch,
  "gfx-email-nursery": nursery,
  "gfx-email-maker": fromMaker,
  "gfx-ad-night-train": nightTrain,
  "gfx-ad-repair": repair,
  "gfx-ad-opera": opera,
  "gfx-ad-seeds": seeds,
  "gfx-ad-swim": swim,
  "gfx-ad-paint": paint,
  "gfx-ad-late": late,
  "gfx-ad-savings": savings,
  "gfx-ad-kayaks": kayaks,
  "gfx-ad-baker": baker,
  "gfx-photo-magazine": magazine,
  "gfx-photo-instant": instant,
  "gfx-photo-negatives": negatives,
  "gfx-photo-triptych": triptych,
  "gfx-photo-book": book,
  "gfx-photo-postcard": postcard,
  "gfx-photo-mood": mood,
  "gfx-photo-colour": colourStudy,
  "gfx-photo-day": oneDay,
  "gfx-photo-specimens": specimens,
  "gfx-pattern-lemons": lemons,
  "gfx-pattern-shoal": shoal,
  "gfx-pattern-quarters": quarterTurns,
  "gfx-pattern-knitwear": knitwear,
  "gfx-pattern-painted": paintedTiles,
  "gfx-pattern-dabs": brushDabs,
  "gfx-pattern-stairs": stairways,
  "gfx-pattern-moths": moths,
  "gfx-pattern-check": wovenCheck,
  "gfx-draw-house": houseCut,
  "gfx-draw-whale": whale,
  "gfx-draw-cats": wallCats,
  "gfx-draw-paper": cutPaper,
  "gfx-draw-viaduct": viaduct,
  "gfx-draw-fish": nineFish,
  "gfx-draw-glasshouse": glasshouse,
  "gfx-draw-lighthouse": lighthouse,
  "gfx-draw-table": longTable,
  "gfx-logo-ferry": logoFerry,
  "gfx-logo-bakery": logoBakery,
  "gfx-logo-stencil": logoStencil,
  "gfx-logo-line": logoLine,
  "gfx-logo-owl": logoOwl,
  "gfx-logo-spring": logoSpring,
  "gfx-logo-responsive": logoResponsive,
  "gfx-brand-guidelines": guidelines,
  "gfx-deck-talk": talk,
  "gfx-deck-field": field,
  "gfx-deck-lesson": lesson,
  "gfx-deck-launch": nightLamp,
  "gfx-deck-portfolio": portfolio,
  "gfx-deck-quarter": quarter,
  "gfx-deck-workshop": workshop,
  "gfx-deck-thesis": thesis,
  "gfx-deck-first-week": firstWeek,
  "gfx-pack-tea": teaTin,
  "gfx-pack-chocolate": chocolate,
  "gfx-pack-coffee": coffeeBag,
  "gfx-pack-beer": beerCan,
  "gfx-pack-olive-oil": oliveOil,
  "gfx-pack-candle": candle,
  "gfx-pack-honey": honey,
  "gfx-pack-wine": wine,
  "gfx-pack-matches": matches,
  "gfx-pack-sardines": sardines,
  "gfx-store-tides": storePictures,
  "gfx-info-loaf": loafNight,
  "gfx-podcast": podcast,
  "gfx-recipe": recipe,
  "gfx-record": record,
  "gfx-books": bookStack,
  "gfx-cal-light": lightYear,
  "gfx-cal-wall": wallCalendar,
  "gfx-invite-seventy": seventy,
  "gfx-invite-wedding": wedding,
  "gfx-brochure-huts": folded,
  "gfx-poster-repair": repairPoster,
  "gfx-cv-plain": cvPlain,
  "gfx-cv-years": cvYears,
  "gfx-report-annual": annual,
  "gfx-doc-minutes": minutes,
  "gfx-doc-programme": programme,
  "gfx-doc-prices": prices,
  "gfx-doc-estimate": estimate,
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
