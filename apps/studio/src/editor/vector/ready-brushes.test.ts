import { VectorAssetSchema, type VectorNode } from "@rune/document";
import { brushParts } from "@rune/graphics";
import { describe, expect, it } from "vitest";
import { READY_BRUSHES, readyName } from "./ready-brushes.ts";

const line = (brush: VectorNode["brush"]): VectorNode => ({
  id: "v_line0001",
  type: "path",
  d: "M20 80C120 -20 220 180 380 60",
  fill: "none",
  stroke: "#123456",
  strokeWidth: 20,
  brush,
});

describe("ready brushes", () => {
  it("are at least 25, each with its own name", () => {
    expect(READY_BRUSHES.length).toBeGreaterThanOrEqual(25);
    expect(new Set(READY_BRUSHES.map((b) => b.name)).size).toBe(READY_BRUSHES.length);
  });

  it.each(READY_BRUSHES.map((b) => [b.name, b.brush] as const))(
    "%s can be stored and paints in the colour of the line",
    (_, brush) => {
      const node = line(brush);
      const asset = {
        id: "a_line0001",
        kind: "vector",
        name: "Line",
        viewBox: [0, 0, 400, 200],
        nodes: { [node.id]: node },
        rootIds: [node.id],
        origin: "generated",
      };
      expect(VectorAssetSchema.safeParse(asset).error).toBeUndefined();
      const parts = brushParts(node);
      expect(parts?.length).toBeGreaterThan(0);
      for (const part of parts ?? []) {
        expect(part.fill).toBeUndefined();
        expect(part.d).not.toMatch(/NaN|Infinity/);
      }
    },
  );

  it("know their names until they are changed", () => {
    const brush = READY_BRUSHES[0]!.brush;
    expect(readyName(brush)).toBe("Broad nib");
    expect(readyName({ ...brush, angle: 12 } as typeof brush)).toBeUndefined();
  });
});
