import { describe, expect, it } from "vitest";
import { checkArrangement, type Frame, type Placed } from "../src/index.ts";

const frame: Frame = {
  width: 1000,
  height: 1000,
  safe: {
    text: { x: 50, y: 50, width: 900, height: 900 },
    logo: { x: 50, y: 50, width: 900, height: 900 },
  },
};
const at = (x: number, y: number, width = 200, height = 40) => ({ x, y, width, height });
const el = (id: string, kind: Placed["kind"], rect = at(100, 100), more: Partial<Placed> = {}) => ({
  id,
  kind,
  rects: [rect],
  ancestors: [],
  groups: [],
  loose: true,
  rotated: false,
  ...more,
});
const kinds = (elements: Placed[], on = frame) =>
  checkArrangement(elements, on).map((f) => `${f.kind}:${f.nodeIds.join("+")}`);

describe("overlap", () => {
  it("reports texts and logos that run into each other", () => {
    expect(kinds([el("a", "text"), el("b", "text", at(150, 120))])).toEqual(["overlap:a+b"]);
    expect(kinds([el("a", "text"), el("l", "logo", at(250, 100))])).toEqual(["overlap:a+l"]);
  });

  it("does not report neighbours that only touch", () => {
    expect(kinds([el("a", "text"), el("b", "text", at(100, 139))])).toEqual([]);
  });

  it("does not report text on a background", () => {
    expect(kinds([el("bg", "solid", at(0, 0, 1000, 1000)), el("a", "text")])).toEqual([]);
    expect(kinds([el("mark", "logo", at(100, 100, 800, 800)), el("a", "text")])).toEqual([]);
  });

  it("does not report a group layered on purpose, but does report a layout that collides", () => {
    const grouped = { groups: ["g"], ancestors: ["g"] };
    const members = [
      el("a", "text", at(100, 100), grouped),
      el("b", "text", at(110, 105), grouped),
    ];
    expect(kinds(members)).toEqual([]);
    expect(kinds(members.map((m) => ({ ...m, loose: false })))).toEqual(["overlap:a+b"]);
  });

  it("does not report an element and what holds it, or turned boxes", () => {
    expect(kinds([el("a", "text"), el("b", "text", at(100, 100), { ancestors: ["a"] })])).toEqual(
      [],
    );
    expect(kinds([el("a", "text", at(100, 100), { rotated: true }), el("b", "text")])).toEqual([]);
  });
});

describe("covered", () => {
  it("reports what lies on top of words, once", () => {
    const text = el("a", "text", at(100, 100), { coveredBy: ["p"] });
    expect(kinds([text, el("p", "solid", at(90, 90))])).toEqual(["covered:a+p"]);
  });

  it("leaves a group alone", () => {
    const text = el("a", "text", at(100, 100), { coveredBy: ["p"], groups: ["g"] });
    expect(kinds([text, el("p", "solid", at(90, 90), { groups: ["g"] })])).toEqual([]);
  });
});

describe("cut off and safe area", () => {
  it("reports words past the page, past a clipping box, or hidden by their own box", () => {
    expect(kinds([el("a", "text", at(900, 500))])).toEqual(["cut:a"]);
    expect(kinds([el("a", "text", at(100, 100), { clip: at(0, 0, 250, 500) })])).toEqual(["cut:a"]);
    expect(kinds([el("a", "text", at(100, 100), { truncated: true })])).toEqual(["cut:a"]);
  });

  it("reports text and logos too close to the edge of a chosen size", () => {
    expect(kinds([el("a", "text", at(10, 100)), el("l", "logo", at(700, 955, 100, 40))])).toEqual([
      "unsafe:a",
      "unsafe:l",
    ]);
  });

  it("has no safe area on a page without one, and none for pictures that bleed", () => {
    expect(kinds([el("a", "text", at(10, 100))], { width: 1000, height: 1000 })).toEqual([]);
    expect(kinds([el("p", "solid", at(-20, -20, 1040, 1040))])).toEqual([]);
  });
});
