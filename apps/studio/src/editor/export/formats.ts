/** What can be exported, how files are named, and how several files become one download. */
import {
  type ExportAsset,
  exportPageSvg,
  exportReact,
  exportSite,
  exportTokens,
  googleFontsHref,
  slugify,
  validateExport,
} from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { escapeText } from "@rune/graphics";
import { zipSync } from "fflate";
import { documentBlobs, packRune, runeFileName } from "../../features/rune-file.ts";
import { getPlatform } from "../../platform/index.ts";
import { loadWebFonts, selfHostFonts } from "./font-cache.ts";
import { documentText, layoutPage, loadResources, measureBoxes, measureLines } from "./layout.ts";
import { type RasterFormat, renderPageImage } from "./raster.ts";

export type ExportFormat = "website" | "react" | "svg" | "pdf" | RasterFormat | "tokens" | "rune";

export type FormatGroup = "image" | "code" | "file";

export const GROUP_LABEL: Record<FormatGroup, string> = {
  image: "Images and PDF",
  code: "Code",
  file: "Project files",
};

export const FORMATS: { id: ExportFormat; label: string; hint: string; group: FormatGroup }[] = [
  { id: "png", label: "PNG", hint: "Sharp, keeps transparency", group: "image" },
  { id: "jpeg", label: "JPEG", hint: "Small files for photos", group: "image" },
  { id: "webp", label: "WebP", hint: "Smallest, for the web", group: "image" },
  { id: "svg", label: "SVG", hint: "Vector file of a frame", group: "image" },
  { id: "pdf", label: "PDF", hint: "One file, text can be searched", group: "image" },
  { id: "website", label: "Website", hint: "HTML and CSS, ready to host", group: "code" },
  { id: "react", label: "React project", hint: "Source code for developers", group: "code" },
  { id: "tokens", label: "Design tokens", hint: "Colours, type and spacing", group: "file" },
  { id: "rune", label: "Rune project", hint: "Everything, to reopen in Rune", group: "file" },
];

type Kind = RuneDocument["meta"]["kind"];

/** A website leads with the website; interface and graphic work leads with images. */
export function groupsFor(kind: Kind): FormatGroup[] {
  return kind === "website" ? ["code", "image", "file"] : ["image", "file", "code"];
}

export function defaultSettings(
  doc: RuneDocument,
  activePageId: string,
  viewportWidth = 1440,
): ExportSettings {
  const { kind } = doc.meta;
  return {
    format: kind === "website" ? "website" : "png",
    // Interface and graphic projects are sets of frames: all of them are chosen to begin with.
    pageIds: kind === "website" ? [activePageId] : [...doc.pageOrder],
    scales: kind === "ui" ? [2] : [1],
    viewportWidth,
    pattern: DEFAULT_PATTERN,
    selectionOnly: false,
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
  const all = [...doc.pageOrder];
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
          hint: "WebP",
          settings: { format: "webp", scales: [1], pageIds: all },
        },
      ];
  }
}

export const isRaster = (f: ExportFormat): f is RasterFormat =>
  f === "png" || f === "jpeg" || f === "webp";
export const usesPages = (f: ExportFormat) => isRaster(f) || f === "svg" || f === "pdf";

export interface ExportSettings {
  format: ExportFormat;
  pageIds: string[];
  /** Raster only: pixel densities, one file each. */
  scales: number[];
  /** Raster only: overrides `scales` when either side is set. */
  width?: number | undefined;
  height?: number | undefined;
  /** Screen width that responsive pages are laid out for. */
  viewportWidth: number;
  /** Placeholders: {project} {page} {scale} {width} {height}. `/` makes folders. */
  pattern: string;
  /** Raster only: crop to the selected elements of the active page. */
  selectionOnly: boolean;
}

export const DEFAULT_PATTERN = "{project}/{page}@{scale}x";

export interface ExportContext {
  selection: readonly string[];
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, label: string) => void;
}

export interface ExportOutcome {
  /** Name of the file handed to the platform. */
  fileName: string;
  blob: Blob;
  /** Paths inside the ZIP, or the single file. */
  files: string[];
  warnings: string[];
  problems: { file: string; message: string }[];
}

const EXT: Record<RasterFormat, string> = { png: "png", jpeg: "jpg", webp: "webp" };

