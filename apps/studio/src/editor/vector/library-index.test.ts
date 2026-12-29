import { SHAPES } from "@rune/graphics";
import { SOLID_ICON_DATA } from "@rune/graphics/icons-solid-data";
import { describe, expect, it } from "vitest";
import { CATEGORIES, findShapes, findSolid, SHAPE_GROUPS, solidGroup } from "./library-index.ts";

describe("the library", () => {
  it("shows every shape in one group, and only once", () => {
    const shown = SHAPE_GROUPS.flatMap(([, ids]) => ids);
    expect(new Set(shown).size).toBe(shown.length);
    // A rounded rectangle is a rectangle with a corner radius.
    expect(shown.concat("rounded-rect").sort()).toEqual(SHAPES.map((s) => s.id).sort());
  });

  it("finds shapes by what people call them", () => {
    expect(findShapes("coupon")[0]?.id).toBe("ticket");
    expect(findShapes("lightning")[0]?.id).toBe("bolt");
    expect(findShapes("location").map((s) => s.id)).toContain("pin");
  });

  it("finds solid icons by name, by keyword and by another word for it", () => {
    const first = (q: string) => findSolid(SOLID_ICON_DATA, q)[0]?.[0];
    expect(first("heart")).toBe("heart");
    expect(findSolid(SOLID_ICON_DATA, "basket").map((s) => s[0])).toContain("shopping-cart");
    expect(findSolid(SOLID_ICON_DATA, "zzzz")).toEqual([]);
    expect(findSolid(SOLID_ICON_DATA, "")).toHaveLength(SOLID_ICON_DATA.length);
  });

  it("puts solid icons into the same categories as the outlines", () => {
    const groups = new Map<string, number>();
    for (const icon of SOLID_ICON_DATA) {
      const group = solidGroup(icon);
      groups.set(group, (groups.get(group) ?? 0) + 1);
    }
    for (const name of CATEGORIES.slice(2)) expect(groups.get(name), name).toBeGreaterThan(12);
  });
});
