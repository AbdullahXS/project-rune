/** Every kind of file a delivery can be made of, and which files a choice makes. */
import {
  type ExportFormat,
  FORMATS,
  GROUP_LABEL,
  isRaster,
  usesPages,
  writable,
} from "../../editor/export/settings.ts";

/** Made from a film of the project instead of from its pages. */
export type FilmFormat = "film" | "film-gif" | "film-sound" | "lottie";
export type DeliveryFormat = ExportFormat | FilmFormat;

export const FILM_FORMATS: { value: FilmFormat; label: string }[] = [
  { value: "film", label: "Film" },
  { value: "film-gif", label: "Animated GIF" },
  { value: "film-sound", label: "Sound (WAV)" },
  { value: "lottie", label: "Lottie animation" },
];

export const isFilm = (format: DeliveryFormat): format is FilmFormat =>
  FILM_FORMATS.some((f) => f.value === format);

/** All chosen pages in one file. */
const TOGETHER: DeliveryFormat[] = ["pdf", "print", "pptx", "contact", "sprite"];
export const isTogether = (format: DeliveryFormat) => TOGETHER.includes(format);

/** For the list of formats, in the groups of the export window. */
export function formatGroups(films: boolean): { label: string; formats: Option[] }[] {
  const groups = Object.entries(GROUP_LABEL).map(([group, label]) => ({
    label,
    formats: FORMATS.filter((f) => f.group === group && writable(f.id)).map((f) => ({
      value: f.id as DeliveryFormat,
      label: f.label,
    })),
  }));
  return films ? [...groups, { label: "Film", formats: FILM_FORMATS }] : groups;
}
interface Option {
  value: DeliveryFormat;
  label: string;
}

export interface Choice {
  format: DeliveryFormat;
  pageIds: string[];
  scales: number[];
  filmIds: string[];
}

/** One file to make. */
export interface Job {
  format: DeliveryFormat;
  pageIds: string[];
  scale: number;
  filmId: string | null;
}

export function jobsOf({ format, pageIds, scales, filmIds }: Choice): Job[] {
  const job = { format, pageIds: [], scale: 1, filmId: null };
  if (isFilm(format)) return filmIds.map((filmId) => ({ ...job, filmId }));
  if (!usesPages(format)) return [job];
  if (isTogether(format)) return pageIds.length ? [{ ...job, pageIds }] : [];
  return pageIds.flatMap((id) =>
    (isRaster(format) ? scales : [1]).map((scale) => ({ ...job, pageIds: [id], scale })),
  );
}

/** What the server keeps of it, to compare the file later and to make it again. */
export const recipeOf = (job: Job) => ({
  export: job.format,
  page_id: job.pageIds.length === 1 ? (job.pageIds[0] ?? null) : null,
  page_ids: job.pageIds.length > 1 ? job.pageIds : [],
  composition_id: job.filmId,
  scale: !isFilm(job.format) && isRaster(job.format) ? job.scale : null,
});

/** The way back: the job a stored file was made by. */
export const jobOfSource = (source: {
  export: DeliveryFormat;
  page_id: string | null;
  page_ids: string[];
  composition_id: string | null;
  scale: number;
}): Job => ({
  format: source.export,
  pageIds: source.page_ids.length ? source.page_ids : source.page_id ? [source.page_id] : [],
  scale: source.scale,
  filmId: source.composition_id,
});
