/** What can be exported, how files are named, and how several files become one download. */
import {
  type ExportAsset,
  exportModes,
  exportPageSvg,
  exportReact,
  exportResolver,
  exportSite,
  googleFontsHref,
  slugify,
  usedAxes,
  validateExport,
} from "@rune/compiler";
import {
  inLanguage,
  isMediaAsset,
  languagesOf,
  outputPages,
  type RuneDocument,
} from "@rune/document";
import { escapeText } from "@rune/graphics";
import type { Raster } from "@rune/print";
import { zipSync } from "fflate";
import type { Origin } from "../../exports/save.ts";
import { runeFileOf } from "../../features/project-files.ts";
import { runeFileName } from "../../features/rune-file.ts";
import { canvasSpace } from "../../raw/wide.ts";
import { settleMeasures } from "../editorial/measurer.ts";
import { encode } from "./encode.ts";
import { loadWebFonts, selfHostFonts } from "./font-cache.ts";
import {
  documentText,
  exportFonts,
  layoutPage,
  loadResources,
  measureBoxes,
  measureLines,
  type Resources,
  STILL,
  sizesIn,
  toDataUrl,
  today,
  under,
  withSizes,
} from "./layout.ts";
import { outgoing, outgoingFile, webPicture, withParts } from "./outgoing.ts";
import { DEFAULT_PRINT } from "./print-settings.ts";
import { drawPage, renderPageImage } from "./raster.ts";
import {
  DEFAULT_PATTERN,
  type ExportFormat,
  type ExportSettings,
  FORMATS,
  holdsLanguages,
  isRaster,
  type PictureFormat,
  parseRange,
  siteAddress,
  usesPages,
} from "./settings.ts";
import { tokenFiles } from "./tokens.ts";
import { rasterOf } from "./vector.ts";
import { webFilm } from "./web-film.ts";

export * from "./settings.ts";

export interface ExportContext {
  selection: readonly string[];
  signal?: AbortSignal;
  onProgress?: (done: number, total: number, label: string) => void;
  /** A printer's ICC profile the person loaded, for CMYK. */
  profile?: Uint8Array | undefined;
}

export interface ExportOutcome {
  /** Name of the file handed to the platform. */
  fileName: string;
  blob: Blob;
  /** Paths inside the ZIP, or the single file. */
  files: string[];
  warnings: string[];
  problems: { file: string; message: string }[];
  /** What it shows, for the list of exports. */
  from: Origin;
}

const EXT: Record<PictureFormat, string> = {
  png: "png",
  jpeg: "jpg",
  webp: "webp",
  avif: "avif",
  tiff: "tif",
  bmp: "bmp",
};

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
  tif: "image/tiff",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  html: "text/html",
};

type NameValues = Partial<
  Record<"project" | "page" | "n" | "scale" | "width" | "height" | "format" | "date", string>
>;

