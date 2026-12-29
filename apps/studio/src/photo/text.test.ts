import { describe, expect, it } from "vitest";
import { linesOf } from "./text.ts";

/** Ten to a letter. */
const measure = (text: string) => text.length * 10;
const words = (text: string, width: number | null) =>
  linesOf(text, width, measure).map((l) => l.text);

describe("lines of the text tool", () => {
  it("break only where the text says so without a width", () => {
    expect(words("one two three\n\nfour", null)).toEqual(["one two three", "", "four"]);
  });
  it("break at spaces in a box, and keep a long word whole", () => {
    expect(words("one two three", 80)).toEqual(["one two", "three"]);
    expect(words("a incomprehensible b", 60)).toEqual(["a", "incomprehensible", "b"]);
    expect(words("one\ntwo three", 60)).toEqual(["one", "two", "three"]);
  });
  it("measure without the space at the end", () => {
    expect(linesOf("one two", 40, measure)[0]).toEqual({ text: "one", width: 30 });
  });
});
