import { describe, expect, it } from "vitest";
import { alsoOn, listNames, type Person } from "./presence.ts";

const person = (name: string, page_id: string, can_edit = true): Person => ({
  user_id: name,
  name,
  pages: [{ page_id, can_edit, selected: [] }],
});

describe("who is here", () => {
  it("warns only about people who can change the same page", () => {
    const people = [person("Asha", "p1"), person("Ben", "p2"), person("Cleo", "p1", false)];
    expect(alsoOn(people, "p1")).toEqual(["Asha"]);
    expect(alsoOn(people, "p3")).toEqual([]);
  });

  it("names a few and counts the rest", () => {
    expect(listNames(["Asha", "Ben"])).toBe("Asha and Ben");
    expect(listNames(["A", "B", "C", "D"])).toBe("A, B and 2 more");
  });
});
