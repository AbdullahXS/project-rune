import { describe, expect, it } from "vitest";
import { formatTracks, parseTracks } from "./tracks.ts";

describe("grid tracks", () => {
  it("round-trips the supported forms", () => {
    const r = parseTracks("1fr 240 auto minmax(200px, 2fr)");
    expect(r.ok && formatTracks(r.value)).toBe("1fr 240px auto minmax(200px,2fr)");
  });
  it("rejects raw CSS", () => {
    expect(parseTracks("repeat(3,1fr)").ok).toBe(false);
    expect(parseTracks("url(x)").ok).toBe(false);
  });
});
