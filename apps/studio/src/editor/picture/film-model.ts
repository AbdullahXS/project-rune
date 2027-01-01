/** How the film of a picture is played. */
import type { Film } from "@rune/document";

export type Starts = "itself" | "pressed";

export const newFilm = (assetId: string): Film => ({ assetId, autoplay: true, loop: true });

export const startsBy = (film: Film): Starts => (film.autoplay ? "itself" : "pressed");

/** Only what is on is stored. A film that begins by itself is silent: browsers allow no other. */
export function withFilm(
  film: Film,
  { starts = startsBy(film), ...change }: Partial<Film> & { starts?: Starts },
): Film {
  const { assetId, loop, controls } = { ...film, ...change };
  const kept = { assetId, ...(loop && { loop }) };
  if (starts === "pressed") return { ...kept, sound: true, controls: true };
  // Pressed films always have controls, so those say nothing about one that begins by itself.
  const wanted = startsBy(film) === "itself" ? controls : change.controls;
  return { ...kept, autoplay: true, ...(wanted && { controls: true }) };
}
