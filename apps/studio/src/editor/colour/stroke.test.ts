import { type StyleProps, StylePropsSchema, type StyleSet } from "@rune/document";
import { describe, expect, it } from "vitest";
import type { StyleChange } from "../inspector/style-context.tsx";
import { editStroke, hasStroke, noStroke, readStroke, shared } from "./stroke.ts";

const change = (style: StyleSet, target: "base" | "mobile", c: StyleChange): StyleSet => {
  expect(StylePropsSchema.safeParse(c.set ?? {}).success).toBe(true);
  const next: Record<string, unknown> = { ...style[target], ...c.set };
  for (const k of c.unset ?? []) delete next[k];
  return { ...style, [target]: next as StyleProps };
};
const base = (style: StyleSet) => readStroke(style, "base", "desktop");
const mobile = (style: StyleSet) => readStroke(style, "mobile", "mobile");
const widths = (s: ReturnType<typeof base>) => s.sides.map((l) => l.width);

describe("stroke", () => {
  it("draws as soon as it has a width, and one side can differ", () => {
    let style: StyleSet = { base: {} };
    expect(hasStroke(base(style))).toBe(false);
    style = change(style, "base", editStroke(base(style), null, { width: 2 }, true));
    expect(style.base).toMatchObject({ borderWidth: 2, borderStyle: "solid" });
    style = change(style, "base", editStroke(base(style), "Bottom", { width: 6 }, true));
    expect(widths(base(style))).toEqual([2, 2, 6, 2]);
    expect(shared(base(style).sides, "width")).toBeUndefined();
    style = change(style, "base", editStroke(base(style), null, { width: 3 }, true));
    expect(widths(base(style))).toEqual([3, 3, 3, 3]);
  });

  it("moves between inside, centre and outside without losing its look", () => {
    let style: StyleSet = {
      base: { borderWidth: 4, borderStyle: "dashed", borderColor: "#112233" },
    };
    style = change(style, "base", editStroke(base(style), null, { place: "centre" }, true));
    expect(style.base).toEqual({
      outlineWidth: 4,
      outlineStyle: "dashed",
      outlineColor: "#112233",
      outlineOffset: -2,
    });
    expect(base(style).place).toBe("centre");
    style = change(style, "base", editStroke(base(style), null, { place: "outside" }, true));
    expect(base(style).place).toBe("outside");
    style = change(style, "base", editStroke(base(style), null, { place: "inside" }, true));
    expect(style.base).toEqual({ borderWidth: 4, borderStyle: "dashed", borderColor: "#112233" });
  });

  it("can be different or gone on a smaller screen", () => {
    let style: StyleSet = {
      base: { borderWidth: 1, borderStyle: "solid", borderBottomWidth: 9 },
    };
    expect(widths(mobile(style))).toEqual([1, 1, 9, 1]);
    // One width for all, set nearer, wins over a single side set further away.
    style = change(style, "mobile", editStroke(mobile(style), null, { width: 5 }, false));
    expect(widths(mobile(style))).toEqual([5, 5, 5, 5]);
    expect(widths(base(style))).toEqual([1, 1, 9, 1]);
    style = change(style, "mobile", noStroke(false));
    expect(hasStroke(mobile(style))).toBe(false);
    style = change(
      style,
      "mobile",
      editStroke(mobile(style), null, { place: "outside", width: 2 }, false),
    );
    expect(mobile(style).place).toBe("outside");
    expect(style.mobile?.borderWidth).toBe(0);
  });
});
