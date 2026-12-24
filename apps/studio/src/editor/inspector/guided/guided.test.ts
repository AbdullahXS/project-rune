import { createDocument, type RuneNode } from "@rune/document";
import { contrastRatio } from "@rune/presets";
import { describe, expect, it } from "vitest";
import { parseAny } from "../../colour/maths.ts";
import { groundsOf } from "../../colour/palettes.ts";
import { variation } from "./look-model.ts";
import { matchStep, resetOps, similarTo } from "./step-ops.ts";
import { belongs, stepShown, stepsFor } from "./steps.ts";

const doc = createDocument({ name: "Guided" });
const { dna } = doc;
const node = (id: string, base: object, more: object = {}) =>
  ({
    id,
    type: "button",
    parentId: "root",
    children: [],
    props: { label: id },
    style: { base },
    ...more,
  }) as unknown as RuneNode;

describe("steps", () => {
  it("offers only what every selected element can do", () => {
    expect(stepsFor(["image"], true)).toContain("picture");
    expect(stepsFor(["button", "image"], true)).toEqual([
      "look",
      "shape",
      "space",
      "movement",
      "phone",
    ]);
    expect(stepsFor(["button"], false)).not.toContain("phone");
  });
  it("comes back to the remembered step, else to the natural one", () => {
    const steps = stepsFor(["heading"], true);
    expect(stepShown(steps, "colour", "heading")).toBe("colour");
    expect(stepShown(steps, "picture", "heading")).toBe("words");
    expect(stepShown(stepsFor(["button"], true), null, "button")).toBe("look");
  });
});

describe("taking a step back and passing it on", () => {
  const before = node("a", { color: "#111111", borderRadius: 4 });
  const after = node("a", { color: "#222222", borderRadius: 9, borderWidth: 1 });
  it("resets only what belongs to the step", () => {
    expect(resetOps(after, before, "shape", "base")).toEqual([
      {
        type: "node.updateStyle",
        params: {
          nodeId: "a",
          target: "base",
          set: { borderRadius: 4 },
          unset: ["borderWidth"],
        },
      },
    ]);
    expect(resetOps(before, before, "shape", "base")).toEqual([]);
  });
  it("resets a phone version without touching the rest", () => {
    const phone = node(
      "a",
      {},
      { style: { base: { color: "#111111" }, mobile: { fontSize: 12 } } },
    );
    expect(resetOps(phone, before, "phone", "base")).toEqual([
      {
        type: "node.updateStyle",
        params: { nodeId: "a", target: "mobile", set: {}, unset: ["fontSize"] },
      },
    ]);
  });
  it("finds the others of the same kind, but none that is locked", () => {
    const nodes = {
      root: node("root", {}, { type: "root", children: ["a", "b", "c", "h"] }),
      a: node("a", {}),
      b: node("b", {}),
      c: node("c", {}, { locked: true }),
      h: node("h", {}, { type: "heading", props: { level: 1, text: "" } }),
    };
    const found = similarTo({ ...doc, nodes } as never, "root", nodes.a, ["a"]);
    expect(found.map((n) => n.id)).toEqual(["b"]);
    const frame = (id: string, children: string[]) =>
      node(id, {}, { type: "frame", props: {}, children });
    const groups = {
      root: node("root", {}, { type: "root", children: ["f", "g", "k"] }),
      f: frame("f", ["a"]),
      g: frame("g", ["b"]),
      k: frame("k", []),
      a: nodes.a,
      b: nodes.b,
    };
    const like = similarTo({ ...doc, nodes: groups } as never, "root", groups.f, ["f"]);
    expect(like.map((n) => n.id)).toEqual(["g"]);
    expect(matchStep(found[0]!, after, "colour", "base")).toHaveLength(1);
  });
  it("puts the text colour with colours and with words", () => {
    expect(belongs("colour", "color")).toBe(true);
    expect(belongs("words", "fontSize")).toBe(true);
    expect(belongs("space", "columnGap")).toBe(true);
    expect(belongs("arrangement", "gridTemplateColumns")).toBe(true);
  });
});

describe("a surprise", () => {
  const value = (v: unknown) =>
    dna.color[(v as { token: string }).token.slice("color.".length)]!.value;
  it("can always be read, whatever the seed", () => {
    for (let seed = 0; seed < 200; seed++) {
      const look = variation("button", dna, seed, { size: 16, letters: null, holds: false });
      expect(contrastRatio(value(look.color), value(look.backgroundColor))).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(variation("button", dna, seed, { size: 16, letters: null, holds: false })).toEqual(
        look,
      );
    }
  });
  it("keeps the words inside a container readable", () => {
    const letters = [parseAny("#101217")!];
    for (let seed = 0; seed < 60; seed++) {
      const look = variation("section", dna, seed, { size: 16, letters, holds: true });
      if (look.backgroundColor)
        expect(contrastRatio("#101217", value(look.backgroundColor))).toBeGreaterThanOrEqual(4.5);
      expect(look.color).toBeUndefined();
    }
  });
  it("marks grounds that cannot be read instead of hiding them", () => {
    const grounds = groundsOf(dna, [parseAny("#101217")!]);
    expect(grounds.some((g) => !g.readable)).toBe(true);
    expect(grounds.some((g) => g.readable)).toBe(true);
  });
});
