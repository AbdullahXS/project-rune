/**
 * What each workspace puts within reach. Nothing here takes anything away: tools that a workspace
 * does not list are under "All tools" and in the command menu, panels under "More panels", material further
 * down its list, and sections of the inspector stay there, folded.
 */
import { STOCK_KINDS, type StockKind } from "../stock/kinds.ts";
import { WORKSPACES, type WorkspaceId } from "./registry.ts";

/** Families of `editor/canvas/tools.ts`. */
export type FamilyId =
  "pointer" | "frame" | "shape" | "draw" | "text" | "image" | "parts" | "eyedropper";
/** Actions of `editor/canvas/tool-actions.ts`. */
export type ActionId =
  | "pen"
  | "library"
  | "sections"
  | "ui-kit"
  | "graphics"
  | "swatches"
  | "grid"
  | "safe"
  | "tile"
  | "new-page"
  | "other-size"
  | "preview"
  | "speaker"
  | "photo"
  | "film";
export type ColumnItem = FamilyId | ActionId;

/** Layers a composition workspace adds with one press. */
export type LayerId =
  | "text"
  | "rect"
  | "ellipse"
  | "image"
  | "vector"
  | "video"
  | "audio"
  | "particles"
  | "text3d"
  | "shape3d"
  | "logo3d"
  | "model3d"
  | "adjustment";

export type LeftTab = "layers" | "assets" | "components";
/** `work`: the parts made for this kind of work. */
export type InsertTab = "work" | "sections" | "ui" | "graphic";
/** Regions of the style inspector. */
export type InspectorSection =
  "Arrange" | "Layout" | "Text" | "Fill" | "Stroke" | "Effects" | "States";

/** Panels of `editor/extensions.ts` that belong to some kinds of work only. */
export type PanelId =
  | "create"
  | "find"
  | "chart"
  | "packaging"
  | "sprites"
  | "code"
  | "editorial"
  | "mockups"
  | "film-parts";

export interface WorkspaceSetup {
  /** What one item of the page list is called. */
  page: { one: string; many: string };
  /** The name of a new project before it gets one. */
  untitled: string;
  /** Template categories, in the order of the filter. */
  categories: readonly string[];
  /** Its own sizes, the first being the default. Devices for screens. */
  sizes: readonly string[];
  film?: { fps: number; seconds: number };
  tools: readonly (readonly ColumnItem[])[];
  layers?: readonly LayerId[];
  tabs: readonly LeftTab[];
  insert: readonly InsertTab[];
  /** Panels in the top bar, besides those of every workspace. */
  panels: readonly PanelId[];
  /** Material that Find lists first; the first one is open. */
  find: readonly StockKind[];
  /** Sections that move to the top; the others keep their order. */
  inspector: readonly InspectorSection[];
}

const pages = { one: "Page", many: "Pages" };
const artboards = { one: "Artboard", many: "Artboards" };
const FILM_SIZES = ["hd", "reel", "video-square", "video-portrait", "uhd", "cinema"];
const LAYERS_FIRST = ["layers", "assets", "components"] as const;
const ASSETS_FIRST = ["assets", "layers", "components"] as const;

