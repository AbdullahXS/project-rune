import type { RuneNode, StyleSet } from "@rune/document";
import { StyleSetSchema } from "@rune/document";
import { describe, expect, it } from "vitest";
import { compileNodeParts, compileStyleProps } from "../src/index.ts";

const node = (style: StyleSet) =>
  ({
    id: "n_abcdef",
    type: "button",
    parentId: null,
    children: [],
    props: { label: "Go" },
    style,
  }) as unknown as RuneNode;

describe("element states", () => {
  it("writes each state in the order it wins", () => {
    const style = {
      base: {},
      hover: { opacity: 0.9 },
      focus: { boxShadow: [{ x: 0, y: 0, blur: 0, spread: 3, color: "#3d5afe" }] },
      pressed: { opacity: 0.8 },
      disabled: { opacity: 0.4 },
    } as StyleSet;
    expect(StyleSetSchema.safeParse(style).success).toBe(true);
    const css = compileNodeParts(node(style), {}).hover ?? "";
    const at = [":hover", ":focus-visible", ":active", "}\n.r-n_abcdef:is(:disabled"].map((s) =>
      css.indexOf(s),
    );
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // Hover and pressed stop once the element is disabled, and the ring survives high contrast.
    expect(css).toContain(':hover:not(:disabled,[aria-disabled="true"]){opacity:0.9;}');
    expect(css).toContain("outline:2px solid transparent");
  });

  it("keeps the hover rule older projects had", () => {
    expect(compileNodeParts(node({ base: {}, hover: { opacity: 0.5 } }), {}).hover).toBe(
      ".r-n_abcdef:hover{opacity:0.5;}",
    );
  });

  it("takes a curve of its own, and refuses anything else", () => {
    const transition = [{ property: "opacity", duration: 200, easing: [0.2, 0, 0, 1.4] }];
    const parsed = StyleSetSchema.parse({ base: { transition } });
    expect(compileStyleProps(parsed.base)).toEqual([
      "transition:opacity 200ms cubic-bezier(0.2, 0, 0, 1.4)",
    ]);
    const bad = [{ property: "opacity", duration: 200, easing: [2, 0, 0, 1] }];
    expect(StyleSetSchema.safeParse({ base: { transition: bad } }).success).toBe(false);
  });
});

describe("pins, flips and grid rows", () => {
  const box = { position: "absolute", left: 300, top: 40, width: 80, height: 20 } as const;
  const pin = (x: string, y?: string) =>
    compileStyleProps({
      ...box,
      pin: { x, y, parentWidth: 400, parentHeight: 200 },
    } as never).slice(5);

  it("turns measured pixels into rules that follow the parent", () => {
    expect(pin("start", "start")).toEqual([]);
    expect(pin("end")).toEqual(["left:calc(100% - 100px)"]);
    expect(pin("center")).toEqual(["left:calc(50% + 100px)"]);
    expect(pin("both", "end")).toEqual([
      "left:300px",
      "width:calc(100% - 320px)",
      "top:calc(100% - 160px)",
    ]);
    expect(pin("scale")).toEqual(["left:75%", "width:20%"]);
  });

  it("mirrors without losing the scale, and lays out rows", () => {
    expect(compileStyleProps({ transform: { flipX: true, scale: 2, rotate: 10 } })).toEqual([
      "transform:scale(-2, 2) rotate(10deg)",
    ]);
    expect(compileStyleProps({ gridTemplateRows: [{ fr: 1 }, 80], gridRowSpan: 2 })).toEqual([
      "grid-template-rows:1fr 80px",
      "grid-row:span 2",
    ]);
  });
});
