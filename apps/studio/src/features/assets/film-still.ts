/** The picture that stands for a film: until it plays, and everywhere that nothing can move. */
import type { ImageAsset, VideoAsset } from "@rune/document";
import { type ImportResult, importImage } from "./import.ts";
import { importMedia } from "./media-import.ts";

const until = (video: HTMLVideoElement, name: string, patience = 15_000) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`No ${name}`)), patience);
    video.addEventListener(name, () => (clearTimeout(timer), resolve()), { once: true });
    video.addEventListener(
      "error",
      () => (clearTimeout(timer), reject(new Error("Not playable"))),
      {
        once: true,
      },
    );
  });

/** What a player shows right now, as a picture of the project. */
export async function shownPicture(
  video: HTMLVideoElement,
  name: string,
): Promise<ImportResult<ImageAsset>> {
  const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  return importImage(new File([blob], `${name}.jpg`, { type: blob.type }));
}

/** From a little way in: the first picture is often black. Throws when a page cannot play it. */
async function stillOf(file: Blob, { name, storage }: VideoAsset) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  const url = URL.createObjectURL(file);
  try {
    const loaded = until(video, "loadeddata");
    video.src = url;
    await loaded;
    const sought = until(video, "seeked");
    video.currentTime = Math.min(storage.duration * 0.2, 3);
    await sought;
    return await shownPicture(video, name);
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export type FilmResult =
  { ok: true; asset: ImageAsset; film: VideoAsset; note?: string } | { ok: false; message: string };

/** Stores a film for a page, and its picture. */
export async function importFilm(file: File): Promise<FilmResult> {
  const fail = (why: string) => ({ ok: false, message: `${file.name}: ${why}` }) as const;
  const film = await importMedia(file);
  if (!film.ok) return film;
  if (film.asset.kind !== "video") return fail("sound cannot be placed on a page.");
  try {
    const still = await stillOf(file, film.asset);
    return still.ok ? { ...still, film: film.asset } : still;
  } catch {
    return fail("cannot be played on a page. Put it into a composition and export it as MP4.");
  }
}