export const SETUPS: Record<WorkspaceId, WorkspaceSetup> = {
  website: {
    page: pages,
    untitled: "Untitled website",
    categories: [],
    sizes: [],
    tools: [
      ["pointer"],
      ["sections", "frame", "parts"],
      ["text", "image", "shape", "draw"],
      ["library", "swatches", "eyedropper"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["sections", "ui", "graphic"],
    panels: ["find", "code", "mockups"],
    find: ["pictures", "illustrations", "icons", "fonts"],
    inspector: ["Layout", "Text"],
  },
  app: {
    page: { one: "Screen", many: "Screens" },
    untitled: "Untitled app",
    categories: [],
    sizes: ["iphone", "android", "tablet", "laptop"],
    tools: [
      ["pointer"],
      ["new-page", "ui-kit", "frame"],
      ["text", "shape", "image", "parts"],
      ["library", "swatches", "eyedropper"],
    ],
    tabs: ["layers", "components", "assets"],
    insert: ["ui", "graphic"],
    panels: ["find", "code", "mockups"],
    find: ["icons", "fonts", "illustrations"],
    inspector: ["Arrange", "Layout"],
  },
  email: {
    page: { one: "Email", many: "Emails" },
    untitled: "Untitled email",
    categories: ["Emails"],
    sizes: ["email", "email-wide", "email-phone", "email-header"],
    tools: [["pointer"], ["text", "image", "parts"], ["graphics", "shape"], ["swatches", "grid"]],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic", "ui"],
    panels: ["find"],
    find: ["pictures", "icons", "illustrations"],
    inspector: ["Text", "Fill"],
  },
  logo: {
    page: artboards,
    untitled: "Untitled logo",
    categories: ["Logos", "Brand sheets", "Business cards"],
    sizes: ["logo", "logo-square", "brand-sheet", "app-icon", "avatar"],
    tools: [["pointer"], ["pen", "shape", "text"], ["library", "swatches", "eyedropper"], ["grid"]],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["create", "find", "mockups"],
    find: ["shapes", "icons", "fonts"],
    inspector: ["Fill", "Stroke"],
  },
  social: {
    page: artboards,
    untitled: "Untitled post",
    categories: ["Social posts", "Stories", "Thumbnails", "Store pictures"],
    sizes: [
      "social",
      "ig-portrait",
      "story",
      "facebook",
      "linkedin",
      "x-post",
      "youtube",
      "pinterest",
    ],
    tools: [
      ["pointer"],
      ["text", "image", "shape"],
      ["graphics", "library", "swatches"],
      ["safe", "new-page"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["create", "find"],
    find: ["pictures", "gradients", "illustrations", "fonts"],
    inspector: ["Text", "Fill"],
  },
  ads: {
    page: artboards,
    untitled: "Untitled ad",
    categories: ["Ads"],
    sizes: [
      "ad-mrec",
      "ad-half",
      "ad-leaderboard",
      "ad-billboard",
      "ad-skyscraper",
      "ad-mobile",
      "ad-social",
    ],
    tools: [
      ["pointer"],
      ["text", "image", "parts", "shape"],
      ["other-size", "new-page"],
      ["graphics", "swatches"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["find", "create"],
    find: ["pictures", "shapes", "fonts", "gradients"],
    inspector: ["Text", "Fill"],
  },
  photo: {
    page: artboards,
    untitled: "Untitled photo",
    categories: ["Photo layouts"],
    sizes: ["photo-32", "photo-43", "photo-45", "photo-square", "photo-pano"],
    tools: [["pointer"], ["photo", "image"], ["text", "shape"], ["grid", "eyedropper"]],
    tabs: ASSETS_FIRST,
    insert: ["work", "graphic"],
    panels: ["find"],
    find: ["looks", "textures", "pictures"],
    inspector: ["Effects", "Layout"],
  },
  illustration: {
    page: artboards,
    untitled: "Untitled illustration",
    categories: ["Illustrations"],
    sizes: ["canvas", "canvas-tall", "canvas-square", "wallpaper"],
    tools: [
      ["pointer"],
      ["pen", "draw", "shape"],
      ["swatches", "eyedropper"],
      ["library", "image", "text"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["create", "find", "sprites"],
    find: ["shapes", "illustrations", "textures", "gradients"],
    inspector: ["Fill", "Stroke"],
  },
  video: {
    page: artboards,
    untitled: "Untitled video",
    categories: ["Video"],
    sizes: FILM_SIZES,
    film: { fps: 25, seconds: 10 },
    tools: [["pointer"], ["film"], ["text", "image", "shape"], ["safe", "swatches"]],
    layers: ["video", "audio", "image", "text", "rect", "adjustment"],
    tabs: ASSETS_FIRST,
    insert: ["work", "graphic"],
    panels: ["find", "film-parts"],
    find: ["music", "films", "sounds", "looks", "pictures", "fonts"],
    inspector: ["Text", "Fill"],
  },
  motion: {
    page: artboards,
    untitled: "Untitled motion",
    categories: ["Motion"],
    sizes: FILM_SIZES,
    film: { fps: 30, seconds: 5 },
    tools: [["pointer"], ["film"], ["text", "shape", "image"], ["safe", "swatches"]],
    layers: ["text", "rect", "ellipse", "vector", "image", "particles", "adjustment"],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["find", "create", "film-parts"],
    find: ["shapes", "illustrations", "music", "sounds", "gradients"],
    inspector: ["Arrange", "Fill"],
  },
  "three-d": {
    page: artboards,
    untitled: "Untitled scene",
    categories: ["3D"],
    sizes: FILM_SIZES,
    film: { fps: 30, seconds: 5 },
    tools: [["pointer"], ["film"], ["text", "shape", "image"], ["swatches"]],
    layers: ["text3d", "shape3d", "logo3d", "model3d", "text", "image"],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["find", "create", "film-parts"],
    find: ["scene", "textures", "gradients", "music"],
    inspector: ["Arrange", "Fill"],
  },
  pattern: {
    page: artboards,
    untitled: "Untitled pattern",
    categories: ["Patterns"],
    sizes: ["tile", "tile-small", "tile-large", "backdrop"],
    tools: [["pointer"], ["shape", "pen", "library"], ["swatches", "grid", "tile"], ["eyedropper"]],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["create", "find"],
    find: ["textures", "shapes", "gradients", "illustrations"],
    inspector: ["Fill", "Arrange"],
  },
  presentation: {
    page: { one: "Slide", many: "Slides" },
    untitled: "Untitled presentation",
    categories: ["Presentations"],
    sizes: ["slide", "slide-43"],
    tools: [
      ["pointer"],
      ["new-page", "text", "image", "shape"],
      ["graphics", "library", "swatches"],
      ["speaker"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["find", "chart", "editorial"],
    find: ["pictures", "icons", "illustrations", "fonts"],
    inspector: ["Text", "Fill"],
  },
  print: {
    page: pages,
    untitled: "Untitled print design",
    categories: [
      "Posters",
      "Flyers",
      "Invitations",
      "Calendars",
      "Brochures",
      "Business cards",
      "Certificates",
    ],
    sizes: ["a4", "a3", "a5", "letter", "card", "poster"],
    tools: [
      ["pointer"],
      ["text", "image", "shape", "draw"],
      ["graphics", "library", "frame"],
      ["grid", "swatches", "eyedropper"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["find", "editorial", "create", "mockups"],
    find: ["pictures", "fonts", "illustrations", "textures"],
    inspector: ["Arrange", "Text"],
  },
  document: {
    page: pages,
    untitled: "Untitled document",
    categories: ["Documents", "CVs", "Reports", "Brochures", "Menus", "Certificates"],
    sizes: ["a4", "letter", "a5"],
    tools: [
      ["pointer"],
      ["text", "image", "frame", "shape"],
      ["new-page", "graphics"],
      ["grid", "swatches"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["editorial", "chart", "find"],
    find: ["icons", "pictures", "fonts"],
    inspector: ["Text", "Layout"],
  },
  packaging: {
    page: { one: "Label", many: "Labels" },
    untitled: "Untitled label",
    categories: ["Packaging"],
    sizes: [
      "label-jar",
      "label-bottle",
      "label-can",
      "label-round",
      "box-front",
      "box-tall",
      "sticker",
    ],
    tools: [
      ["pointer"],
      ["text", "shape", "image", "draw"],
      ["graphics", "library"],
      ["grid", "swatches", "eyedropper"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["work", "graphic"],
    panels: ["packaging", "find", "create", "mockups"],
    find: ["textures", "illustrations", "shapes", "fonts"],
    inspector: ["Arrange", "Fill"],
  },
};

export const setupOf = (id: string): WorkspaceSetup => SETUPS[id as WorkspaceId] ?? SETUPS.print;
export const filmWorkspace = (id: string) => setupOf(id).film !== undefined;
export const workspaceIds = WORKSPACES.map((w) => w.id);

const EVERYWHERE = ["comments", "share", "history", "quality", "online-ai"];

/** The panels in the top bar, in the order of the work, and those behind "More panels". */
export function panelsFor<P extends { id: string }>(
  workspace: string,
  all: readonly P[],
): { shown: P[]; more: P[] } {
  const order: readonly string[] = [...setupOf(workspace).panels, ...EVERYWHERE];
  return {
    shown: order.flatMap((id) => all.filter((p) => p.id === id)),
    more: all.filter((p) => !order.includes(p.id)),
  };
}

export function stockKindsFor(workspace: string) {
  const { find } = setupOf(workspace);
  return {
    first: find.map((id) => STOCK_KINDS.find((k) => k.id === id)!),
    more: STOCK_KINDS.filter((k) => !find.includes(k.id)),
  };
}

/** Inspector sections of one kind of work, and who works with them. Elsewhere they start folded. */
const SPECIAL: readonly (readonly [sections: readonly string[], WorkspaceId[]])[] = [
  [["states"], ["website", "app"]],
  [["interactions"], ["website", "app", "presentation"]],
  [["modes"], ["website", "app"]],
  [["table"], ["document", "print", "presentation", "email"]],
  [
    ["story", "parent"],
    ["document", "print"],
  ],
];
const folds = new Map<string, ReadonlySet<string>>();

export function foldedSections(workspace: string): ReadonlySet<string> {
  let set = folds.get(workspace);
  if (!set) {
    set = new Set(
      SPECIAL.flatMap(([sections, who]) => (who.some((w) => w === workspace) ? [] : sections)),
    );
    folds.set(workspace, set);
  }
  return set;
}
