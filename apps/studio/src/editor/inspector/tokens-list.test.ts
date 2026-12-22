import { createDocument, sequentialIds } from "@rune/document";
import { describe, expect, it } from "vitest";
import { listTokens, tokenName } from "./tokens-list.ts";

const dna = createDocument({ name: "T", ids: sequentialIds() }).dna;

describe("listTokens", () => {
  it("lists colours with swatches", () => {
    const c = listTokens(dna, "color");
    expect(c.map((t) => t.key)).toContain("accent");
    expect(c.find((t) => t.key === "accent")).toMatchObject({
      path: "color.accent",
      swatch: "#3D5AFE",
    });
  });
  it("sorts space and radius scales by value", () => {
    expect(
      listTokens(dna, "space")
        .map((t) => t.key)
        .slice(0, 3),
    ).toEqual(["xs", "sm", "md"]);
    expect(listTokens(dna, "radius").map((t) => t.key)[0]).toBe("none");
    expect(listTokens(dna, "radius").at(-1)?.key).toBe("full");
  });
  it("lists text, font and shadow groups", () => {
    expect(listTokens(dna, "text").map((t) => t.path)).toContain("text.h1");
    expect(listTokens(dna, "font").map((t) => t.key)).toEqual(["display", "body", "mono"]);
    expect(listTokens(dna, "shadow").map((t) => t.key)).toEqual(["sm", "md", "lg"]);
  });
  it("tokenName shows the key, not the path", () => {
    expect(tokenName({ token: "space.md" })).toBe("md");
    expect(tokenName(16)).toBeUndefined();
  });
});
