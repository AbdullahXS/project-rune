// @vitest-environment node
import { describe, expect, it } from "vitest";
import { eraseDay, keptFor, linksStop, reviewLinksStop } from "./deleted/kept.ts";
import { sectionsFor } from "./nav.ts";

const now = Date.parse("2027-01-10T12:00:00Z");

describe("recently deleted", () => {
  it("says how long something is kept, and never a time the server did not give", () => {
    expect(keptFor(30)).toBe("Kept for 30 days in Recently deleted, then erased.");
    expect(keptFor(1)).toContain("1 day in");
    expect(keptFor(0)).toBe("Kept in Recently deleted until you erase it.");
    expect(keptFor(undefined)).not.toMatch(/\d/);
  });

  it("names the review links that end with a project, and nothing when there are none", () => {
    expect(reviewLinksStop(1)).toBe("1 review link stops working. ");
    expect(reviewLinksStop(3)).toBe("3 review links stop working. ");
    expect(reviewLinksStop(0) + reviewLinksStop(undefined)).toBe("");
  });

  it("says how many client links go with an organisation", () => {
    expect(linksStop(12, true)).toBe("12 client links stop working and their files are gone.");
    expect(linksStop(1, false)).toBe("1 client link stops working.");
    expect(linksStop(1, true)).toBe("1 client link stops working and its files are gone.");
    expect(linksStop(0, true)).toBe("");
    expect(linksStop(undefined, true)).toBe("");
  });

  it("counts the days that are left", () => {
    expect(eraseDay("2027-02-09T12:00:00Z", now).left).toBe("In 30 days");
    expect(eraseDay("2027-01-11T11:00:00Z", now).left).toBe("In 1 day");
    expect(eraseDay("2027-01-10T11:00:00Z", now).left).toBe("Any moment");
    expect(eraseDay(null, now)).toEqual({ day: "Kept", left: "" });
  });

  it("is offered to whoever may change something", () => {
    const has = (role: Parameters<typeof sectionsFor>[0]) =>
      sectionsFor(role).some((s) => s.id === "deleted");
    expect(has("viewer")).toBe(false);
    for (const role of ["guest", "creator", "manager", "owner"] as const)
      expect(has(role)).toBe(true);
  });
});
