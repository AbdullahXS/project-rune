import { describe, expect, it } from "vitest";
import { forEachTokenRef, StylePropsSchema } from "../src/index.ts";
import { failCode, fixture, insert, mustCommit } from "./helpers.ts";

const ok = (v: unknown) => StylePropsSchema.safeParse(v).success;

const VALID: Record<string, unknown>[] = [
  { overflowWrap: "anywhere", wordBreak: "keep-all", whiteSpace: "pre-wrap", textWrap: "balance" },
  { listStyleType: "decimal", listStylePosition: "inside" },
  {
    gridTemplateColumns: [
      { fr: 1 },
      240,
      "20%",
      "auto",
      { min: 120, max: { fr: 2 } },
      { min: "10rem", max: "50%" },
    ],
  },
  { order: -99, alignContent: "space-evenly", justifyItems: "end", justifySelf: "auto" },
  {
    borderTopWidth: 2,
    borderRightWidth: 0,
    borderBottomWidth: 64,
    borderLeftWidth: 1,
    borderTopStyle: "dashed",
    borderLeftStyle: "none",
    borderTopColor: { token: "color.accent" },
    borderBottomColor: "#fff",
    borderRightColor: "transparent",
    borderTopLeftRadius: { token: "radius.md" },
    borderTopRightRadius: 8,
    borderBottomRightRadius: "50%",
    borderBottomLeftRadius: "1rem",
  },
  {
    transition: [
      {
        property: "opacity",
        duration: { token: "duration.fast" },
        easing: { token: "easing.out" },
      },
      { property: "background-color", duration: 200, easing: "ease-in-out", delay: 50 },
    ],
    transform: { translateX: 10, translateY: "-50%", scale: 1.5, rotate: -90 },
  },
];

const HOSTILE = ["a;b", "}", "url(x)", "expression(1)", "javascript:alert(1)", "red;}body{"];

describe("new style props: valid values", () => {
  it.each(VALID.map((v, i) => [i, v] as const))("accepts group %i", (_i, v) => {
    expect(StylePropsSchema.parse(v)).toEqual(v);
  });
});

describe("new style props: invalid values", () => {
  const bad: [string, unknown][] = [
    ["overflowWrap", "wrap"],
    ["wordBreak", "break-word"],
    ["whiteSpace", "pre"],
    ["textWrap", "nowrap"],
    ["listStyleType", "square2"],
    ["listStylePosition", "middle"],
    ["gridTemplateColumns", []],
    ["gridTemplateColumns", Array.from({ length: 13 }, () => ({ fr: 1 }))],
    ["gridTemplateColumns", [{ fr: 0 }]],
    ["gridTemplateColumns", [{ fr: 1, extra: 1 }]],
    ["gridTemplateColumns", [-5]],
    ["gridTemplateColumns", [{ min: 10 }]],
    ["gridTemplateColumns", [{ min: { fr: 1 }, max: 10 }]],
    ["order", 100],
    ["order", 1.5],
    ["alignContent", "start"],
    ["justifyItems", "flex-start"],
    ["justifySelf", "left"],
    ["borderTopWidth", -1],
    ["borderLeftWidth", 65],
    ["borderTopStyle", "double"],
    ["borderRightColor", { token: "space.sm" }],
    ["borderBottomColor", "red"],
    ["borderTopLeftRadius", { token: "color.accent" }],
    ["borderBottomRightRadius", -1],
    ["transition", []],
    [
      "transition",
      Array.from({ length: 9 }, () => ({ property: "opacity", duration: 1, easing: "ease" })),
    ],
    ["transition", [{ property: "width", duration: 1, easing: "ease" }]],
    ["transition", [{ property: "opacity", duration: 1 }]],
    ["transition", [{ property: "opacity", duration: -1, easing: "ease" }]],
    ["transition", [{ property: "opacity", duration: 1, easing: "cubic-bezier(0,0,0,0)" }]],
    ["transform", { scale: 0.05 }],
    ["transform", { scale: 5 }],
    ["transform", { rotate: 361 }],
    ["transform", { translateX: "auto" }],
    ["transform", { skewX: 1 }],
  ];
  it.each(bad)("rejects %s = %j", (key, value) => {
    expect(ok({ [key]: value })).toBe(false);
  });

  it("rejects hostile strings in every string-bearing new prop", () => {
    const stringProps = [
      "overflowWrap",
      "wordBreak",
      "whiteSpace",
      "textWrap",
      "listStyleType",
      "listStylePosition",
      "alignContent",
      "justifyItems",
      "justifySelf",
      "borderTopStyle",
      "borderTopColor",
      "borderTopLeftRadius",
    ];
    for (const key of stringProps)
      for (const h of HOSTILE) expect(ok({ [key]: h }), `${key}=${h}`).toBe(false);
    for (const h of HOSTILE) {
      expect(ok({ gridTemplateColumns: [h] })).toBe(false);
      expect(ok({ gridTemplateColumns: [{ min: h, max: 1 }] })).toBe(false);
      expect(ok({ transform: { translateX: h } })).toBe(false);
      expect(ok({ transition: [{ property: h, duration: 1, easing: "ease" }] })).toBe(false);
      expect(ok({ transition: [{ property: "opacity", duration: 1, easing: h }] })).toBe(false);
    }
  });
});

