import { type StyleProps, StylePropsSchema } from "@rune/document";
import type { ParseResult } from "./units.ts";

type Tracks = NonNullable<StyleProps["gridTemplateColumns"]>;
type Track = Tracks[number];

const one = (t: Track): string => {
  if (typeof t === "number") return `${t}px`;
  if (typeof t === "string") return t;
  if ("fr" in t) return `${t.fr}fr`;
  return `minmax(${one(t.min)},${one(t.max)})`;
};

export const formatTracks = (tracks: Tracks) => tracks.map(one).join(" ");

function track(text: string): unknown {
  const minmax = /^minmax\(([^,()]+),([^,()]+)\)$/.exec(text);
  if (minmax) return { min: track(minmax[1]!), max: track(minmax[2]!) };
  const fr = /^(\d*\.?\d+)fr$/.exec(text);
  if (fr) return { fr: Number(fr[1]) };
  return /^\d*\.?\d+$/.test(text) ? Number(text) : text;
}

export function parseTracks(input: string): ParseResult<Tracks> {
  const parts = input
    .trim()
    .replace(/\s*,\s*/g, ",")
    .split(/\s+/);
  const parsed = StylePropsSchema.shape.gridTemplateColumns.unwrap().safeParse(parts.map(track));
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, error: "Use tracks such as 1fr 240px auto minmax(200px,1fr)." };
}
