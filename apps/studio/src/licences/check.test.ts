import { type Asset, createDocument, type RuneDocument } from "@rune/document";
import { describe, expect, it } from "vitest";
import { dayOf, licenceFindings } from "./check.ts";

const asset = (id: string, more: Partial<Asset>) =>
  ({ id, kind: "image", name: id, origin: "upload", ...more }) as unknown as Asset;
const docWith = (...assets: Asset[]): RuneDocument => ({
  ...createDocument({ name: "x" }),
  assets: Object.fromEntries(assets.map((a) => [a.id, a])),
});
const today = "2026-12-29";
const find = (...assets: Asset[]) =>
  licenceFindings(docWith(...assets), today).map(({ assetId, kind }) => [assetId, kind]);

describe("licences", () => {
  it("are fine when they are known and last", () => {
    expect(
      find(
        asset("a", { credit: { license: "CC0" } }),
        asset("b", { credit: { license: "Bought", until: "2027-06-30" } }),
        asset("c", { origin: "generated" }),
      ),
    ).toEqual([]);
  });
  it("allow the last day itself, and end after it", () => {
    const until = (day: string) => asset("a", { credit: { license: "Bought", until: day } });
    expect(find(until("2026-12-28"))).toEqual([["a", "ended"]]);
    expect(find(until("2026-12-29"))).toEqual([["a", "ending"]]);
    expect(find(until("2027-01-28"))).toEqual([["a", "ending"]]);
    expect(find(until("2027-01-29"))).toEqual([]);
  });
  it("lists what has ended first, then what nobody knows", () => {
    expect(
      find(
        asset("a", {}),
        asset("b", { credit: { author: "Ada", license: " " } }),
        asset("c", { credit: { until: "2026-01-01" } }),
      ),
    ).toEqual([
      ["c", "ended"],
      ["a", "unknown"],
      ["b", "unknown"],
    ]);
  });
  it("are unknown where an address did not say, and need none for own drawings", () => {
    expect(
      find(
        asset("a", { credit: { license: "Licence unknown" } }),
        asset("b", { kind: "vector", origin: "drawn" } as Partial<Asset>),
        asset("c", { kind: "vector", origin: "imported" } as Partial<Asset>),
      ),
    ).toEqual([
      ["a", "unknown"],
      ["c", "unknown"],
    ]);
  });
  it("names an adjusted picture once, and no mask", () => {
    const edit = { source: "a", adjust: { mask: { asset: "m" } } };
    const copy = asset("b", { edit } as unknown as Partial<Asset>);
    expect(find(asset("a", {}), copy, asset("m", {}))).toEqual([["a", "unknown"]]);
    // Without its original it has to speak for itself.
    expect(find(copy)).toEqual([["b", "unknown"]]);
  });
  it("counts the day where the person is", () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
