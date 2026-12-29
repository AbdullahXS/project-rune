/** Whether a worker can draw here. Asked of the browser itself, before anything is put in its place. */
export const WORKERS_DRAW = typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined";

/**
 * A few builds of WebKit have no OffscreenCanvas. On the page an ordinary canvas that is in no
 * document does the same work, so it stands in and nothing else has to know. A worker there has no
 * canvas of any kind.
 */
export function standInForOffscreenCanvas(scope: typeof globalThis = globalThis): void {
  if (typeof scope.OffscreenCanvas !== "undefined" || typeof document === "undefined") return;
  // Not an arrow: it is called with `new`.
  function make(width: number, height: number) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return Object.assign(canvas, {
      convertToBlob: ({ type, quality }: ImageEncodeOptions = {}) =>
        new Promise<Blob>((done, fail) =>
          canvas.toBlob(
            (blob) =>
              blob
                ? done(blob)
                : fail(new DOMException("The picture could not be written", "EncodingError")),
            type,
            quality,
          ),
        ),
    });
  }
  (scope as { OffscreenCanvas: unknown }).OffscreenCanvas = make;
}

const written = new Map<string, boolean>();
/** Whether this browser can write a picture of this kind. Safari reads WebP but cannot write it. */
export function canWrite(type: "image/webp" | "image/avif"): boolean {
  let can = written.get(type);
  if (can === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 2;
    can = `${canvas.toDataURL(type)}`.startsWith(`data:${type}`);
    written.set(type, can);
  }
  return can;
}

const seesThrough = (rgba: Uint8ClampedArray) => {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) return true;
  return false;
};

/**
 * A picture Rune makes for itself, as small as this browser can. One that cannot write WebP answers
 * with a PNG, many times the size: a picture without clear parts then becomes a JPEG. The type of
 * the answer says what it is.
 */
export async function pack(
  canvas: OffscreenCanvas,
  type: string,
  quality: number,
  colorSpace: PredefinedColorSpace = "srgb",
): Promise<Blob> {
  const blob = await canvas.convertToBlob({ type, quality });
  if (blob.type === type || type !== "image/webp") return blob;
  const pixels = canvas
    .getContext("2d", { colorSpace })
    ?.getImageData(0, 0, canvas.width, canvas.height).data;
  if (!pixels || seesThrough(pixels)) return blob;
  return canvas.convertToBlob({ type: "image/jpeg", quality });
}
