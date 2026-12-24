/**
 * What each workspace puts within reach. Nothing here takes anything away: tools that a workspace
 * does not list are under "All tools" and in the command menu.
 */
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
export type InsertTab = "sections" | "ui" | "graphic";
/** Regions of the style inspector. */
export type InspectorSection =
  "Arrange" | "Layout" | "Text" | "Fill" | "Stroke" | "Effects" | "States";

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
      ["library", "swatches"],
    ],
    tabs: ["layers", "components", "assets"],
    insert: ["ui", "graphic"],
    inspector: ["Arrange", "Layout"],
  },
  email: {
    page: { one: "Email", many: "Emails" },
    untitled: "Untitled email",
    categories: ["Emails"],
    sizes: ["email", "email-wide", "email-phone", "email-header"],
    tools: [["pointer"], ["text", "image", "parts"], ["graphics", "shape"], ["swatches", "grid"]],
    tabs: LAYERS_FIRST,
    insert: ["graphic", "ui"],
    inspector: ["Text", "Fill"],
  },
  logo: {
    page: artboards,
    untitled: "Untitled logo",
    categories: ["Logos", "Brand sheets", "Business cards"],
    sizes: ["logo", "logo-square", "brand-sheet", "app-icon", "avatar"],
    tools: [["pointer"], ["pen", "shape", "text"], ["library", "swatches", "eyedropper"], ["grid"]],
    tabs: LAYERS_FIRST,
    insert: ["graphic"],
    inspector: ["Fill", "Stroke"],
  },
  social: {
    page: artboards,
    untitled: "Untitled post",
    categories: ["Social posts", "Stories", "Thumbnails"],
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
    insert: ["graphic"],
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
    insert: ["graphic"],
    inspector: ["Text", "Fill"],
  },
  photo: {
    page: artboards,
    untitled: "Untitled photo",
    categories: ["Photo layouts"],
    sizes: ["photo-32", "photo-43", "photo-45", "photo-square", "photo-pano"],
    tools: [["pointer"], ["photo", "image"], ["text", "shape"], ["grid", "eyedropper"]],
    tabs: ASSETS_FIRST,
    insert: ["graphic"],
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
    insert: ["graphic"],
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
    insert: ["graphic"],
    inspector: ["Text", "Fill"],
  },
  motion: {
    page: artboards,
    untitled: "Untitled motion",
    categories: ["Motion"],
    sizes: FILM_SIZES,
    film: { fps: 30, seconds: 5 },
    tools: [["pointer"], ["film"], ["text", "shape", "image"], ["safe", "swatches"]],
    layers: ["text", "rect", "ellipse", "vector", "particles", "adjustment"],
    tabs: LAYERS_FIRST,
    insert: ["graphic"],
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
    insert: ["graphic"],
    inspector: ["Arrange", "Fill"],
  },
  pattern: {
    page: artboards,
    untitled: "Untitled pattern",
    categories: ["Patterns"],
    sizes: ["tile", "tile-small", "tile-large", "backdrop"],
    tools: [["pointer"], ["shape", "pen", "library"], ["swatches", "grid", "tile"], ["eyedropper"]],
    tabs: LAYERS_FIRST,
    insert: ["graphic"],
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
    insert: ["graphic"],
    inspector: ["Text", "Fill"],
  },
  print: {
    page: pages,
    untitled: "Untitled print design",
    categories: ["Posters", "Flyers", "Business cards", "Certificates"],
    sizes: ["a4", "a3", "a5", "letter", "card", "poster"],
    tools: [
      ["pointer"],
      ["text", "image", "shape", "draw"],
      ["graphics", "library", "frame"],
      ["grid", "swatches", "eyedropper"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["graphic"],
    inspector: ["Arrange", "Text"],
  },
  document: {
    page: pages,
    untitled: "Untitled document",
    categories: ["Documents", "Menus", "Certificates"],
    sizes: ["a4", "letter", "a5"],
    tools: [
      ["pointer"],
      ["text", "image", "frame", "shape"],
      ["new-page", "graphics"],
      ["grid", "swatches"],
    ],
    tabs: LAYERS_FIRST,
    insert: ["graphic"],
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
    insert: ["graphic"],
    inspector: ["Arrange", "Fill"],
  },
};

export const setupOf = (id: string): WorkspaceSetup => SETUPS[id as WorkspaceId] ?? SETUPS.print;
export const filmWorkspace = (id: string) => setupOf(id).film !== undefined;
export const workspaceIds = WORKSPACES.map((w) => w.id);
