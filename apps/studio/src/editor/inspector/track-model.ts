/** Grid columns and rows as a list that can be dragged, added to and taken from. */
import type { StyleProps } from "@rune/document";
import { formatTracks, parseTracks } from "./tracks.ts";

export type Tracks = NonNullable<StyleProps["gridTemplateColumns"]>;
export type Track = Tracks[number];
export const MAX_TRACKS = 12;
export const EQUAL: Track = { fr: 1 };

export const share = (track: Track): number | null =>
  typeof track === "object" && "fr" in track ? track.fr : null;

const isEqual = (track: Track) => share(track) === 1;

export const trackText = (track: Track) => formatTracks([track]);

export function parseTrack(text: string) {
  const parsed = parseTracks(text);
  if (!parsed.ok) return { ok: false, error: "Use 1fr, 240, 20% or auto." } as const;
  return parsed.value.length === 1
    ? ({ ok: true, value: parsed.value[0]! } as const)
    : ({ ok: false, error: "One value only." } as const);
}

/** The columns an element has, whichever way they are stored. */
export function columnsOf(style: StyleProps): Tracks {
  return (
    style.gridTemplateColumns ??
    Array.from({ length: Math.min(MAX_TRACKS, style.gridColumns ?? 1) }, () => EQUAL)
  );
}

/** Equal columns stay a plain number, which every older project and tool understands. */
export function writeColumns(tracks: Tracks): {
  set: StyleProps;
  unset: ("gridColumns" | "gridTemplateColumns")[];
} {
  return tracks.every(isEqual)
    ? { set: { gridColumns: tracks.length }, unset: ["gridTemplateColumns"] }
    : { set: { gridTemplateColumns: tracks }, unset: ["gridColumns"] };
}

/** Moves the line between track `at` and the next by `delta` pixels; `sizes` is what they measure. */
export function dragLine(
  tracks: Tracks,
  sizes: readonly number[],
  at: number,
  delta: number,
): Tracks {
  const [a, b] = [sizes[at] ?? 0, sizes[at + 1] ?? 0];
  const moved = Math.max(8 - a, Math.min(b - 8, delta));
  const left = share(tracks[at]!);
  const right = share(tracks[at + 1]!);
  const next = [...tracks];
  if (left !== null && right !== null) {
    const total = left + right;
    // In tenths, and never nothing.
    const first = Math.min(
      total - 0.1,
      Math.max(0.1, Math.round(((a + moved) / (a + b)) * total * 10) / 10),
    );
    next[at] = { fr: first };
    next[at + 1] = { fr: Math.round((total - first) * 10) / 10 };
    return next;
  }
  // A fixed track takes the pixels; one that shares the rest follows by itself.
  if (left === null) next[at] = Math.round(a + moved);
  else next[at + 1] = Math.round(b - moved);
  return next;
}
