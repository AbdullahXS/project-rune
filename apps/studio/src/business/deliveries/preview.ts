/** A small picture of a file that is about to be delivered, for whoever opens the link. */

const SIDE = 1200;
const PATIENCE = 10_000;

async function drawn(
  source: CanvasImageSource,
  width: number,
  height: number,
): Promise<Blob | null> {
  if (!width || !height) return null;
  const scale = Math.min(1, SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, "image/png"));
}

const once = (target: EventTarget, event: string) =>
  new Promise<void>((done, fail) => {
    const late = setTimeout(() => fail(new Error("too slow")), PATIENCE);
    target.addEventListener(event, () => (clearTimeout(late), done()), { once: true });
    target.addEventListener("error", () => (clearTimeout(late), fail(new Error("not shown"))), {
      once: true,
    });
  });

async function filmStill(url: string): Promise<Blob | null> {
  const video = document.createElement("video");
  video.muted = true;
  video.preload = "auto";
  const loaded = once(video, "loadeddata");
  video.src = url;
  await loaded;
  // The first picture is often black.
  const at = Number.isFinite(video.duration) ? Math.min(2, video.duration / 3) : 0;
  if (at > 0) {
    const there = once(video, "seeked");
    video.currentTime = at;
    await there;
  }
  return drawn(video, video.videoWidth, video.videoHeight);
}

async function vector(url: string): Promise<Blob | null> {
  const image = new Image();
  const loaded = once(image, "load");
  image.src = url;
  await loaded;
  // An SVG without a size of its own has none here either.
  const { naturalWidth: width, naturalHeight: height } = image;
  return drawn(image, width || SIDE, height || SIDE);
}

/** Pictures are made smaller by the server. Null: nothing can be shown of this kind here. */
export async function previewOf(file: File): Promise<Blob | null> {
  const film = /^video\//.test(file.type);
  if (!film && file.type !== "image/svg+xml") return null;
  const url = URL.createObjectURL(file);
  try {
    return await (film ? filmStill(url) : vector(url));
  } catch {
    return null; // the file goes along without a picture
  } finally {
    URL.revokeObjectURL(url);
  }
}
