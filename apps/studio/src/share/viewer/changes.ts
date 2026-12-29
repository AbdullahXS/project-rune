/** What changed between two rounds, in words. */
import { momentText } from "./moments.ts";

export interface ObjectChange {
  page_id: string | null;
  composition_id: string | null;
  node_id: string | null;
  /** When a layer of a film is seen. */
  start_ms?: number | null;
  end_ms?: number | null;
  /** The type of the element or layer. */
  kind?: string;
  label: string;
  change: "changed" | "added" | "removed";
  what: string[];
  before: string;
  after: string;
}

const WHAT: Record<string, string> = {
  words: "words",
  content: "content",
  place: "place",
  size: "size",
  colour: "colour",
  look: "look",
  motion: "motion",
};

const list = (all: string[]) =>
  all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;

/** "colour and size", "new", "removed". */
export const whatChanged = (c: Pick<ObjectChange, "change" | "what">): string =>
  c.change === "added"
    ? "new"
    : c.change === "removed"
      ? "removed"
      : list(c.what.map((w) => WHAT[w] ?? w)) || "changed";

/** What a person sees in a film. Layers have names only the team knows. */
const THING: Record<string, string> = {
  text: "text",
  captions: "subtitles",
  image: "picture",
  vector: "drawing",
  video: "clip",
  audio: "sound",
  shape: "shape",
  comp: "scene",
  scene: "3D scene",
  particles: "particles",
  fluid: "fluid",
  adjustment: "colour",
  film: "film",
};
const thing = (c: ObjectChange) => THING[c.kind ?? ""] ?? "part";

const inFilm = (c: ObjectChange) => Boolean(c.composition_id) && Boolean(c.kind);
const when = (c: ObjectChange) =>
  typeof c.start_ms === "number"
    ? momentText({ start_ms: c.start_ms, end_ms: c.end_ms ?? null })
    : "";

/** One line about one object: "0:01 to 0:02, picture changed", "Price: colour and size". */
export function changeText(c: ObjectChange): string {
  if (!inFilm(c)) return `${c.label}: ${whatChanged(c)}`;
  const aspects = c.change === "changed" ? c.what.filter((w) => w !== "content") : [];
  const verb = c.change === "added" ? "is new" : c.change === "removed" ? "removed" : "changed";
  const line = [when(c), `${thing(c)} ${verb}`].filter(Boolean).join(", ");
  return aspects.length ? `${line}: ${whatChanged({ change: "changed", what: aspects })}` : line;
}

const nameOf = (c: ObjectChange) =>
  inFilm(c) ? [thing(c), when(c)].filter(Boolean).join(" at ") : c.label;

/** The answer to one comment: what happened to the part it is on. */
export const ANSWER = {
  changed: "Changed",
  removed: "Removed",
  unchanged: "Not changed",
  unplaced: "On the whole design",
} as const;

/** What is left to say: how much is different that no comment was about. */
export function elseChanged(
  others: readonly ObjectChange[],
  total: number,
  /** Was anything said before this line? */
  after = true,
): string {
  if (total === 0) return after ? "Nothing else changed." : "Nothing changed.";
  const names = [...new Set(others.map(nameOf).filter(Boolean))].slice(0, 6);
  const more = total - names.length;
  const rest = more > 0 ? `${names.length ? " and " : ""}${more} more` : "";
  return `${after ? "Also changed" : "Changed"}: ${names.join(", ")}${rest}.`;
}
