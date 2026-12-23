import { describe, expect, it } from "vitest";
import { forEachTokenRef, parseTokenPath, resolveToken } from "../src/index.ts";
import { failCode, fixture, insert, mustCommit } from "./helpers.ts";

const vector = {
  id: "a_vec00000001",
  kind: "vector",
  name: "v",
  viewBox: [0, 0, 10, 10],
  origin: "drawn",
  rootIds: ["v_aaaaaa0001"],
  nodes: {
    v_aaaaaa0001: {
      id: "v_aaaaaa0001",
      type: "rect",
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      fill: { token: "color.surface" },
      stroke: { token: "color.surface" },
    },
  },
};

function rich() {
  const { doc, rootId } = fixture();
  return mustCommit(doc, [
    { type: "token.upsert", params: { group: "color", key: "brand", value: { value: "#ff00aa" } } },
    {
      type: "token.upsert",
      params: { group: "color", key: "brand2", value: { value: "#00ffaa" } },
    },
    { type: "asset.add", params: { asset: vector } },
    insert(rootId, {
      id: "n_sec0000001",
      type: "section",
      style: {
        base: {
          backgroundColor: { token: "color.surface" },
          color: { token: "color.surface" },
          backgroundGradient: {
            type: "linear",
            stops: [
              { color: { token: "color.surface" }, at: 0 },
              { color: "#fff", at: 100 },
            ],
          },
        },
        tablet: { borderColor: { token: "color.surface" } },
        mobile: { backgroundColor: { token: "color.surface" } },
        hover: { color: { token: "color.surface" } },
      },
      motion: { entrance: { preset: "fade", duration: { token: "duration.fast" } } },
    }),
    {
      type: "dna.update",
      params: {
        illustration: { palette: [{ token: "color.surface" }, { token: "color.accent" }] },
      },
    },
  ]);
}

const count = (doc: ReturnType<typeof rich>, path: string) => {
  let n = 0;
  forEachTokenRef(doc, (r) => {
    if (r.token === path) n++;
  });
  return n;
};

describe("token.delete", () => {
  it("refuses when referenced (IN_USE)", () => {
    const doc = rich();
    expect(failCode(doc, [{ type: "token.delete", params: { path: "color.surface" } }])).toBe(
      "IN_USE",
    );
    expect(failCode(doc, [{ type: "token.delete", params: { path: "duration.fast" } }])).toBe(
      "IN_USE",
    );
    expect(failCode(doc, [{ type: "token.delete", params: { path: "font.display" } }])).toBe(
      "IN_USE",
    ); // text tokens use it
    expect(failCode(doc, [{ type: "token.delete", params: { path: "color.accent" } }])).toBe(
      "IN_USE",
    ); // palette
  });
  it("reassignTo rewrites every reference, including text tokens' font key", () => {
    const doc = rich();
    const total = count(doc, "color.surface");
    expect(total).toBeGreaterThanOrEqual(9);
    const next = mustCommit(doc, [
      { type: "token.delete", params: { path: "color.surface", reassignTo: "color.brand" } },
    ]);
    expect(count(next, "color.surface")).toBe(0);
    expect(count(next, "color.brand")).toBe(total);
    expect(next.dna.color.surface).toBeUndefined();
    const f = mustCommit(doc, [
      { type: "token.delete", params: { path: "font.display", reassignTo: "font.body" } },
    ]);
    expect(f.dna.font.display).toBeUndefined();
    expect(f.dna.text.h1?.font).toBe("body");
    expect(Object.values(f.dna.text).every((t) => t.font in f.dna.font)).toBe(true);
    const d = mustCommit(doc, [
      { type: "token.delete", params: { path: "duration.fast", reassignTo: "duration.slow" } },
    ]);
    expect(d.nodes.n_sec0000001?.motion?.entrance?.duration).toEqual({ token: "duration.slow" });
  });
  it("failure codes", () => {
    const doc = rich();
    expect(failCode(doc, [{ type: "token.delete", params: { path: "color.nope" } }])).toBe(
      "NOT_FOUND",
    );
    expect(failCode(doc, [{ type: "token.delete", params: { path: "nope.x" } }])).toBe(
      "INVALID_PARAMS",
    );
    expect(
      failCode(doc, [
        { type: "token.delete", params: { path: "color.brand", reassignTo: "space.md" } },
      ]),
    ).toBe("INVALID_TARGET");
    expect(
      failCode(doc, [
        { type: "token.delete", params: { path: "color.brand", reassignTo: "color.brand" } },
      ]),
    ).toBe("INVALID_TARGET");
    expect(
      failCode(doc, [
        { type: "token.delete", params: { path: "color.brand", reassignTo: "color.ghost" } },
      ]),
    ).toBe("NOT_FOUND");
    mustCommit(doc, [{ type: "token.delete", params: { path: "color.brand" } }]);
  });
});

describe("token.upsert", () => {
  it("validates per-group values and text->font link", () => {
    const { doc } = fixture();
    expect(
      failCode(doc, [
        { type: "token.upsert", params: { group: "color", key: "x", value: { value: "red" } } },
      ]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [
        { type: "token.upsert", params: { group: "space", key: "x", value: "12px" } },
      ]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [{ type: "token.upsert", params: { group: "space", key: "1bad", value: 3 } }]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [{ type: "token.upsert", params: { group: "nope", key: "x", value: 3 } }]),
    ).toBe("INVALID_PARAMS");
    expect(
      failCode(doc, [
        {
          type: "token.upsert",
          params: {
            group: "text",
            key: "t",
            value: { font: "ghost", size: 12, lineHeight: 1, weight: 400 },
          },
        },
      ]),
    ).toBe("INVALID_TARGET");
    expect(
      failCode(doc, [
        {
          type: "token.upsert",
          params: {
            group: "font",
            key: "f",
            value: { family: "x; } body{", source: "google", weights: [400], fallback: "serif" },
          },
        },
      ]),
    ).toBe("INVALID_PARAMS");
    const d = mustCommit(doc, [
      {
        type: "token.upsert",
        params: { group: "color", key: "constructor", value: { value: "#fff" } },
      },
    ]);
    expect(resolveToken(d.dna, "color.constructor")).toBeDefined();
    expect(resolveToken(d.dna, "color.toString")).toBeUndefined();
    expect(resolveToken(d.dna, "color.__proto__")).toBeUndefined();
    expect(parseTokenPath("color.")).toBeNull();
  });
  it("replacing a token keeps references valid", () => {
    const doc = rich();
    mustCommit(doc, [
      {
        type: "token.upsert",
        params: { group: "color", key: "surface", value: { value: "#000000" } },
      },
    ]);
  });
});

describe("vector gradients", () => {
  it("counts colour tokens inside stops as uses", () => {
    const { doc } = fixture();
    const shape = {
      id: "v_shape001",
      type: "rect" as const,
      x: 0,
      y: 0,
      width: 5,
      height: 5,
      fillGradient: {
        type: "linear" as const,
        stops: [
          { color: { token: "color.accent" }, at: 0 },
          { color: "#000000", at: 100 },
        ],
      },
    };
    const next = mustCommit(doc, [
      {
        type: "asset.add",
        params: {
          asset: {
            id: "a_vector01",
            kind: "vector",
            name: "V",
            viewBox: [0, 0, 10, 10],
            nodes: { [shape.id]: shape },
            rootIds: [shape.id],
            origin: "drawn",
          },
        },
      },
    ]);
    const uses: string[] = [];
    forEachTokenRef(next, (ref, where) => {
      if (where.kind === "vector") uses.push(ref.token);
    });
    expect(uses).toEqual(["color.accent"]);
  });
});
