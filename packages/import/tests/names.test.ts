import { describe, expect, it } from "vitest";
import { readFontName } from "../src/names.ts";

describe("names of fonts inside files", () => {
  it.each([
    ["ABCDEF+Helvetica-Bold", "Helvetica", 700, false],
    ["ArialMT", "Arial", 400, false],
    ["BCDEEE+Arial-BoldItalicMT", "Arial", 700, true],
    ["TimesNewRomanPS-BoldMT", "Times New Roman", 700, false],
    ["TimesNewRomanPSMT", "Times New Roman", 400, false],
    ["ABCDEE+Calibri,Bold", "Calibri", 700, false],
    ["OpenSans-SemiBoldItalic", "Open Sans", 600, true],
    ["Lato Black", "Lato", 900, false],
    ["Montserrat-ExtraLight", "Montserrat", 200, false],
    ["Playfair Display", "Playfair Display", 400, false],
    ["Roboto_Condensed-Medium", "Roboto Condensed", 500, false],
    ["", "", 400, false],
  ])("%s", (name, family, weight, italic) => {
    expect(readFontName(name)).toEqual({ family, weight, italic });
  });
});