/** A file path built from the naming pattern; each segment is safe on every system. */
export function filePath(pattern: string, values: NameValues, extension: string): string {
  const segments = (pattern || DEFAULT_PATTERN)
    .split(/[\\/]+/)
    .map((segment) =>
      segment
        .replace(
          /\{(project|page|n|scale|width|height|format|date)\}/g,
          (_, key: keyof NameValues) => values[key] ?? "",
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

async function exportAssets(doc: RuneDocument, warnings: string[], web = false) {
  const out = new Map<string, ExportAsset>();
  for (const asset of Object.values(doc.assets)) {
    if (web && asset.kind === "video") {
      const film = await webFilm(doc, asset, warnings);
      if (film) out.set(asset.id, { bytes: film, fileName: asset.name });
    }
    if (asset.kind === "vector" || isMediaAsset(asset)) continue;
    const small = web && asset.kind === "image" ? await webPicture(doc, asset) : null;
    const bytes = small?.bytes ?? (await outgoingFile(doc, asset));
    if (!bytes) {
      warnings.push(`"${asset.name}" is not stored on this device and was left out.`);
      continue;
    }
    out.set(asset.id, { bytes, fileName: asset.name, ...(small && { mime: small.mime }) });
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

interface Made {
  files: Map<string, Uint8Array | string>;
  warnings: string[];
  problems: ExportOutcome["problems"];
  /** The page of a file that shows one. */
  pages: Map<string, string>;
}

async function encodeRaster(
  raster: Raster,
  format: "png" | "jpeg" | "tiff" | "bmp",
  doc: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
  icc?: Uint8Array,
): Promise<Uint8Array> {
  const dpi = settings.dpi;
  const described = settings.metadata !== false;
  if (format === "png") {
    return encode(
      {
        kind: "png",
        raster,
        options: {
          dpi,
          icc,
          colour: settings.colour ?? "full",
          interlace: settings.interlace ?? false,
          text: described ? { Title: doc.meta.name, Software: "Rune" } : undefined,
        },
      },
      context.signal,
    );
  }
  if (format === "jpeg") {
    return encode(
      {
        kind: "jpeg",
        raster,
        options: {
          dpi,
          icc,
          quality: settings.quality ?? 92,
          chroma: settings.chroma ?? "4:2:0",
          progressive: settings.progressive ?? false,
          comment: described ? `${doc.meta.name} (Rune)` : undefined,
        },
      },
      context.signal,
    );
  }
  if (format === "bmp") return encode({ kind: "bmp", raster, options: { dpi } }, context.signal);
  return encode(
    {
      kind: "tiff",
      raster,
      options: {
        dpi,
        icc,
        colour: settings.tiffColour ?? "rgb",
        ...(described && { text: { title: doc.meta.name, software: "Rune" } }),
      },
      ink: { limit: settings.print?.inkLimit ?? 300, profile: context.profile },
    },
    context.signal,
  );
}

/** One picture of one page, as bytes of the wanted format. */
async function picture(
  doc: RuneDocument,
  pageId: string,
  format: PictureFormat,
  scale: number,
  settings: ExportSettings,
  context: ExportContext,
  resources: Resources,
) {
  // Of the formats with colour profiles; the others are drawn in sRGB, so nothing shifts.
  const keepsWide =
    format === "png"
      ? settings.colour !== "grey"
      : format === "tiff"
        ? (settings.tiffColour ?? "rgb") === "rgb"
        : format !== "bmp";
  const colorSpace = keepsWide ? canvasSpace(doc) : "srgb";
  const options = {
    scale,
    resources,
    colorSpace,
    viewportWidth: settings.viewportWidth,
    background: settings.background ?? "page",
    ...(settings.width && { width: settings.width }),
    ...(settings.height && { height: settings.height }),
    ...(settings.selectionOnly && { selection: context.selection }),
    ...(context.signal && { signal: context.signal }),
  };
  if (format === "webp" || format === "avif") {
    const image = await renderPageImage(doc, pageId, {
      ...options,
      format,
      quality: (settings.quality ?? 92) / 100,
    });
    const bytes = new Uint8Array(await image.blob.arrayBuffer());
    return { bytes, width: image.width, height: image.height };
  }
  const { canvas } = await drawPage(doc, pageId, {
    ...options,
    format: format === "jpeg" ? "jpeg" : "png",
  });
  const raster = rasterOf(canvas, canvas.width, canvas.height, colorSpace);
  const icc = colorSpace === "srgb" ? undefined : (await import("@rune/raw")).profile(colorSpace);
  return {
    bytes: await encodeRaster(raster, format, doc, settings, context, icc),
    width: canvas.width,
    height: canvas.height,
  };
}

async function makePictures(
  doc: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
  made: Made,
) {
  const format = settings.format as PictureFormat | "svg";
  const custom = Boolean(settings.width || settings.height);
  const scales = format === "svg" || custom ? [1] : settings.scales;
  const total = settings.pageIds.length * scales.length;
  const project = slugify(doc.meta.name, "project");
  const date = today();
  const resources = await loadResources(doc, settings.pageIds, context.signal);
  made.warnings.push(...resources.warnings);
  let done = 0;
  for (const pageId of settings.pageIds) {
    const page = doc.pages[pageId];
    if (!page) continue;
    for (const scale of scales) {
      context.signal?.throwIfAborted();
      context.onProgress?.(done, total, page.name);
      await breathe();
      const values = {
        project,
        page: slugify(page.name, "page"),
        n: String(outputPages(doc).indexOf(pageId) + 1),
        scale: String(scale),
        format,
        date,
      };
      if (format === "svg") {
        const layout = await layoutPage(doc, pageId, resources, settings.viewportWidth);
        try {
          const assets = await exportAssets(doc, made.warnings);
          const [boxes, lines] = under(layout.document, STILL, () => [
            measureBoxes(layout.document),
            measureLines(layout.document),
          ]);
          const sized = withSizes(doc, pageId, sizesIn(layout.document));
          const result = await withParts(
            doc,
            (cut) => exportPageSvg(sized, pageId, { assets, boxes, lines, cut }),
            toDataUrl,
          );
          if (!result.ok) throw new Error(`${page.name}: ${result.reason}`);
          made.warnings.push(...result.warnings.map((w) => `${page.name}: ${w}`));
          // The fonts travel inside the file, so it looks the same where they are not installed.
          const { refusedFonts } = await import("./fontbook.ts");
          const refused = await refusedFonts(doc);
          for (const [family, why] of refused) {
            made.warnings.push(
              `${family} is not in the SVG, because ${why}. Where it is not installed, another font is shown.`,
            );
          }
          const fonts = exportFonts(doc, resources, refused);
          const svg = fonts
            ? result.svg.replace(
                /^<svg [^>]*>/,
                (open) => `${open}<style>${escapeText(fonts)}</style>`,
              )
            : result.svg;
          const path = filePath(
            settings.pattern.replace("@{scale}x", ""),
            { ...values, width: String(layout.width), height: String(layout.height) },
            "svg",
          );
          const own = uniquePath(path, new Set(made.files.keys()));
          made.files.set(own, svg);
          made.pages.set(own, pageId);
        } finally {
          layout.dispose();
        }
      } else {
        const image = await picture(doc, pageId, format, scale, settings, context, resources);
        const path = filePath(
          settings.pattern,
          { ...values, width: String(image.width), height: String(image.height) },
          EXT[format],
        );
        const own = uniquePath(path, new Set(made.files.keys()));
        made.files.set(own, image.bytes);
        made.pages.set(own, pageId);
      }
      done++;
    }
  }
  context.onProgress?.(done, total, "");
}

async function makeOne(
  source: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
): Promise<Made> {
  const project = slugify(source.meta.name, "project");
  const { format, pageIds } = settings;
  const made: Made = { files: new Map(), warnings: [], problems: [], pages: new Map() };
  const { files, warnings } = made;
  const onPage = (done: number, label: string) => context.onProgress?.(done, pageIds.length, label);
  context.signal?.throwIfAborted();

  if (format === "rune") {
    const { file, missing } = await runeFileOf(source);
    if (missing) {
      warnings.push(`${missing} file(s) are not stored on this device and were left out.`);
    }
    files.set(runeFileName(source.meta.name), new Uint8Array(await file.arrayBuffer()));
    return made;
  }

  if (format === "tokens") {
    for (const [name, content] of tokenFiles(source.dna)) files.set(name, content);
    const modes = exportModes(source);
    if (modes) files.set("modes.css", modes.css).set("modes.json", modes.json);
    const resolver = exportResolver(source);
    if (resolver) files.set("tokens.resolver.json", resolver);
    return made;
  }

  // From here on nothing is read from the project itself, only from what may leave it.
  const doc = await outgoing(source, warnings, context.signal);

  if (format === "website" || format === "react") {
    context.onProgress?.(0, 1, "Building files");
    await breathe();
    const assets = await exportAssets(doc, warnings, true);
    const href = format === "website" ? googleFontsHref(doc.dna, usedAxes(doc)) : null;
    const fonts = href ? await loadWebFonts(href, documentText(doc), context.signal) : null;
    // Lines that Rune sets are as long as the fonts make them, so these have to be here first.
    await settleMeasures(doc, outputPages(doc));
    const baseUrl = siteAddress(settings.address ?? "") || undefined;
    const result =
      format === "website" ? exportSite(doc, { assets, baseUrl }) : exportReact(doc, { assets });
    warnings.push(...result.warnings);
    const { refusedFonts } = await import("./fontbook.ts");
    for (const [family, why] of await refusedFonts(doc)) {
      warnings.push(`Check the licence of ${family} before you publish: ${why}.`);
    }
    if (format === "website") {
      if (fonts) selfHostFonts(result.files, fonts);
      else if (href) {
        warnings.push(
          "Fonts were not embedded because they could not be downloaded. The pages will load them from Google Fonts.",
        );
      }
      made.problems = validateExport(result.files).problems;
    }
    context.signal?.throwIfAborted();
    for (const [name, content] of result.files) files.set(name, content);
    return made;
  }

  if (pageIds.length === 0) throw new Error("Choose at least one page.");
  if (isRaster(format) && !settings.width && !settings.height && !settings.scales.length) {
    throw new Error("Choose at least one size.");
  }
  if (isRaster(format) || format === "svg") {
    await makePictures(doc, settings, context, made);
  } else if (format === "print") {
    const print = settings.print ?? DEFAULT_PRINT;
    const { exportPrintPdf } = await import("./print-export.ts");
    const { markSpots } = await import("./spots.ts");
    const marked = print.spots === false ? { doc } : markSpots(doc, pageIds);
    const resources = await loadResources(marked.doc, pageIds, context.signal);
    const result = await exportPrintPdf(marked.doc, pageIds, print, {
      resources,
      viewportWidth: settings.viewportWidth,
      title: doc.meta.name,
      signal: context.signal,
      onPage,
      profile: context.profile,
      metadata: settings.metadata !== false,
      ...("spots" in marked && { spots: marked }),
    });
    warnings.push(...resources.warnings, ...result.pictured);
    files.set(`${project}-print.pdf`, result.bytes);
  } else if (format === "pdf" || format === "pptx") {
    const resources = await loadResources(doc, pageIds, context.signal);
    warnings.push(...resources.warnings);
    const shared = {
      resources,
      viewportWidth: settings.viewportWidth,
      title: doc.meta.name,
      signal: context.signal,
      onPage,
    };
    if (format === "pdf") {
      const { exportPlainPdf } = await import("./print-export.ts");
      const result = await exportPlainPdf(doc, pageIds, {
        ...shared,
        metadata: settings.metadata !== false,
      });
      warnings.push(...result.pictured);
      files.set(`${project}.pdf`, result.bytes);
    } else {
      const { exportPptx } = await import("./pptx-export.ts");
      const result = await exportPptx(doc, pageIds, shared);
      if (result.pictured) {
        warnings.push(
          `${result.pictured} part(s) that PowerPoint cannot draw are pictures; text and plain shapes stay editable.`,
        );
      }
      warnings.push("PowerPoint uses the fonts of the computer that opens the file.");
      files.set(`${project}.pptx`, result.bytes);
    }
  } else if (format === "email") {
    const { exportEmail } = await import("./email-export.ts");
    const resources = await loadResources(doc, pageIds, context.signal);
    warnings.push(...resources.warnings);
    for (const [i, pageId] of pageIds.entries()) {
      const page = doc.pages[pageId]!;
      onPage(i, page.name);
      const mail = await exportEmail(doc, pageId, {
        resources,
        title: page.seo?.title ?? doc.meta.name,
        signal: context.signal,
      });
      const folder = pageIds.length > 1 ? `${slugify(page.name, "page")}/` : "";
      files.set(`${folder}index.html`, mail.html);
      made.pages.set(`${folder}index.html`, pageId);
      for (const [name, bytes] of mail.files) files.set(`${folder}${name}`, bytes);
      warnings.push(...mail.notes);
      if (mail.files.size) {
        warnings.push("Put the images folder online and use those addresses before sending.");
      }
    }
  } else {
    const { makeAssembled } = await import("./assembled.ts");
    const assembled = await makeAssembled(doc, settings, context, (raster) =>
      encodeRaster(raster, "png", doc, settings, context),
    );
    warnings.push(...assembled.warnings);
    for (const [name, content] of assembled.files) files.set(name, content);
  }
  context.signal?.throwIfAborted();
  return made;
}

/** Formats that are a set of files, kept together however few they are. */
const SETS: ExportFormat[] = ["website", "react", "tokens", "icons", "sprite", "email"];

/** Builds the export. Saving is left to the caller so that warnings can be shown first. */
export async function buildExport(
  doc: RuneDocument,
  settings: ExportSettings,
  context: ExportContext,
): Promise<ExportOutcome> {
  const project = slugify(doc.meta.name, "project");
  let pageIds = settings.pageIds;
  if (settings.range?.trim() && usesPages(settings.format)) {
    const found = parseRange(settings.range, outputPages(doc).length);
    if (!found) throw new Error(`Pages "${settings.range}" cannot be read. Write them as 1-3, 5.`);
    pageIds = found.map((i) => outputPages(doc)[i]!);
  }
  const formats = [...new Set([settings.format, ...(settings.also ?? [])])];
  const known = languagesOf(doc);
  const languages = (settings.languages ?? []).filter((l) => known.includes(l));
  const jobs = formats.flatMap((format) =>
    (holdsLanguages(format) || languages.length === 0 ? [doc.meta.lang] : languages).map(
      (lang) => ({ format, lang }),
    ),
  );
  const several = jobs.length > 1;
  const files = new Map<string, Uint8Array | string>();
  const warnings: string[] = [];
  const problems: ExportOutcome["problems"] = [];
  const partOf = new Map<string, string>();
  for (const [i, { format, lang }] of jobs.entries()) {
    const label = FORMATS.find((f) => f.id === format)?.label ?? format;
    const made = await makeOne(
      inLanguage(doc, lang),
      { ...settings, pageIds, format },
      several
        ? {
            ...context,
            onProgress: (done, total, what) =>
              context.onProgress?.(i + done / Math.max(1, total), jobs.length, `${label} ${what}`),
          }
        : context,
    );
    warnings.push(...made.warnings);
    problems.push(...made.problems);
    // A set keeps a folder of its own when several formats share the ZIP.
    const set = formats.length > 1 && SETS.includes(format) ? `${format}/` : "";
    const own = languages.length > 1 && !holdsLanguages(format) ? `${lang}/${set}` : set;
    for (const [path, content] of made.files) {
      const placed = uniquePath(own + path, new Set(files.keys()));
      files.set(placed, content);
      const page = made.pages.get(path);
      if (page) partOf.set(placed, page);
    }
  }
  const [first] = files;
  const done = (fileName: string, blob: Blob): ExportOutcome => ({
    fileName,
    blob,
    files: [...files.keys()],
    warnings: [...new Set(warnings)],
    problems,
    from: {
      doc,
      parts: formats.every(usesPages) ? pageIds : [],
      partOf,
      ...(formats.length === 1 && {
        format: FORMATS.find((f) => f.id === formats[0])?.label ?? "",
      }),
    },
  });
  if (files.size === 1 && first && !SETS.includes(settings.format)) {
    const [path, content] = first;
    const type = MIME[path.split(".").at(-1) ?? ""] ?? "application/octet-stream";
    return done(path.split("/").at(-1) ?? path, new Blob([bytesOf(content) as BlobPart], { type }));
  }
  const suffix = formats.length > 1 ? "export" : settings.format;
  return done(`${project}-${suffix}.zip`, zip(files));
}
