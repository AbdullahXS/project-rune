import { describe, expect, it } from "vitest";
import { type Composition, createLayer, propertyUnit, validateDocument } from "../src/index.ts";
import { mustCommit } from "./helpers.ts";
import { betaProject, ID, op } from "./helpers-beta.ts";

/** Fields that came with sound in 0.5.0-beta.3. All are optional: a file without them is as before. */
const doc = betaProject();
const comp = Object.values(doc.compositions ?? {})[0] as Composition;
const film = (props: object) =>
  createLayer(comp, "video", { props: { assetId: ID.film, ...props } as never });
const adding = (props: object) =>
  mustCommit(doc, [op("layer.add", { compositionId: comp.id, layers: [film(props)] })]);

describe("where a sound is placed", () => {
  it("is kept, still or moving, and is not there unless somebody places it", () => {
    for (const pan of [
      { v: -1 },
      {
        v: 0,
        keys: [
          { t: 0, v: -1 },
          { t: 2, v: 1 },
        ],
      },
    ]) {
      const layer = Object.values(adding({ pan }).compositions?.[comp.id]?.layers ?? {}).at(-1);
      expect(layer?.props).toMatchObject({ pan });
    }
    expect(film({}).props).not.toHaveProperty("pan");
    expect(validateDocument(adding({ pan: { v: 0.5 } })).ok).toBe(true);
  });
  it("goes from all left to all right and no further", () => {
    for (const v of [-1.01, 1.01]) expect(() => adding({ pan: { v } })).toThrow();
  });
  it("counts in per cent in formulas, as people see it", () => {
    expect(propertyUnit("props.pan")).toBe(100);
  });
});
