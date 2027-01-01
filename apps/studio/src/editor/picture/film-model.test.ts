// @vitest-environment node
import type { Film } from "@rune/document";
import { expect, it } from "vitest";
import { newFilm, startsBy, withFilm } from "./film-model.ts";

const film: Film = { assetId: "a_tour00000001", autoplay: true, loop: true };

it("begins by itself and repeats when it is new", () => {
  expect(newFilm(film.assetId)).toEqual(film);
});

it("has sound and controls only when somebody starts it", () => {
  const pressed = withFilm(film, { starts: "pressed" });
  expect(pressed).toEqual({ assetId: film.assetId, loop: true, sound: true, controls: true });
  expect(startsBy(pressed)).toBe("pressed");
  // Browsers do not let a film with sound begin by itself.
  expect(withFilm(pressed, { starts: "itself" })).toEqual(film);
});

it("keeps the rest when one thing changes, and stores nothing that is off", () => {
  expect(withFilm(film, { loop: false })).toEqual({ assetId: film.assetId, autoplay: true });
  expect(withFilm(film, { controls: true })).toEqual({ ...film, controls: true });
  expect(withFilm(film, { assetId: "a_other0000001" })).toEqual({
    ...film,
    assetId: "a_other0000001",
  });
});