/** A file path built from the naming pattern; each segment is safe on every system. */
export function filePath(
  pattern: string,
  values: Record<"project" | "page" | "scale" | "width" | "height", string>,
  extension: string,
): string {
  const segments = (pattern || DEFAULT_PATTERN)
    .split(/[\\/]+/)
    .map((segment) =>
      segment
        .replace(
          /\{(project|page|scale|width|height)\}/g,
          (_, key: keyof typeof values) => values[key],
        )
        // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are not allowed in file names
        .replace(/[<>:"|?*\u0000-\u001f]/g, "-")
        .replace(/^\.+|[. ]+$/g, "")
        .trim(),
    )
    .filter(Boolean);
  return `${segments.join("/") || "export"}.${extension}`;
}

/** Appends -2, -3 … so that no file silently replaces another. */
export function uniquePath(path: string, taken: ReadonlySet<string>): string {
  if (!taken.has(path)) return path;
  const dot = path.lastIndexOf(".");
  for (let n = 2; ; n++) {
    const next = `${path.slice(0, dot)}-${n}${path.slice(dot)}`;
    if (!taken.has(next)) return next;
  }
}

async function exportAssets(doc: RuneDocument, warnings: string[]) {
  const out = new Map<string, ExportAsset>();
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind === "vector") continue;
    const blob = await getPlatform().blobs.get(asset.storage.sha256);
    if (!blob) {
      warnings.push(`"${asset.name}" is not stored on this device and was left out.`);
      continue;
    }
    out.set(asset.id, { bytes: blob.bytes, fileName: asset.name });
  }
  return out;
}

const encoder = new TextEncoder();
const bytesOf = (content: string | Uint8Array) =>
  typeof content === "string" ? encoder.encode(content) : content;

function zip(files: ReadonlyMap<string, string | Uint8Array>): Blob {
  const entries = Object.fromEntries([...files].map(([path, c]) => [path, bytesOf(c)]));
  return new Blob([zipSync(entries) as BlobPart], { type: "application/zip" });
}

/** Lets the dialog repaint and a cancel click land between two files. */
const breathe = () => new Promise<void>((done) => setTimeout(done, 0));

async function renderFiles(
  doc: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
  files: Map<string, Uint8Array | string>,
  warnings: string[],
) {
  const format = settings.format as RasterFormat | "svg";
  const custom = Boolean(settings.width || settings.height);
  const scales = format === "svg" || custom ? [1] : settings.scales;
  const total = settings.pageIds.length * scales.length;
  const project = slugify(doc.meta.name, "project");
  const resources = await loadResources(doc, settings.pageIds, context.signal);
  warnings.push(...resources.warnings);
  let done = 0;
  for (const pageId of settings.pageIds) {
    const page = doc.pages[pageId];
    if (!page) continue;
    for (const scale of scales) {
      context.signal?.throwIfAborted();
      context.onProgress?.(done, total, page.name);
      await breathe();
      const values = { project, page: slugify(page.name, "page"), scale: String(scale) };
      if (format === "svg") {
        const layout = await layoutPage(doc, pageId, resources, settings.viewportWidth);
        try {
          const assets = await exportAssets(doc, warnings);
          const result = exportPageSvg(doc, pageId, {
            assets,
            boxes: measureBoxes(layout.document),
            lines: measureLines(layout.document),
          });
          if (!result.ok) throw new Error(`${page.name}: ${result.reason}`);
          warnings.push(...result.warnings.map((w) => `${page.name}: ${w}`));
          // The fonts travel inside the file, so it looks the same where they are not installed.
          const svg = resources.fontCss
            ? result.svg.replace(
                /^<svg [^>]*>/,
                (open) => `${open}<style>${escapeText(resources.fontCss)}</style>`,
              )
            : result.svg;
          const path = filePath(
            settings.pattern.replace("@{scale}x", ""),
            { ...values, width: String(layout.width), height: String(layout.height) },
            "svg",
          );
          files.set(uniquePath(path, new Set(files.keys())), svg);
        } finally {
          layout.dispose();
        }
      } else {
        const image = await renderPageImage(doc, pageId, {
          format,
          scale,
          resources,
          viewportWidth: settings.viewportWidth,
          ...(settings.width && { width: settings.width }),
          ...(settings.height && { height: settings.height }),
          ...(settings.selectionOnly && { selection: context.selection }),
          ...(context.signal && { signal: context.signal }),
        });
        const path = filePath(
          settings.pattern,
          { ...values, width: String(image.width), height: String(image.height) },
          EXT[format],
        );
        files.set(
          uniquePath(path, new Set(files.keys())),
          new Uint8Array(await image.blob.arrayBuffer()),
        );
      }
      done++;
    }
  }
  context.onProgress?.(done, total, "");
}

