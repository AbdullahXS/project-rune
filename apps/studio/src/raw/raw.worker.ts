/// <reference lib="webworker" />
/** Opens a RAW file and develops it, away from the interface. One file for each worker. */
import {
  Developer,
  NEUTRAL,
  type OutputSpace,
  openRaw,
  PrintProof,
  profile,
  RawError,
  type RawPhoto,
  type Settings,
  tidy,
  tiffBand,
  tiffHead,
} from "@rune/raw";
import type { FromRaw, Proof, RawFacts, RawPixels, SavedFile, ToRaw } from "./protocol.ts";

const BAND = 256;
let photo: Developer | null = null;
const stopped = new Set<number>();
class Stopped extends Error {}

/** Lets messages in, so that a long piece of work can be stopped. */
const pause = () => new Promise<void>((done) => setTimeout(done, 0));

function shotOf({ camera }: RawPhoto): string {
  const { focal, aperture, shutter, iso } = camera;
  const tidyNumber = (n: number) => String(Math.round(n * 10) / 10);
  return [
    focal && `${tidyNumber(focal)} mm`,
    aperture && `f/${tidyNumber(aperture)}`,
    shutter && (shutter < 0.3 ? `1/${Math.round(1 / shutter)} s` : `${tidyNumber(shutter)} s`),
    iso && `ISO ${Math.round(iso)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

function nameOf({ camera: { make, model } }: RawPhoto): string {
  const first = make.split(" ")[0] ?? "";
  const known = model.toLowerCase().startsWith(first.toLowerCase());
  return (known ? model : `${make} ${model}`).trim().slice(0, 120) || "Unknown camera";
}

async function open(file: Blob): Promise<RawFacts> {
  const data = new Uint8Array(await file.arrayBuffer());
  const raw = openRaw(data);
  // The JPEG is small beside the file, which can go once it is out.
  const jpeg = raw.preview && data.slice(raw.preview.at, raw.preview.at + raw.preview.bytes);
  const made = new Developer(raw);
  if (jpeg) {
    try {
      const bitmap = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }), {
        resizeWidth: 720,
        resizeQuality: "medium",
      });
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", {
        willReadFrequently: true,
      });
      if (context) {
        context.drawImage(bitmap, 0, 0);
        const { width, height } = bitmap;
        made.follow({ width, height, pixels: context.getImageData(0, 0, width, height).data });
      }
      bitmap.close();
    } catch {
      // Without a usable JPEG the usual curve is used.
    }
  }
  photo = made;
  const { distortion, shading } = made.corrects;
  return {
    camera: nameOf(raw),
    shot: shotOf(raw),
    ...made.size,
    kelvin: Math.round(made.shot.kelvin / 50) * 50,
    tint: Math.round(made.shot.tint),
    ...made.automatic(),
    distortion,
    shading,
    notes: [
      ...raw.notes,
      ...(raw.colour.guessed
        ? ["Rune does not know this camera's colours yet. They may be a little off."]
        : []),
    ],
  };
}

const TYPES = { jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

async function save(job: Extract<ToRaw, { kind: "save" }>, from: Developer): Promise<SavedFile> {
  const settings = tidy(job.settings);
  const { space, format, size } = job;
  const step = async (share: number) => {
    self.postMessage({ id: job.id, progress: share } satisfies FromRaw);
    await pause();
    if (stopped.has(job.id)) throw new Stopped();
  };
  if (size === "half" && format !== "tiff") {
    await step(0.05);
    const small = from.half(settings, space);
    return encode(small.width, small.height, space, format, job.quality, (put) =>
      Promise.resolve(put(small.pixels, 0, small.height)),
    );
  }
  const longest = Math.max(from.size.width, from.size.height);
  const side = size === "full" ? longest : size === "half" ? longest / 2 : size;
  const picture = from.develop(settings, space, side);
  const { width, height } = picture;
  // As many lines as the developer makes in one go.
  const rows = 640;
  if (format === "tiff") {
    const camera = from.photo.camera;
    const parts: Blob[] = [
      new Blob([tiffHead({ width, height, rows, icc: profile(space), camera })]),
    ];
    for (let y = 0; y < height; y += rows) {
      await step(y / height);
      const band = picture.read16({ x: 0, y, width, height: Math.min(rows, height - y) });
      parts.push(new Blob([tiffBand(band)]));
    }
    return { blob: new Blob(parts, { type: "image/tiff" }), width, height };
  }
  return encode(width, height, space, format, job.quality, async (put) => {
    for (let y = 0; y < height; y += rows) {
      await step(y / height);
      const many = Math.min(rows, height - y);
      put(picture.read({ x: 0, y, width, height: many }), y, many);
    }
  });
}

async function encode(
  width: number,
  height: number,
  space: OutputSpace,
  format: keyof typeof TYPES,
  quality: number,
  fill: (
    put: (pixels: Uint8ClampedArray<ArrayBuffer>, y: number, rows: number) => void,
  ) => Promise<void>,
): Promise<SavedFile> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { colorSpace: space, alpha: format !== "jpeg" });
  if (!context) throw new Error("No 2d context");
  await fill((pixels, y, rows) =>
    context.putImageData(new ImageData(pixels, width, rows, { colorSpace: space }), 0, y),
  );
  const blob = await canvas.convertToBlob({ type: TYPES[format], quality });
  // Never another kind of file under the wanted name.
  if (blob.type !== TYPES[format]) throw new Error(`This browser cannot write ${format}`);
  return { blob, width, height };
}

let proofs: { key: string; proof: PrintProof } | null = null;
function proofFor(space: OutputSpace, { paper, asPaper, mark }: Proof): PrintProof {
  const key = [space, paper, asPaper, mark].join();
  if (proofs?.key !== key) proofs = { key, proof: new PrintProof(space, paper, asPaper, mark) };
  return proofs.proof;
}

async function answer(job: Exclude<ToRaw, { kind: "stop" }>): Promise<unknown> {
  if (job.kind === "open") return open(job.file);
  if (!photo) throw new RawError("No RAW file is open.");
  if (job.kind === "auto") return photo.auto();
  if (job.kind === "grey") return photo.greyAt(job.u, job.v);
  const settings: Settings = tidy({ ...NEUTRAL, ...job.settings });
  if (job.kind === "preview") {
    const small = photo.preview(settings, job.side, job.space);
    if (job.proof) proofFor(job.space, job.proof).run(small.pixels);
    return small;
  }
  if (job.kind === "save") return save(job, photo);
  const { x, y, width, height } = job;
  const pixels = new Uint8ClampedArray(width * height * 4);
  const picture = photo.develop(settings, job.space);
  // In bands, so that a newer wish does not wait for all of an old one.
  for (let row = 0; row < height; row += BAND) {
    await pause();
    if (stopped.has(job.id)) throw new Stopped();
    const rows = Math.min(BAND, height - row);
    pixels.set(picture.read({ x, y: y + row, width, height: rows }), row * width * 4);
  }
  if (job.proof) proofFor(job.space, job.proof).run(pixels);
  return { width, height, pixels } satisfies RawPixels;
}

// One after the other: two at once could use up the memory.
let queue: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<ToRaw>) => {
  if (data.kind === "stop") {
    stopped.add(data.id);
    return;
  }
  queue = queue.then(async () => {
    try {
      if (stopped.has(data.id)) throw new Stopped();
      const done = await answer(data);
      const pixels = (done as Partial<RawPixels> | null)?.pixels;
      self.postMessage({ id: data.id, done } satisfies FromRaw, pixels ? [pixels.buffer] : []);
    } catch (error) {
      const message =
        error instanceof RawError
          ? error.message
          : error instanceof Stopped
            ? "Stopped"
            : "This photo could not be developed.";
      self.postMessage({ id: data.id, error: message } satisfies FromRaw);
    } finally {
      stopped.delete(data.id);
    }
  });
};
