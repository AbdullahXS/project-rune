// @vitest-environment node
import { profile } from "@rune/raw";
import { describe, expect, it } from "vitest";
import { isWideFile } from "./wide.ts";

describe("wide colours", () => {
  it("are recognised by the profile in the file", async () => {
    const start = new Uint8Array(500);
    expect(await isWideFile(new Blob([start, profile("display-p3")]))).toBe(true);
    expect(await isWideFile(new Blob([start, profile("srgb")]))).toBe(false);
    expect(await isWideFile(new Blob([start]))).toBe(false);
  });
});