async function renderPdf(
  doc: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
  warnings: string[],
): Promise<Uint8Array> {
  const { renderPdfPage } = await import("./pdf-page.ts");
  const { writePdf } = await import("./pdf.ts");
  const pageIds = settings.pageIds.filter((id) => doc.pages[id]);
  const resources = await loadResources(doc, pageIds, context.signal);
  warnings.push(...resources.warnings);
  const pages = [];
  for (const [i, pageId] of pageIds.entries()) {
    context.signal?.throwIfAborted();
    context.onProgress?.(i, pageIds.length, doc.pages[pageId]!.name);
    await breathe();
    pages.push(
      await renderPdfPage(doc, pageId, {
        pageIds,
        viewportWidth: settings.viewportWidth,
        resources,
        ...(context.signal && { signal: context.signal }),
      }),
    );
  }
  context.onProgress?.(pageIds.length, pageIds.length, "");
  return writePdf(pages, doc.meta.name);
}

const MIME: Record<RasterFormat | "svg", string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
};

/** Builds the export. Saving is left to the caller so that warnings can be shown first. */
export async function buildExport(
  doc: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
): Promise<ExportOutcome> {
  const project = slugify(doc.meta.name, "project");
  const warnings: string[] = [];
  let problems: ExportOutcome["problems"] = [];
  const done = (fileName: string, blob: Blob, files: string[]): ExportOutcome => ({
    fileName,
    blob,
    files,
    warnings: [...new Set(warnings)],
    problems,
  });
  context.signal?.throwIfAborted();

  if (settings.format === "rune") {
    const blobs = new Map<string, Uint8Array>();
    for (const sha of documentBlobs(doc).keys()) {
      const blob = await getPlatform().blobs.get(sha);
      if (blob) blobs.set(sha, blob.bytes);
      else warnings.push("An image or font is not stored on this device and was left out.");
    }
    const name = runeFileName(doc.meta.name);
    return done(name, new Blob([packRune(doc, blobs) as BlobPart], { type: "application/zip" }), [
      name,
    ]);
  }

  if (settings.format === "tokens") {
    const { css, json } = exportTokens(doc.dna);
    const files = new Map([
      ["tokens.css", css],
      ["tokens.json", json],
    ]);
    return done(`${project}-tokens.zip`, zip(files), [...files.keys()]);
  }

  if (settings.format === "website" || settings.format === "react") {
    context.onProgress?.(0, 1, "Building files");
    await breathe();
    const assets = await exportAssets(doc, warnings);
    const build = settings.format === "website" ? exportSite : exportReact;
    const result = build(doc, { assets });
    warnings.push(...result.warnings);
    if (settings.format === "website") {
      const href = googleFontsHref(doc.dna);
      const fonts = href ? await loadWebFonts(href, documentText(doc), context.signal) : null;
      if (fonts) selfHostFonts(result.files, fonts);
      else if (href) {
        warnings.push(
          "Fonts were not embedded because they could not be downloaded. The pages will load them from Google Fonts.",
        );
      }
      problems = validateExport(result.files).problems;
    }
    context.signal?.throwIfAborted();
    const suffix = settings.format === "website" ? "website" : "react";
    return done(`${project}-${suffix}.zip`, zip(result.files), [...result.files.keys()]);
  }

  if (settings.pageIds.length === 0) throw new Error("Choose at least one page.");
  if (isRaster(settings.format) && !settings.width && !settings.height && !settings.scales.length) {
    throw new Error("Choose at least one size.");
  }
  if (settings.format === "pdf") {
    const bytes = await renderPdf(doc, settings, context, warnings);
    const name = `${project}.pdf`;
    return done(name, new Blob([bytes as BlobPart], { type: "application/pdf" }), [name]);
  }
  const files = new Map<string, Uint8Array | string>();
  await renderFiles(doc, settings, context, files, warnings);
  const [first] = files;
  if (files.size === 1 && first) {
    const [path, content] = first;
    return done(
      path.split("/").at(-1) ?? path,
      new Blob([bytesOf(content) as BlobPart], {
        type: MIME[settings.format as RasterFormat | "svg"],
      }),
      [path],
    );
  }
  return done(`${project}-${settings.format}.zip`, zip(files), [...files.keys()]);
}
