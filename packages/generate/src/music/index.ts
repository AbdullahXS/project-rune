/** Music that is written and played on this device, to the length of the film. */
import { CHARACTERS } from "./characters.ts";
import { play } from "./mix.ts";
import { type Character, compose, type MusicRequest, PART_NAMES, type Score } from "./score.ts";

export type { MusicRequest, Part, Score } from "./score.ts";
export { RATE as MUSIC_RATE } from "./voices.ts";
export const MUSIC: readonly Character[] = CHARACTERS;
export type MusicCharacter = Character;
export { PART_NAMES as MUSIC_PARTS };
export const musicCharacter = (id: string) => CHARACTERS.find((c) => c.id === id);
/** The shortest and the longest piece, in seconds. */
export const MUSIC_SECONDS = { min: 2, max: 600 } as const;

/** What is stored or typed may be anything: the numbers are put in order first. */
export function musicRequest(raw: Partial<MusicRequest>): MusicRequest {
  const within = (v: unknown, min: number, max: number, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  return {
    character: musicCharacter(String(raw.character))?.id ?? (CHARACTERS[0] as Character).id,
    seconds: within(raw.seconds, MUSIC_SECONDS.min, MUSIC_SECONDS.max, 30),
    seed: Math.floor(within(raw.seed, 0, 0xffffffff, 1)),
    pace: within(raw.pace, -1, 1, 0),
    fullness: within(raw.fullness, 0, 1, 1),
  };
}
/** The notes of a piece and where its parts begin, without the sound. */
export function musicScore(raw: Partial<MusicRequest>): Score {
  const request = musicRequest(raw);
  return compose(musicCharacter(request.character) as Character, request);
}
/** Yields the share that is done, so that it can be stopped; returns a WAV file. */
export const playMusic = (raw: Partial<MusicRequest>): ReturnType<typeof play> =>
  play(musicScore(raw));
export {
  MOODS,
  type Mood,
  OFFERED_PIECES,
  OFFERED_PLACES,
  PIECES,
  type Piece,
} from "./pieces.ts";
export {
  PLACES,
  type Place,
  type PlaceRequest,
  place as musicPlace,
  placeRequest,
  playPlace,
} from "./places.ts";
