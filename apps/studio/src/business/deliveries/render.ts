/**
 * Turns a cloud project into delivery files in this browser, with the same export code as the
 * Studio. Loaded only when files are actually made.
 */
import { loadDocument, outputPages, type RuneDocument } from "@rune/document";
import { api } from "../../api/client.ts";
import { errorMessage } from "../../api/messages.ts";
import { buildExport, usesPages } from "../../editor/export/formats.ts";
import { renderPageImage } from "../../editor/export/raster.ts";
import { getPlatform } from "../../platform/index.ts";
import { createAssetLedger, createAssetSync } from "../../sync/assets.ts";
import { type DeliveryFormat, type FilmFormat, isFilm, isTogether, type Job } from "./formats.ts";

/** The current cloud copy and its files. Nothing is added to the person's project list. */
export async function loadProject(remoteId: string): Promise<RuneDocument> {
  const remote = await api.projects.get(remoteId);
  if (!remote.ok) throw new Error(errorMessage(remote.error));
  return withFiles(remoteId, remote.data.document);
}

/** A stored version of a project, with the files it uses. */
export async function withFiles(remoteId: string, document: unknown): Promise<RuneDocument> {
  const loaded = loadDocument(document);
  if (!loaded.ok) throw new Error(loaded.message);
  const assets = createAssetSync(api, getPlatform(), createAssetLedger(window.localStorage));
  const pulled = await assets.pull(remoteId, loaded.doc);
  if (!pulled.ok) throw new Error(errorMessage(pulled.error));
  if (pulled.missing > 0)
    throw new Error("Some files of this project aren't in the cloud. Open and sync it first.");
  return loaded.doc;
}

export interface Rendered {
  name: string;
  file: File;
  width: number | null;
  height: number | null;
  /** What the client sees of it before downloading, where the server cannot draw that itself. */
  preview: Blob | null;
}

interface While {
  signal?: AbortSignal | undefined;
  onProgress?: ((done: number) => void) | undefined;
}

/** The server makes these smaller itself. */
const DRAWN_THERE: DeliveryFormat[] = ["png", "jpeg", "webp", "avif", "film-gif"];
const PREVIEW_SIDE = 1200;
const NAMES: Partial<Record<DeliveryFormat, string>> = { website: "website", react: "source" };

export async function renderFile(
  doc: RuneDocument,
  job: Job,
  { signal, onProgress }: While = {},
): Promise<Rendered> {
  if (isFilm(job.format))
    return renderFilm(doc, { ...job, format: job.format }, signal, onProgress);
  const paged = usesPages(job.format);
  const pageIds = paged ? job.pageIds.filter((id) => doc.pages[id]) : outputPages(doc);
  const out = await buildExport(
    doc,
    {
      format: job.format,
      pageIds,
      scales: [job.scale],
      viewportWidth: 1440,
      pattern: "{page}@{scale}x",
      selectionOnly: false,
    },
    {
      selection: [],
      ...(signal && { signal }),
      onProgress: (done, total) => onProgress?.(done / Math.max(1, total)),
    },
  );
  const page = paged && pageIds.length === 1 ? doc.pages[pageIds[0] as string] : undefined;
  const base = (isTogether(job.format) ? null : page?.name) ?? NAMES[job.format] ?? doc.meta.name;
  const name = job.scale > 1 ? `${base} ${job.scale}x` : base;
  const extension = out.fileName.split(".").at(-1) ?? "bin";
  return {
    name,
    file: new File([out.blob], `${name}.${extension}`, { type: out.blob.type }),
    // The server reads raster sizes itself; vectors carry the frame's size.
    width: job.format === "svg" ? (page?.artboard?.width ?? null) : null,
    height: job.format === "svg" ? (page?.artboard?.height ?? null) : null,
    preview: DRAWN_THERE.includes(job.format)
      ? null
      : await pagePicture(doc, pageIds[0], signal).catch(() => null),
  };
}

async function pagePicture(doc: RuneDocument, pageId: string | undefined, signal?: AbortSignal) {
  const page = pageId ? doc.pages[pageId] : undefined;
  if (!page || !pageId) return null;
  const { width, height } = page.artboard ?? { width: 1440, height: 0 };
  const scale = Math.min(1, PREVIEW_SIDE / Math.max(width, height));
  const made = await renderPageImage(doc, pageId, { scale, ...(signal && { signal }) });
  return made.blob;
}

/** A GIF holds every picture in full: it is made as large as the server and a mail can take. */
const GIF_PIXELS = 90_000_000;
const GIF_FPS = 15;

async function renderFilm(
  doc: RuneDocument,
  job: Job & { format: FilmFormat },
  signal: AbortSignal | undefined,
  onProgress: While["onProgress"],
): Promise<Rendered> {
  const comp = job.filmId ? doc.compositions?.[job.filmId] : undefined;
  if (!comp) throw new Error("A film is no longer in this project.");
  const { loadEngine } = await import("../../composition/engine.ts");
  const { renderAssets } = await import("../../composition/assets.ts");
  const engine = await loadEngine();
  const request = {
    doc,
    compositionId: comp.id,
    assets: renderAssets(() => doc),
    scale: 1,
    ...(signal && { signal }),
    onProgress: (done: number, total: number) => onProgress?.(done / total),
  };
  const done = (blob: Blob, extension: string, width?: number, height?: number) => ({
    file: new File([blob], `${comp.name}.${extension}`, { type: blob.type }),
    width: width ?? null,
    height: height ?? null,
  });
  let made: ReturnType<typeof done>;
  if (job.format === "film") {
    const { filmFile } = await import("../render-film.ts");
    const film = await filmFile(doc, comp, { scale: 1, quality: "high", signal, onProgress });
    made = done(film.blob, film.extension, film.width, film.height);
  } else if (job.format === "film-gif") {
    const fps = Math.min(GIF_FPS, comp.fps);
    const pixels = comp.width * comp.height * Math.ceil(comp.duration * fps);
    const blob = await engine.exportAnimation({
      ...request,
      fps,
      scale: Math.min(1, Math.sqrt(GIF_PIXELS / pixels)),
      type: "gif",
      transparent: false,
      colours: 256,
      dither: "ordered",
      imageQuality: 90,
    });
    made = done(blob, "gif");
  } else if (job.format === "film-sound") {
    made = done(await engine.exportSound({ ...request, rate: 48_000, depth: 16 }), "wav");
  } else {
    const { json } = await engine.exportLottie(request);
    made = done(new Blob([json], { type: "application/json" }), "json", comp.width, comp.height);
  }
  const still = () =>
    engine.exportPicture({
      ...request,
      scale: Math.min(1, PREVIEW_SIDE / Math.max(comp.width, comp.height)),
      onProgress: () => {},
      // The first picture is often black.
      time: Math.min(2, comp.duration / 3),
      transparent: false,
    });
  const seen = job.format === "film" || job.format === "lottie";
  return { name: comp.name, ...made, preview: seen ? await still().catch(() => null) : null };
}
