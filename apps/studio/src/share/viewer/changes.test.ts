// @vitest-environment node
import { expect, it } from "vitest";
import { changeText, elseChanged, type ObjectChange, whatChanged } from "./changes.ts";

const change = (label: string, set: Partial<ObjectChange> = {}): ObjectChange => ({
  page_id: "p",
  composition_id: null,
  node_id: label,
  label,
  change: "changed",
  what: ["words"],
  before: "",
  after: "",
  ...set,
});

it("says what is different about an object", () => {
  expect(whatChanged(change("a"))).toBe("words");
  expect(whatChanged(change("a", { what: ["colour", "place", "size"] }))).toBe(
    "colour, place and size",
  );
  expect(whatChanged(change("a", { change: "added", what: [] }))).toBe("new");
  expect(whatChanged(change("a", { change: "removed", what: [] }))).toBe("removed");
});

it("speaks of a film as somebody who watches it", () => {
  const layer = (set: Partial<ObjectChange>) =>
    change("Part 2 · Spot", {
      page_id: null,
      composition_id: "c",
      start_ms: 1000,
      end_ms: 2000,
      kind: "image",
      what: ["content"],
      ...set,
    });
  expect(changeText(layer({}))).toBe("0:01 to 0:02, picture changed");
  expect(changeText(layer({ kind: "shape", what: ["colour", "content", "size"] }))).toBe(
    "0:01 to 0:02, shape changed: colour and size",
  );
  expect(changeText(layer({ kind: "audio", change: "added", what: [] }))).toBe(
    "0:01 to 0:02, sound is new",
  );
  expect(elseChanged([layer({})], 1)).toBe("Also changed: picture at 0:01 to 0:02.");
  expect(changeText(change("Price", { what: ["size"] }))).toBe("Price: size");
});

it("never hides that something else changed", () => {
  expect(elseChanged([], 0)).toBe("Nothing else changed.");
  expect(elseChanged([], 0, false)).toBe("Nothing changed.");
  expect(elseChanged([change("Price")], 1, false)).toBe("Changed: Price.");
  expect(elseChanged([change("Price"), change("Title")], 2)).toBe("Also changed: Price, Title.");
  const many = Array.from({ length: 9 }, (_, i) => change(`Part ${i + 1}`));
  expect(elseChanged(many, 9)).toMatch(/Part 6 and 3 more\.$/);
  // The list may be shortened by the server; the number is always the whole.
  expect(elseChanged(many, 240)).toContain("and 234 more");
  // Two things with one name are two things.
  expect(elseChanged([change("Price"), change("Price")], 2)).toBe(
    "Also changed: Price and 1 more.",
  );
});
