import {
  type AudioAsset,
  type Composition,
  commit,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import { describe, expect, it } from "vitest";
import { sample } from "../../composition/testing.ts";
import { clock, readLength } from "./length.ts";
import type { SoundRequest } from "./music.worker.ts";
import { fits, musicIn, originOf, putInFilm, requestOf } from "./use.ts";

const music = (seconds: number, seed = 7): SoundRequest => ({
  music: { character: "night-desk", seconds, seed, pace: -0.8, fullness: 0.4 },
});
const place: SoundRequest = { place: { place: "stove", seconds: 24, seed: 3, loop: true } };
const asset = (id: string, request: SoundRequest): AudioAsset => ({
  id,
  kind: "audio",
  name: "Night desk",
  origin: "generated",
  storage: {
    key: `local/${"a".repeat(64)}`,
    sha256: "a".repeat(64),
    bytes: 100,
    duration: 24,
    mime: "audio/wav",
  },
  from: originOf(request),
});
const apply = (doc: RuneDocument, ops: Operation[]) => {
  const made = commit(doc, ops, { actor: "user" });
  if (!made.ok) throw new Error(made.error.message);
  return made.doc;
};
const filmOf = (doc: RuneDocument, id: string) => doc.compositions?.[id] as Composition;

describe("music in a film", () => {
  it("can be made again from what is kept with the file", () => {
    expect(requestOf({ from: originOf(music(42.36)) })).toEqual(music(42.36));
    expect(requestOf({ from: originOf(place) })).toEqual(place);
    expect(requestOf({ from: { library: "mine", id: "x" } })).toBeNull();
    // What is stored may be damaged.
    expect(
      requestOf({ from: { library: "rune-music", id: "night-desk", version: "x 1e9" } }),
    ).toEqual({
      music: { character: "night-desk", seconds: 600, seed: 1, pace: 0, fullness: 1 },
    });
    expect(
      requestOf({ from: { library: "rune-places", id: "nowhere", version: "1 24" } }),
    ).toBeNull();
  });

  it("lies under the whole film, takes the place of the old one and is one step", () => {
    const { doc, compId } = sample();
    const first = putInFilm(doc, filmOf(doc, compId), asset("a_first000", music(4)));
    expect(first.replaced).toBe(false);
    const one = apply(doc, first.ops);
    const film = filmOf(one, compId);
    expect(film.layerOrder[0]).toBe(first.layerId);
    expect(film.layers[first.layerId]).toMatchObject({ type: "audio", start: 0, end: 4 });
    expect(musicIn(one, film)?.music.seed).toBe(7);
    expect(fits(4, film)).toBe(true);

    // The person moved and faded it; then the film grew.
    const later = apply(one, [
      {
        type: "layer.set",
        params: { compositionId: compId, layerId: first.layerId, path: "start", value: 3 },
      },
      {
        type: "layer.set",
        params: { compositionId: compId, layerId: first.layerId, path: "props.fadeOut", value: 1 },
      },
      { type: "composition.update", params: { compositionId: compId, set: { duration: 9 } } },
    ] as Operation[]);
    const second = putInFilm(later, filmOf(later, compId), asset("a_second00", music(9, 8)));
    expect(second.replaced).toBe(true);
    const two = apply(later, second.ops);
    expect(filmOf(two, compId).layerOrder).toHaveLength(3);
    expect(filmOf(two, compId).layers[first.layerId]).toMatchObject({
      start: 0,
      end: 9,
      props: { assetId: "a_second00", fadeOut: 1, offset: 0 },
    });
  });

  it("adds the sound of a place beside it, going round", () => {
    const { doc, compId } = sample();
    const one = apply(doc, putInFilm(doc, filmOf(doc, compId), asset("a_first000", music(4))).ops);
    const { ops, layerId, replaced } = putInFilm(
      one,
      filmOf(one, compId),
      asset("a_stove000", place),
    );
    expect(replaced).toBe(false);
    const two = apply(one, ops);
    expect(filmOf(two, compId).layers[layerId]).toMatchObject({ end: 4, props: { loop: true } });
    expect(musicIn(two, filmOf(two, compId))?.asset.id).toBe("a_first000");
  });

  it("reads and writes lengths", () => {
    expect(["45", "1:30", "0:07.5", "2,5", "0", "99:00"].map(readLength)).toEqual([
      45, 90, 7.5, 2.5, 2, 600,
    ]);
    expect(["", "a", "1:2:3", "-4"].map(readLength)).toEqual([null, null, null, null]);
    expect([5, 65.4, 600].map(clock)).toEqual(["0:05", "1:05", "10:00"]);
  });
});
