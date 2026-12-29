/** The encoding jobs, and how to hand one to a worker. */
import {
  deviceCmyk,
  type FontProgram,
  type Item,
  type JpegOptions,
  type PngOptions,
  type PrintOptions,
  parseIcc,
  type Raster,
  type ScenePage,
  type Spots,
  type TiffOptions,
  withInkLimit,
  writeBmp,
  writeJpeg,
  writePng,
  writePrintPdf,
  writeTiff,
} from "@rune/print";

export interface InkSpec {
  /** Most ink, in percent of all four together. */
  limit: number;
  /** A printer's ICC profile, when the person loaded one. */
  profile?: Uint8Array | undefined;
  overprintBlack?: boolean;
}

export type Job =
  | { kind: "png"; raster: Raster; options: PngOptions }
  | { kind: "jpeg"; raster: Raster; options: JpegOptions }
  | { kind: "bmp"; raster: Raster; options: { dpi?: number | undefined } }
  | { kind: "tiff"; raster: Raster; options: Omit<TiffOptions, "cmyk" | "profile">; ink?: InkSpec }
  | {
      kind: "pdf";
      pages: ScenePage[];
      fonts: Map<string, FontProgram>;
      options: Omit<PrintOptions, "ink" | "info">;
      ink?: InkSpec | undefined;
      spots?: Spots | undefined;
      /** The slug line of each sheet, already set in a font. */
      info?: Item[][] | undefined;
    };

export function inkOf(spec: InkSpec) {
  const icc = spec.profile ? parseIcc(spec.profile) : null;
  return {
    convert: withInkLimit(icc?.convert ?? deviceCmyk, spec.limit),
    profile: icc?.bytes,
    name: icc?.name,
    overprintBlack: spec.overprintBlack ?? true,
  };
}

export function run(job: Job): Uint8Array {
  if (job.kind === "png") return writePng(job.raster, job.options);
  if (job.kind === "jpeg") return writeJpeg(job.raster, job.options);
  if (job.kind === "bmp") return writeBmp(job.raster, job.options);
  if (job.kind === "tiff") {
    const ink = job.options.colour === "cmyk" ? inkOf(job.ink ?? { limit: 300 }) : null;
    return writeTiff(job.raster, {
      ...job.options,
      ...(ink && { cmyk: ink.convert, profile: ink.profile }),
    });
  }
  const { info } = job;
  return writePrintPdf(job.pages, job.fonts, {
    ...job.options,
    ...(job.ink && { ink: inkOf(job.ink) }),
    ...(job.spots && { spots: job.spots }),
    ...(info && { info: (sheet: number) => info[sheet] ?? info.at(-1) ?? [] }),
  });
}

export function encode(job: Job, signal?: AbortSignal): Promise<Uint8Array> {
  signal?.throwIfAborted();
  // Tests and old browsers have no workers; the work is then done here.
  if (typeof Worker === "undefined") return Promise.resolve(run(job));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./encode.worker.ts", import.meta.url), { type: "module" });
    const stop = () => {
      worker.terminate();
      signal?.removeEventListener("abort", abort);
    };
    const abort = () => {
      stop();
      reject(signal?.reason ?? new DOMException("The export was cancelled.", "AbortError"));
    };
    signal?.addEventListener("abort", abort);
    worker.onmessage = (event: MessageEvent<{ bytes?: Uint8Array; error?: string }>) => {
      stop();
      if (event.data.bytes) resolve(event.data.bytes);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => {
      stop();
      reject(new Error(event.message || "The encoder stopped."));
    };
    worker.postMessage(job);
  });
}
