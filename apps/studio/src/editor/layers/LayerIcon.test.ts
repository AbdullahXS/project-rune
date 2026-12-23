import type { RuneNode, VisualDNA } from "@rune/document";
import { expect, it } from "vitest";
import { layerColour } from "./LayerIcon.tsx";

const dna = { color: { accent: { value: "#3d5afe" } } } as unknown as VisualDNA;
const node = (type: string, backgroundColor?: unknown) =>
  ({ type, style: { base: { backgroundColor } } }) as unknown as RuneNode;

it("shows the colour a container is filled with", () => {
  expect(layerColour(node("frame", { token: "color.accent" }), dna)).toBe("#3d5afe");
  expect(layerColour(node("section", "#fff"), dna)).toBe("#fff");
  expect(layerColour(node("frame", { token: "color.gone" }), dna)).toBeUndefined();
  expect(layerColour(node("frame", "transparent"), dna)).toBeUndefined();
  expect(layerColour(node("text", "#fff"), dna)).toBeUndefined();
});
