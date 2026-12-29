/** The registry of online sources. Kept free of imports: the panel asks it before loading anything. */
import type { StockKind } from "../kinds.ts";

export type SourceId =
  "commons" | "met" | "cleveland" | "nasa" | "iconify" | "fontsource" | "polyhaven" | "ambientcg";

export interface Source {
  id: SourceId;
  name: string;
  /** Turn a source off here; nothing else needs to change. */
  on: boolean;
  /** As recorded in the specification of online resources. */
  termsRead: string;
  kinds: readonly StockKind[];
  /**
   * Everything it may be asked for and may answer from. An entry ending in "/" also limits the
   * path. The same hosts must be in the content policy (Caddyfile and tauri.conf.json).
   */
  hosts: readonly string[];
  /**
   * The host that must be told the app's name. Browsers drop a User-Agent of our own, so it goes as
   * the Referer, and only from the app on Windows and Android: there it is the same fixed address in
   * every copy. On the web it would tell where Rune is hosted, and Apple's systems send none from
   * an app. Elsewhere the source is not offered.
   */
  namedAt?: string;
  /**
   * It does not let every page read it, so it is asked through the person's own server (`relay.ts`).
   * "web": only where the app cannot name itself.
   */
  relay?: "always" | "web";
}

export const SOURCES: readonly Source[] = [
  {
    id: "commons",
    name: "Wikimedia Commons",
    on: true,
    termsRead: "2026-12-23",
    kinds: ["pictures", "films", "sounds", "illustrations"],
    hosts: ["commons.wikimedia.org", "upload.wikimedia.org", "thumb.wikimedia.org"],
  },
  {
    id: "met",
    name: "The Met",
    on: true,
    termsRead: "2026-12-23",
    kinds: ["pictures"],
    hosts: ["collectionapi.metmuseum.org", "images.metmuseum.org", "images2.metmuseum.org"],
  },
  {
    id: "cleveland",
    name: "Cleveland Museum of Art",
    on: true,
    termsRead: "2026-12-29",
    kinds: ["pictures"],
    relay: "always",
    hosts: ["openaccess-api.clevelandart.org", "openaccess-cdn.clevelandart.org"],
  },
  {
    id: "nasa",
    name: "NASA",
    on: true,
    termsRead: "2026-12-29",
    kinds: ["pictures"],
    relay: "always",
    hosts: ["images-api.nasa.gov", "images-assets.nasa.gov"],
  },
  {
    id: "iconify",
    name: "Iconify",
    on: true,
    termsRead: "2026-12-23",
    kinds: ["icons"],
    hosts: ["api.iconify.design"],
  },
  {
    id: "fontsource",
    name: "Fontsource",
    on: true,
    termsRead: "2026-12-23",
    kinds: ["fonts"],
    hosts: ["api.fontsource.org", "cdn.jsdelivr.net/fontsource/"],
  },
  {
    id: "polyhaven",
    name: "Poly Haven",
    on: true,
    // Its terms, 2.4: every call of the API names the app. Approved by the owner on 2026-12-24.
    namedAt: "api.polyhaven.com",
    relay: "web",
    termsRead: "2026-12-23",
    kinds: ["textures", "scene"],
    hosts: ["api.polyhaven.com", "cdn.polyhaven.com", "dl.polyhaven.org"],
  },
  {
    id: "ambientcg",
    name: "ambientCG",
    on: true,
    termsRead: "2026-12-29",
    kinds: ["textures"],
    relay: "always",
    hosts: [
      "ambientcg.com",
      "acg-media.struffelproductions.com",
      "acg-download.struffelproductions.com",
    ],
  },
];

const namesItself = () => globalThis.location?.hostname === "tauri.localhost";

/** What the server the person is signed in to passes on. Empty without one. */
let passedOn: ReadonlySet<string> = new Set();
export const setPassedOn = (ids: readonly string[]) => {
  passedOn = new Set(ids);
};

/** Whether requests go through the server. */
export const relayed = (s: Source): boolean =>
  s.relay === "always" || (s.relay === "web" && !namesItself());

export const offered = (s: Source): boolean =>
  s.on && (relayed(s) ? passedOn.has(s.id) : !s.namedAt || namesItself());

/** Sources that would answer as well if the person were signed in. */
export const afterSignIn = (kind: StockKind): Source[] =>
  SOURCES.filter((s) => s.on && relayed(s) && !passedOn.has(s.id) && s.kinds.includes(kind));

export const sourcesFor = (kind: StockKind): Source[] =>
  SOURCES.filter((s) => offered(s) && s.kinds.includes(kind));

export const hasOnline = (kind: StockKind): boolean => sourcesFor(kind).length > 0;