describe("tokens in new props", () => {
  const rich = () => {
    const { doc, rootId } = fixture();
    return mustCommit(doc, [
      {
        type: "token.upsert",
        params: { group: "color", key: "brand", value: { value: "#ff00aa" } },
      },
      { type: "token.upsert", params: { group: "radius", key: "pill", value: 999 } },
      insert(rootId, {
        id: "n_sec0000001",
        type: "section",
        style: {
          base: {
            borderTopColor: { token: "color.surface" },
            borderTopLeftRadius: { token: "radius.md" },
            transition: [
              {
                property: "opacity",
                duration: { token: "duration.fast" },
                easing: { token: "easing.out" },
              },
            ],
          },
        },
      }),
    ]);
  };
  const refs = (doc: ReturnType<typeof rich>) => {
    const out: string[] = [];
    forEachTokenRef(doc, (r) => out.push(r.token));
    return out;
  };

  it("forEachTokenRef visits refs inside new props, including transition arrays", () => {
    const r = refs(rich());
    for (const t of ["color.surface", "radius.md", "duration.fast", "easing.out"])
      expect(r).toContain(t);
  });
  it("integrity rejects unresolved tokens in new props", () => {
    const { doc, rootId } = fixture();
    expect(
      failCode(doc, [
        insert(rootId, {
          type: "section",
          style: { base: { borderTopColor: { token: "color.nope" } } },
        }),
      ]),
    ).toBeTruthy();
    expect(
      failCode(doc, [
        insert(rootId, {
          type: "section",
          style: {
            base: {
              transition: [
                { property: "opacity", duration: { token: "duration.nope" }, easing: "ease" },
              ],
            },
          },
        }),
      ]),
    ).toBeTruthy();
  });
  it("token.delete is IN_USE and reassignTo rewrites new props", () => {
    const doc = rich();
    expect(failCode(doc, [{ type: "token.delete", params: { path: "radius.md" } }])).toBe("IN_USE");
    const next = mustCommit(doc, [
      { type: "token.delete", params: { path: "radius.md", reassignTo: "radius.pill" } },
      { type: "token.delete", params: { path: "color.surface", reassignTo: "color.brand" } },
      { type: "token.delete", params: { path: "duration.fast", reassignTo: "duration.slow" } },
      { type: "token.delete", params: { path: "easing.out", reassignTo: "easing.standard" } },
    ]);
    const base = next.nodes.n_sec0000001?.style.base;
    expect(base?.borderTopLeftRadius).toEqual({ token: "radius.pill" });
    expect(base?.borderTopColor).toEqual({ token: "color.brand" });
    expect(base?.transition).toEqual([
      {
        property: "opacity",
        duration: { token: "duration.slow" },
        easing: { token: "easing.standard" },
      },
    ]);
  });
});

describe("frame landmark tags", () => {
  it("accepts nav and aside on frames", () => {
    const { doc, rootId } = fixture();
    const sec = insert(rootId, { id: "n_sec0000001", type: "section" });
    const next = mustCommit(doc, [
      sec,
      insert("n_sec0000001", { id: "n_nav0000001", type: "frame", props: { tag: "nav" } }),
      insert("n_sec0000001", { id: "n_asd0000001", type: "frame", props: { tag: "aside" } }),
    ]);
    expect(next.nodes.n_nav0000001?.props).toEqual({ tag: "nav" });
  });
});
