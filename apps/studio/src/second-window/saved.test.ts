import { afterEach, describe, expect, it } from "vitest";
import { placeWindow, readSaved, type ScreenArea, save, savedFor } from "./saved.ts";

const screen = (extended = false): ScreenArea => ({
  left: 0,
  top: 0,
  width: 1920,
  height: 1040,
  extended,
});
const rect = { x: 2400, y: 100, width: 900, height: 700 };

afterEach(() => localStorage.clear());

describe("the place of the second window", () => {
  it("comes back onto the only screen when its monitor has gone", () => {
    expect(placeWindow(rect, screen())).toEqual({ x: 1020, y: 100, width: 900, height: 700 });
    expect(placeWindow({ ...rect, x: -3000, y: 5000 }, screen())).toMatchObject({ x: 0, y: 340 });
  });

  it("is asked for unchanged when there is another monitor", () => {
    expect(placeWindow(rect, screen(true))).toEqual(rect);
  });

  it("starts in the middle and is never larger than the screen", () => {
    expect(placeWindow(null, screen())).toEqual({ x: 480, y: 160, width: 960, height: 720 });
    expect(placeWindow({ x: 0, y: 0, width: 5000, height: 5000 }, screen())).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1040,
    });
  });
});

describe("what is remembered", () => {
  it("is kept apart for every workspace", () => {
    save("web", { open: true, items: ["inspector"], rect });
    save("film", { items: ["timeline"] });
    expect(savedFor("web")).toEqual({ open: true, items: ["inspector"], rect });
    expect(savedFor("film")).toEqual({ open: false, items: ["timeline"], rect: null });
    expect(savedFor("other")).toEqual({ open: false, items: [], rect: null });
  });

  it("is not trusted", () => {
    expect(readSaved("not json")).toEqual({});
    expect(readSaved("[1]")).toEqual({});
    const read = readSaved(
      JSON.stringify({
        web: { open: "yes", items: ["inspector", "shell", 3], rect: { x: 1e12, y: 0 } },
      }),
    );
    expect(read.web).toEqual({ open: false, items: ["inspector"], rect: null });
  });
});
