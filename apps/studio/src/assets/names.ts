/** Names of files that are given to somebody. */
const EXTENSIONS: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "font/woff2": ".woff2",
  "font/woff": ".woff",
  "font/ttf": ".ttf",
  "font/otf": ".otf",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "video/x-matroska": ".mkv",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/x-wav": ".wav",
  "audio/aac": ".aac",
  "audio/mp4": ".m4a",
  "audio/ogg": ".ogg",
  "audio/webm": ".weba",
  "audio/flac": ".flac",
  "audio/x-flac": ".flac",
  "model/gltf-binary": ".glb",
  "image/vnd.radiance": ".hdr",
  "image/x-exr": ".exr",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
};
export const extensionOf = (mime: string): string =>
  EXTENSIONS[mime.split(";")[0] ?? ""] ??
  (/cube|look/.test(mime) ? ".cube" : /mesh/.test(mime) ? ".runemesh" : "");

/** A name every system takes for a file. */
export const fileName = (name: string): string =>
  name
    // biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is taken out
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/, "")
    .trim()
    .slice(0, 100) || "Untitled";
