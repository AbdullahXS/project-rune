/** Subtitles as the two files every player reads. */
import type { Cue } from "@rune/local-ai";

function clock(seconds: number, dot: "," | "."): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const part = (n: number, size = 2) => String(n).padStart(size, "0");
  return `${part(Math.floor(ms / 3600000))}:${part(Math.floor(ms / 60000) % 60)}:${part(Math.floor(ms / 1000) % 60)}${dot}${part(ms % 1000, 3)}`;
}

/** An empty line would end the subtitle early. */
const safe = (text: string) =>
  text
    .replace(/\r/g, "")
    .replace(/\n{2,}/g, "\n")
    .trim();

export const toSrt = (cues: readonly Cue[]): string =>
  cues
    .map((c, i) => `${i + 1}\n${clock(c.start, ",")} --> ${clock(c.end, ",")}\n${safe(c.text)}\n`)
    .join("\n");

export const toVtt = (cues: readonly Cue[]): string =>
  `WEBVTT\n\n${cues
    .map(
      (c) =>
        `${clock(c.start, ".")} --> ${clock(c.end, ".")}\n${safe(c.text).replace(/&/g, "&amp;").replace(/</g, "&lt;")}\n`,
    )
    .join("\n")}`;
