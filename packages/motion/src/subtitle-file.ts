import { type CaptionCue, MAX_CUES } from "@rune/document";

/** Subtitle files, SubRip and WebVTT. A file from elsewhere is hostile: sizes are bounded. */

export const MAX_SUBTITLE_BYTES = 8 * 1024 * 1024;
const MAX_TEXT = 2000;
const LAST = 360000;

export class SubtitleError extends Error {
  override name = "SubtitleError";
}

/** UTF-8 or UTF-16 as the file says, else the Western code page that old .srt files are in. */
export function decodeSubtitles(bytes: Uint8Array): string {
  if (bytes.length > MAX_SUBTITLE_BYTES) throw new SubtitleError("The file is larger than 8 MB");
  const [a, b] = bytes;
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** "01:02:03,450", "02:03.450" or "3.4": seconds, or null. */
function readTime(text: string): number | null {
  const m = /^(?:(\d{1,3}):)?(?:(\d{1,3}):)?(\d{1,5})(?:[.,](\d{1,6}))?$/.exec(text.trim());
  if (!m) return null;
  // With one colon the first group holds the minutes.
  const [hours, minutes] =
    m[2] === undefined ? [0, Number(m[1] ?? 0)] : [Number(m[1]), Number(m[2])];
  const seconds = hours * 3600 + minutes * 60 + Number(m[3]) + Number(`0.${m[4] ?? 0}`);
  return Math.round(seconds * 1e6) / 1e6;
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: "\u00a0",
  lrm: "\u200e",
  rlm: "\u200f",
};

/** Only the words: no tags for bold or a speaker, no positions of other programs. */
const plain = (line: string) =>
  line
    .replace(/<[^<>]{0,200}>/g, "")
    .replace(/\{\\[^{}]{0,200}\}/g, "")
    .replace(/&([a-z]{2,4});/g, (whole, name: string) => ENTITIES[name] ?? whole)
    // Control characters have no place in a subtitle.
    .replace(/\p{Cc}/gu, "")
    .trim();

/** Reads .srt and .vtt alike. Damaged entries are left out and counted. */
export function readSubtitles(source: string): { cues: CaptionCue[]; skipped: number } {
  if (source.length > MAX_SUBTITLE_BYTES) throw new SubtitleError("The file is larger than 8 MB");
  const lines = source.replace(/^\ufeff/, "").split(/\r\n|\r|\n/);
  const cues: CaptionCue[] = [];
  let skipped = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const arrow = line.length < 400 ? line.indexOf("-->") : -1;
    if (arrow < 0) continue;
    const start = readTime(line.slice(0, arrow));
    // Settings such as "align:start" may follow the second time.
    const end = readTime(
      line
        .slice(arrow + 3)
        .trim()
        .split(/\s/, 1)[0] ?? "",
    );
    const words: string[] = [];
    let length = 0;
    while (i + 1 < lines.length && (lines[i + 1] as string).trim() !== "") {
      const next = lines[i + 1] as string;
      // A missing empty line: the next entry begins here, its number is not a line of this one.
      if (next.includes("-->")) {
        if (/^\d+$/.test(words.at(-1) ?? "")) words.pop();
        break;
      }
      i++;
      const text = plain(next.slice(0, MAX_TEXT));
      if (text && length < MAX_TEXT) words.push(text);
      length += text.length + 1;
    }
    const text = words.join("\n").slice(0, MAX_TEXT);
    if (start === null || end === null || end <= start || end > LAST || !text) {
      skipped++;
      continue;
    }
    if (cues.length >= MAX_CUES) {
      throw new SubtitleError(`The file has more than ${MAX_CUES} subtitles`);
    }
    cues.push({ start, end, text });
  }
  if (cues.length === 0) throw new SubtitleError("There are no subtitles in this file");
  cues.sort((a, b) => a.start - b.start || a.end - b.end);
  return { cues, skipped };
}

const stamp = (seconds: number, dot: "," | ".") => {
  const ms = Math.round(Math.max(0, seconds) * 1000);
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${two(ms / 3600000)}:${two((ms / 60000) % 60)}:${two((ms / 1000) % 60)}${dot}${String(ms % 1000).padStart(3, "0")}`;
};

/** An empty line or an arrow inside a subtitle would end it for the program that reads the file. */
const safe = (text: string) =>
  text
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim().replaceAll("-->", "->"))
    .filter(Boolean);

export function writeSubtitles(
  cues: readonly CaptionCue[],
  format: "srt" | "vtt",
  language?: string,
): string {
  const vtt = format === "vtt";
  const dot = vtt ? "." : ",";
  const escaped = (l: string) =>
    vtt ? l.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;") : l;
  const blocks = cues
    .filter((c) => safe(c.text).length > 0)
    .map(
      (c, i) =>
        `${i + 1}\n${stamp(c.start, dot)} --> ${stamp(c.end, dot)}\n${safe(c.text).map(escaped).join("\n")}\n`,
    );
  if (!vtt) return blocks.join("\n");
  return `WEBVTT${language ? `\nLanguage: ${language}` : ""}\n\n${blocks.join("\n")}`;
}
