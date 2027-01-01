/** What can be chosen for an export: the formats, their groups and every setting. */
import { outputPages, type RuneDocument } from "@rune/document";
import type { Chroma } from "@rune/print";
import { canWrite } from "../../platform/web-canvas.ts";
import { workspaceOf } from "../../workspaces/registry.ts";
import { DEFAULT_PRINT, type PrintSettings } from "./print-settings.ts";
import type { RasterFormat } from "./raster.ts";

export type PictureFormat = RasterFormat | "tiff" | "bmp";
export type ExportFormat =
  | PictureFormat
  | "svg"
  | "pdf"
  | "print"
  | "pptx"
  | "contact"
  | "icons"
  | "email"
  | "sprite"
  | "website"
  | "react"
  | "tokens"
  | "rune";

export type FormatGroup = "share" | "web" | "print" | "slides" | "code" | "keep";

export const GROUP_LABEL: Record<FormatGroup, string> = {
  share: "Share",
  web: "Web",
  print: "Print",
  slides: "Presentation",
  code: "Developers",
  keep: "Edit later",
};

export interface FormatInfo {
  id: ExportFormat;
  label: string;
  hint: string;
  group: FormatGroup;
  /** Other words people search for. */
  words: string;
}

const f = (
  id: ExportFormat,
  label: string,
  group: FormatGroup,
  hint: string,
  words: string,
): FormatInfo => ({ id, label, group, hint, words });

export const FORMATS: FormatInfo[] = [
  f("png", "PNG", "share", "Sharp, keeps transparency", "picture image"),
  f("jpeg", "JPEG", "share", "Small files for photos", "jpg photo picture"),
  f("webp", "WebP", "share", "Smallest, for the web", "picture image"),
  f("avif", "AVIF", "share", "Very small, newer browsers", "picture image"),
  f("pdf", "PDF", "share", "Looks as on screen, text can be searched", "document"),
  f("website", "Website", "web", "HTML and CSS, ready to host", "html css site"),
  f("email", "Email HTML", "web", "Tables and inline styles for mail programs", "newsletter mail"),
  f("svg", "SVG", "web", "Vector file of a frame", "vector logo"),
  f("icons", "Icon set", "web", "Favicon and app icons", "favicon ico app"),
  f("print", "Print PDF", "print", "Bleed, crop marks and inks", "cmyk press booklet cards"),
  f("tiff", "TIFF", "print", "Lossless, for print and archives", "tif cmyk"),
  f("pptx", "PowerPoint", "slides", "Slides with text you can edit", "pptx slides keynote deck"),
  f("contact", "Contact sheet", "slides", "Every page on one picture", "overview grid"),
  f("react", "React project", "code", "Source code", "developer jsx"),
  f("tokens", "Design tokens", "code", "CSS, SCSS, Tailwind and JSON", "colours variables dtcg"),
  f("sprite", "Sprite sheet", "code", "One picture and where each part is", "game atlas json"),
  f("bmp", "BMP", "code", "Uncompressed bitmap", "bitmap windows"),
  f("rune", "Rune project", "keep", "Everything, to reopen in Rune", "backup save"),
];

export const EPS_NOTE =
  "No EPS: PostScript has no transparency, so shadows and see-through colours would print wrongly. Printers take PDF; vector programs take SVG.";

/** The formats that suit a kind of work, in the order they are offered first. */
const SUITED: Record<string, ExportFormat[]> = {
  website: ["website", "react", "png"],
  app: ["png", "svg", "tokens"],
  email: ["email", "png", "jpeg"],
  logo: ["svg", "png", "icons"],
  social: ["png", "jpeg", "webp"],
  ads: ["png", "jpeg", "webp"],
  photo: ["jpeg", "png", "tiff"],
  illustration: ["png", "svg", "tiff"],
  pattern: ["png", "svg", "tiff"],
  presentation: ["pptx", "pdf", "png"],
  print: ["print", "pdf", "png"],
  document: ["pdf", "print", "pptx"],
  packaging: ["print", "pdf", "svg"],
};

export function suitedTo(doc: RuneDocument): ExportFormat[] {
  // A project from before workspaces keeps what its kind led with.
  if (!doc.meta.workspace && doc.meta.kind === "graphic") return ["png", "pdf"];
  return SUITED[workspaceOf(doc).id] ?? ["png", "jpeg", "pdf"];
}

/** WebP and AVIF are offered only where this browser can write them. */
export const writable = (format: string): boolean =>
  (format !== "webp" && format !== "avif") || canWrite(`image/${format}`);

