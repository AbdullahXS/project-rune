import type { Asset } from "@rune/document";
import { describe, expect, it } from "vitest";
import { changeOf, formOf, problemWith } from "./credit-change.ts";

const asset = (credit?: Asset["credit"]) => ({ id: "a", credit }) as unknown as Asset;

describe("licence details of several assets", () => {
  const form = formOf([
    asset({ author: "Ada", license: "CC0 1.0" }),
    asset({ author: "Ada", license: "MIT", until: "2027-01-01" }),
  ]);

  it("shows what they share and says what differs", () => {
    expect(form).toEqual({
      author: "Ada",
      license: null,
      sourceUrl: "",
      until: null,
      note: "",
      proof: null,
    });
  });

  it("changes only what was touched", () => {
    expect(changeOf(form, form)).toBeNull();
    expect(changeOf(form, { ...form, note: " Paid " })).toEqual({ credit: { note: "Paid" } });
    expect(changeOf(form, { ...form, author: "", license: "MIT" })).toEqual({
      credit: { license: "MIT" },
      clearCredit: ["author"],
    });
    // Emptying a field they differ in takes it from all.
    expect(changeOf(form, { ...form, until: "" })).toEqual({ clearCredit: ["until"] });
  });

  it("asks for a safe address", () => {
    expect(problemWith({ ...form, sourceUrl: "http://x.org" }).sourceUrl).toBeTruthy();
    expect(problemWith({ ...form, sourceUrl: "https://x.org/a" })).toEqual({});
  });
});
