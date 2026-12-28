import { describe, expect, it } from "vitest";
import { readSettings } from "./settings.ts";

describe("engine settings", () => {
  it.each([null, "", "{", "[]", "null", '"x"', '{"effects":"evil","off":"quality"}'])(
    "falls back to defaults for %s",
    (text) => {
      expect(readSettings(text)).toEqual({ effects: "auto", off: [], onlineAi: false });
    },
  );
  it("keeps known values only", () => {
    expect(readSettings('{"effects":"reduced","off":["styles","nope"]}')).toEqual({
      effects: "reduced",
      off: ["styles"],
      onlineAi: false,
    });
  });
});
