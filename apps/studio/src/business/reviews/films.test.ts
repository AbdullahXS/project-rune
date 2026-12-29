import { createComposition, createLayer, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { filmsOf, reviewScale, subtitlesOf } from "./films.ts";

const captions = (burn: boolean, text: string, start = 1) => {
  const comp = createComposition({ duration: 10 });
  return createLayer(comp, "captions", {
    end: 10,
    props: { burn, cues: [{ start, end: start + 1, text }] },
  } as never);
};

describe("films for a review", () => {
  it("puts films that are only part of another last", () => {
    const part = createComposition({ name: "A part", duration: 3 });
    const whole = createComposition({ name: "Spot", duration: 12 });
    const layer = createLayer(whole, "comp", { props: { compId: part.id } } as never);
    whole.layers[layer.id] = layer;
    const doc = { compositions: { [part.id]: part, [whole.id]: whole } } as unknown as RuneDocument;
    expect(filmsOf(doc).map((f) => [f.name, f.seconds, f.inside])).toEqual([
      ["Spot", 12, false],
      ["A part", 3, true],
    ]);
  });

  it("gives the player only subtitles that are not in the picture already", () => {
    const comp = createComposition({ duration: 10 });
    for (const l of [captions(true, "in the picture"), captions(false, "Open house", 2)])
      comp.layers[l.id] = l;
    const vtt = subtitlesOf(comp);
    expect(vtt.startsWith("WEBVTT")).toBe(true);
    expect(vtt).toContain("Open house");
    expect(vtt).not.toContain("in the picture");
    expect(subtitlesOf(createComposition())).toBe("");
  });

  it("sends at most Full HD, and never larger than the film", () => {
    expect(reviewScale({ width: 3840, height: 2160 })).toBe(0.5);
    expect(reviewScale({ width: 1080, height: 1920 })).toBe(1);
    expect(reviewScale({ width: 640, height: 360 })).toBe(1);
  });
});
