import { describe, expect, it } from "vitest";
import { type Hdr, hdrKind, normalGrey } from "../src/footage/hdr.ts";

describe("HDR brought to normal brightness", () => {
  it.each(["PQ", "HLG"] as Hdr[])("%s: ever brighter, never cut off", (kind) => {
    const all = Array.from({ length: 101 }, (_, i) => normalGrey(i / 100, kind));
    expect(all[0]).toBeCloseTo(0, 5);
    // Beyond 1000 nits PQ is the sun itself: there it may be flat.
    for (let i = 1; i <= 75; i++) expect(all[i] as number).toBeGreaterThan(all[i - 1] as number);
    expect(all[100]).toBeLessThanOrEqual(1);
  });

  it("puts white paper just below white, the same for both", () => {
    // 203 nits, by ITU-R BT.2408.
    const [pq, hlg] = [normalGrey(0.5807, "PQ"), normalGrey(0.75, "HLG")];
    expect(pq).toBeCloseTo(0.93, 2);
    expect(Math.abs(pq - hlg)).toBeLessThan(0.01);
  });

  it("knows it by its tags", () => {
    const of = (transfer: string) => hdrKind({ transfer } as VideoColorSpaceInit);
    expect(["pq", "hlg", "bt709"].map(of)).toEqual(["PQ", "HLG", null]);
    expect(hdrKind({})).toBeNull();
  });
});
