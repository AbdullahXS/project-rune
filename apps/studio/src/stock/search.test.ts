import { ICON_DATA } from "@rune/graphics/icon-data";
import { MORE_ICON_DATA } from "@rune/graphics/icons-more-data";
import { describe, expect, it } from "vitest";
import { createSearch, distance, stem } from "./search.ts";

const icons = [...ICON_DATA, ...MORE_ICON_DATA].map(([name, tags]) => ({ name, more: tags }));
const search = createSearch(icons, (i) => i);
/** What the panel did before: every word somewhere in the text, in the order of the list. */
const contains = (query: string) =>
  icons.filter((i) =>
    query
      .toLowerCase()
      .split(/\s+/)
      .every((w) => `${i.name} ${i.more}`.toLowerCase().includes(w)),
  );

/** What a person types, and an icon they would be content with. */
const HARD: [query: string, wanted: RegExp][] = [
  ["calender", /^calendar/],
  ["enevlope", /^mail|^envelope/],
  ["trahs", /^trash/],
  ["umbrela", /^umbrella/],
  ["bycicle", /cycling/],
  ["magnifing", /search|zoom/],
  ["settigns", /^settings|^cog/],
  ["telefone", /^phone|^smartphone/],
  ["headphnes", /^headphones/],
  ["microfone", /^mic/],
  ["dowload", /download/],
  ["anhcor", /^anchor/],
  ["flowers", /^flower/],
  ["trees", /^tree/],
  ["batteries", /^battery/],
  ["garbage bin", /^trash/],
  ["xmas", /^tree|^gift|^snow|^bell/],
  ["colour", /palette|paint|droplet|swatch|pipette/],
  ["padlock", /^lock/],
  ["couch", /^sofa|^armchair/],
  ["heart", /^heart$/],
  ["star", /^star$/],
  ["home", /^house$|^home$/],
  ["mail", /^mail$/],
  ["cloud", /^cloud$/],
];

const share = (find: (q: string) => { name: string }[], first: number) =>
  HARD.filter(([query, wanted]) =>
    find(query)
      .slice(0, first)
      .some((i) => wanted.test(i.name)),
  ).length / HARD.length;

describe("offline search", () => {
  it("finds what was meant among the built-in icons, where 'contains' does not", () => {
    const missed = HARD.filter(
      ([q, wanted]) =>
        !search(q)
          .slice(0, 10)
          .some((i) => wanted.test(i.name)),
    );
    expect(missed.map(([q]) => q)).toEqual([]);
    const report = {
      first10: [share(search, 10), share(contains, 10)],
      first1: [share(search, 1), share(contains, 1)],
    };
    console.info("found by [index, contains]:", JSON.stringify(report));
    expect(report.first1[0]).toBeGreaterThanOrEqual(0.8);
    expect(report.first10[0]! - report.first10[1]!).toBeGreaterThan(0.3);
  });

  it("loses nothing that 'contains' finds, and puts the exact name first", () => {
    // One or two letters within a word mean nothing: "pi" is not in "spirit".
    const long = icons.filter((i) => i.name.split("-").every((w) => w.length > 2));
    for (const { name } of long.filter((_, n) => n % 30 === 0)) {
      const found = new Set(search(name).map((i) => i.name));
      for (const i of contains(name)) expect(found, `${name}: ${i.name}`).toContain(i.name);
      expect(search(name)[0]?.name, name).toBe(name);
    }
  });

  it("keeps the order without words, and finds nothing for nonsense", () => {
    expect(search("  ")).toEqual(icons);
    expect(search("qqxxzzvv")).toEqual([]);
  });

  it("prefers items with every word, else those with most", () => {
    const things = [
      { name: "Red brick" },
      { name: "Red leather" },
      { name: "Brown leather", more: "sofa" },
    ];
    const find = createSearch(things, (t) => t);
    expect(find("red leather").map((t) => t.name)).toEqual(["Red leather"]);
    expect(find("green leather").map((t) => t.name)).toEqual(["Red leather", "Brown leather"]);
  });

  it("counts letters and joins plurals", () => {
    expect(distance("anhcor", "anchor", 2)).toBe(1);
    expect(distance("abc", "xyz", 1)).toBe(2);
    expect(["berries", "boxes", "leaves", "glass", "chorus", "flowers"].map(stem)).toEqual([
      "berry",
      "box",
      "leave",
      "glass",
      "chorus",
      "flower",
    ]);
  });
});
