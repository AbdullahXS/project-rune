import { describe, expect, it } from "vitest";
import { dayText, lengthText, sizeText } from "./kinds.ts";

it("says sizes and lengths shortly", () => {
  expect([0, 999, 1000, 9_940, 34_400_000, 999_999, 2_100_000_000].map(sizeText)).toEqual([
    "0 B",
    "999 B",
    "1 KB",
    "9.9 KB",
    "34 MB",
    "1 MB",
    "2.1 GB",
  ]);
  expect([0, 0.2, 5, 65, 3725].map(lengthText)).toEqual([
    "0:00",
    "0:01",
    "0:05",
    "1:05",
    "1:02:05",
  ]);
});

describe("days", () => {
  it("are written as the system writes them, and never moved by the time zone", () => {
    expect(dayText("2027-01-31")).toBe(new Date(2027, 0, 31).toLocaleDateString());
    expect(dayText("soon")).toBe("soon");
  });
});