export interface ExportSettings {
  format: ExportFormat;
  /** Further formats made in the same go, into one ZIP. */
  also?: ExportFormat[] | undefined;
  pageIds: string[];
  /** Such as `1-3, 5`: replaces the ticked pages when set. */
  range?: string | undefined;
  /** Pictures only: pixel densities, one file each. */
  scales: number[];
  /** Pictures only: overrides `scales` when either side is set. */
  width?: number | undefined;
  height?: number | undefined;
  /** Screen width that responsive pages are laid out for. */
  viewportWidth: number;
  /** Placeholders: {project} {page} {n} {scale} {width} {height} {format} {date}. `/` makes folders. */
  pattern: string;
  /** Pictures only: crop to the selected elements of the active page. */
  selectionOnly: boolean;
  /** 1 to 100, for JPEG, WebP and AVIF. */
  quality?: number;
  /** `page`, `none` (see-through) or a colour as #rrggbb. */
  background?: string;
  colour?: "full" | "palette" | "grey";
  interlace?: boolean;
  progressive?: boolean;
  chroma?: Chroma;
  /** Dots per inch written into PNG, JPEG, TIFF and BMP files. */
  dpi?: number;
  /** Title and maker inside the file. */
  metadata?: boolean;
  tiffColour?: "rgb" | "grey" | "cmyk";
  print?: PrintSettings;
  /** Each in its own folder when there are several; none means the language of the design. */
  languages?: string[] | undefined;
  /** Websites only: where the site will be, as it was typed. */
  address?: string | undefined;
}

export const DEFAULT_PATTERN = "{project}/{page}@{scale}x";

export const isRaster = (f: ExportFormat): f is PictureFormat =>
  f === "png" || f === "jpeg" || f === "webp" || f === "avif" || f === "tiff" || f === "bmp";
export const usesPages = (f: ExportFormat) => !["website", "react", "tokens", "rune"].includes(f);

/** Formats that hold every language of a design at once, or no words at all. */
export const holdsLanguages = (f: ExportFormat) => ["website", "tokens", "rune"].includes(f);

/** A typed site address in full, "" for none, or null when it is not one. */
export function siteAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return "";
  try {
    const url = new URL(text.includes("://") ? text : `https://${text}`);
    const plain = /^https?:$/.test(url.protocol) && !/[?#'@]/.test(url.href);
    return plain && /\.|^localhost$/.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

/** Whether a website is among the files to make. */
export const makesSite = (s: ExportSettings) =>
  s.format === "website" || (s.also ?? []).includes("website");

/** `1-3, 5` as positions from zero, in order and without repeats. Null when it cannot be read. */
export function parseRange(text: string, count: number): number[] | null {
  const out = new Set<number>();
  for (const part of text.split(",")) {
    const found = /^\s*(\d*)\s*(-?)\s*(\d*)\s*$/.exec(part);
    if (!found) return null;
    const [, first, dash, last] = found;
    if ((!first && !last) || (!dash && first && last)) return null;
    const from = Number(first || (dash ? 1 : last));
    const to = dash ? Number(last || count) : from;
    if (from < 1 || to > count || from > to) return null;
    for (let n = from; n <= to; n++) out.add(n - 1);
  }
  return out.size ? [...out] : null;
}

export function defaultSettings(
  doc: RuneDocument,
  activePageId: string,
  viewportWidth = 1440,
): ExportSettings {
  const { kind, workspace } = doc.meta;
  const [first] = suitedTo(doc);
  return {
    format: workspace ? first! : kind === "website" ? "website" : "png",
    // Interface and graphic projects are sets of frames: all of them are chosen to begin with.
    pageIds: kind === "website" ? [activePageId] : outputPages(doc),
    scales: kind === "ui" ? [2] : [1],
    viewportWidth,
    pattern: DEFAULT_PATTERN,
    selectionOnly: false,
    quality: 92,
    background: "page",
    colour: "full",
    interlace: false,
    progressive: false,
    chroma: "4:2:0",
    dpi: 96,
    metadata: true,
    tiffColour: "rgb",
    print: DEFAULT_PRINT,
  };
}

export interface QuickExport {
  id: string;
  label: string;
  hint: string;
  settings: Partial<ExportSettings>;
}

/** One-press starting points, for people who do not want to think about formats. */
export function quickExports(doc: RuneDocument): QuickExport[] {
  const all = outputPages(doc);
  const png = (id: string, label: string, hint: string, scales: number[]): QuickExport => ({
    id,
    label,
    hint,
    settings: { format: "png", scales, pageIds: all, width: undefined, height: undefined },
  });
  switch (doc.meta.kind) {
    case "website":
      return [
        {
          id: "host",
          label: "Put it online",
          hint: "Website ZIP",
          settings: { format: "website" },
        },
        png("shots", "Pictures of my pages", "PNG of every page", [1]),
        {
          id: "dev",
          label: "Hand to a developer",
          hint: "React ZIP",
          settings: { format: "react" },
        },
      ];
    case "ui":
      return [
        png("frames", "All frames", "PNG at 2x", [2]),
        png("handoff", "Developer handoff", "PNG at 1x, 2x and 3x", [1, 2, 3]),
        {
          id: "tokens",
          label: "Design tokens",
          hint: "CSS and JSON",
          settings: { format: "tokens" },
        },
      ];
    default:
      return [
        png("share", "Ready to share", "PNG at actual size", [1]),
        {
          id: "pdf",
          label: "One document",
          hint: "PDF of every frame",
          settings: { format: "pdf", pageIds: all },
        },
        png("print", "Extra sharp", "PNG at 3x", [3]),
        {
          id: "small",
          label: "Small for the web",
          hint: writable("webp") ? "WebP" : "JPEG",
          settings: { format: writable("webp") ? "webp" : "jpeg", scales: [1], pageIds: all },
        },
      ];
  }
}
