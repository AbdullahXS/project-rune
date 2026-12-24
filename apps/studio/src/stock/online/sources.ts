/** The registry of online sources. Kept free of imports: the panel asks it before loading anything. */
import type { StockKind } from "../kinds.ts";

export type SourceId = "commons" | "met" | "iconify" | "fontsource" | "polyhaven";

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
   * the Referer, and only from the Windows app: there it is the same fixed address in every copy,
   * while on the web it would tell where Rune is hosted. Elsewhere the source is not offered.
   */
  namedAt?: string;
}

export const SOURCES: readonly Source[] = [
  {
    id: "commons",
    name: "Wikimedia Commons",
    on: true,
    termsRead: "2026-12-23",
    kinds: ["pictures"],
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
    termsRead: "2026-12-23",
    kinds: ["textures", "scene"],
    hosts: ["api.polyhaven.com", "cdn.polyhaven.com", "dl.polyhaven.org"],
  },
];

const inWindowsApp = () => globalThis.location?.hostname === "tauri.localhost";

export const offered = (s: Source): boolean => s.on && (!s.namedAt || inWindowsApp());

export const sourcesFor = (kind: StockKind): Source[] =>
  SOURCES.filter((s) => offered(s) && s.kinds.includes(kind));

export const hasOnline = (kind: StockKind): boolean => sourcesFor(kind).length > 0;
