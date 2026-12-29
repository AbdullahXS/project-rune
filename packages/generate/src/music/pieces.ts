/** Pieces that are ready: a character, a take that turned out well, a pace and a size of band. */
import type { MusicRequest } from "./score.ts";

export interface Piece extends Omit<MusicRequest, "seconds"> {
  id: string;
  name: string;
  note: string;
  words: string;
  mood: Mood;
}
export const MOODS = ["Calm", "Warm", "Bright", "Driving", "Dark"] as const;
export type Mood = (typeof MOODS)[number];

const piece = (
  mood: Mood,
  name: string,
  note: string,
  character: string,
  seed: number,
  words: string,
  pace = 0,
  fullness = 1,
): Piece => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  name,
  note,
  words,
  mood,
  character,
  seed,
  pace,
  fullness,
});

export const PIECES: readonly Piece[] = [
  piece("Calm", "First light", "Felt piano, strings later", "first-light", 11, "morning wedding"),
  piece(
    "Calm",
    "Letters home",
    "One piano in an empty room",
    "first-light",
    4,
    "sad alone memory",
    -0.7,
    0.4,
  ),
  piece("Calm", "Deep water", "Long tones and far bells", "deep-water", 33, "ambient meditation"),
  piece("Calm", "Chapel", "Organ and voices, no hurry", "chapel", 22, "choir ceremony"),
  piece("Calm", "Night desk", "Slow drums on a dusty record", "night-desk", 29, "lofi study"),
  piece("Warm", "Long road", "Two guitars, an open window", "long-road", 3, "travel folk"),
  piece(
    "Warm",
    "Porch",
    "The same guitars, sitting down",
    "long-road",
    7,
    "folk evening family",
    -0.8,
    0.5,
  ),
  piece("Warm", "Corner table", "A trio late in the evening", "corner-table", 23, "jazz bar"),
  piece("Warm", "Shutters", "Nylon guitar in the shade", "shutters", 16, "bossa summer"),
  piece("Warm", "Carousel", "A waltz for reeds and a bell", "carousel", 4, "waltz food"),
  piece("Bright", "Paper planes", "Plucked, light on its feet", "paper-planes", 13, "happy fun"),
  piece(
    "Bright",
    "Loose change",
    "Quicker, with half the band",
    "paper-planes",
    9,
    "quirky comedy quick",
    0.8,
    0.6,
  ),
  piece("Bright", "Clockwork", "Marimbas out of step", "clockwork", 3, "technology process"),
  piece("Bright", "Basement", "Four on the floor", "basement", 14, "house dance party"),
  piece("Driving", "Big sky", "Strings that drive, deep drums", "big-sky", 1, "epic trailer"),
  piece(
    "Driving",
    "Sunday league",
    "Big drums at a run",
    "big-sky",
    22,
    "sport race match energy",
    0.9,
    1,
  ),
  piece("Driving", "Neon rain", "Synthesizers after midnight", "neon-rain", 17, "retro eighties"),
  piece(
    "Driving",
    "Ring road",
    "Machines at full speed",
    "neon-rain",
    20,
    "electronic fast car game",
    1,
    0.8,
  ),
  piece("Dark", "Closing in", "A pulse that comes nearer", "closing-in", 21, "suspense thriller"),
  piece("Dark", "Slow weight", "Deep bass, few words", "slow-weight", 17, "trap street"),
  piece(
    "Dark",
    "Below deck",
    "Drones and metal, almost nothing",
    "deep-water",
    26,
    "horror mystery space",
    -1,
    0.4,
  ),
];

/**
 * What the shelf offers. Until a person has listened to the others, these are the ones whose notes
 * rub least in the measurements; the rest stays here, and films that use it keep it.
 */
export const OFFERED_PIECES: readonly string[] = [
  "first-light",
  "corner-table",
  "paper-planes",
  "big-sky",
  "neon-rain",
];
export const OFFERED_PLACES: readonly string[] = [
  "rain-window",
  "downpour",
  "shingle",
  "brook",
  "stove",
];
