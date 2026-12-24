import { describe, expect, it } from "vitest";
import { columnStyle, columnsOf, readArrangements, usual } from "./arrangement.ts";
import { safeAreas } from "./safe-areas.ts";

describe("arrangement", () => {
  it("reads only what it knows from stored text", () => {
    expect(readArrangements("nonsense")).toEqual({ spaces: {}, names: null });
    expect(readArrangements("[1]")).toEqual({ spaces: {}, names: null });
    const { spaces, names } = readArrangements(
      JSON.stringify({
        names: "yes",
        spaces: { print: { side: { right: "left", left: "up" }, width: { left: 1e9 } }, ads: 3 },
      }),
    );
    expect(names).toBeNull();
    expect(spaces.ads).toEqual(usual());
    expect(spaces.print).toEqual({
      side: { left: "left", right: "left" },
      hidden: { left: false, right: false },
      width: { left: 480 },
    });
  });

  it("keeps the layers outside when both panels share a side", () => {
    const on = (left: "left" | "right", right: "left" | "right") =>
      columnsOf({ ...usual(), side: { left, right } });
    expect(on("left", "right")).toEqual(["left", "centre", "right"]);
    expect(on("right", "left")).toEqual(["right", "centre", "left"]);
    expect(on("left", "left")).toEqual(["left", "right", "centre"]);
    expect(on("right", "right")).toEqual(["centre", "right", "left"]);
  });

  it("puts the handle on the inner edge of each panel", () => {
    const both = columnStyle(
      { ...usual(), side: { left: "right", right: "right" } },
      { left: false, right: false },
    ) as Record<string, string>;
    expect(both["--reach-left"]).toBe("calc(var(--left) + var(--edge) - 4px)");
    expect(both["--reach-right"]).toBe("calc(var(--right) + var(--left) + var(--edge) - 4px)");
    const one = columnStyle(usual(), { left: true, right: false }) as Record<string, string>;
    expect(one["--columns"]).toBe("minmax(0, 1fr) var(--right)");
  });
});

describe("safe areas", () => {
  it("leaves room for the buttons of an upright film, and an even edge elsewhere", () => {
    expect(safeAreas(1080, 1920)[0]?.bottom).toBe(0.2);
    expect(safeAreas(1920, 1080).map((a) => a.label)).toEqual(["Action", "Titles"]);
    expect(safeAreas(1080, 1080)).toHaveLength(1);
  });
});
