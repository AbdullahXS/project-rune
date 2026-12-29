import { describe, expect, it } from "vitest";
import { type Choice, formatGroups, jobOfSource, jobsOf, recipeOf } from "./formats.ts";

const choice = (set: Partial<Choice>): Choice => ({
  format: "png",
  pageIds: ["a", "b"],
  scales: [1, 2],
  filmIds: ["f"],
  ...set,
});

describe("the files of a delivery", () => {
  it("are one for each page and size, one for all pages, or one for each film", () => {
    expect(jobsOf(choice({})).map((j) => [j.pageIds, j.scale])).toEqual([
      [["a"], 1],
      [["a"], 2],
      [["b"], 1],
      [["b"], 2],
    ]);
    expect(jobsOf(choice({ format: "svg" }))).toHaveLength(2);
    expect(jobsOf(choice({ format: "pptx" })).map((j) => j.pageIds)).toEqual([["a", "b"]]);
    expect(jobsOf(choice({ format: "pptx", pageIds: [] }))).toEqual([]);
    expect(jobsOf(choice({ format: "rune" }))).toHaveLength(1);
    expect(jobsOf(choice({ format: "film", filmIds: ["f", "g"] })).map((j) => j.filmId)).toEqual([
      "f",
      "g",
    ]);
  });

  it("can be made again from what was kept", () => {
    for (const format of ["png", "pdf", "rune", "film"] as const)
      for (const job of jobsOf(choice({ format }))) {
        const kept = recipeOf(job);
        expect(jobOfSource({ ...kept, scale: kept.scale ?? 1 })).toEqual(job);
      }
  });

  it("offer films only where there are any", () => {
    const groups = (films: boolean) => formatGroups(films).map((g) => g.label);
    expect(groups(true)).toContain("Film");
    expect(groups(false)).not.toContain("Film");
  });
});
