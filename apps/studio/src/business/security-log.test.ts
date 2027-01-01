// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SecurityEntry } from "../api/production.ts";
import { detail, sentence, WORDS } from "./orgs/log-words.ts";

const entry = (more: Partial<SecurityEntry>): SecurityEntry => ({
  id: "1",
  kind: "member.updated",
  actor_id: "ona",
  actor_name: "Ona",
  object_type: "user",
  object_id: "sam",
  object_name: "Sam",
  meta: {},
  created_at: "2027-01-10T12:00:00Z",
  ...more,
});

describe("the security log in words", () => {
  it("has a sentence for everything the server watches", () => {
    const code = readFileSync(
      new URL("../../../../backend/app/services/security_events.py", import.meta.url),
      "utf8",
    );
    const watched = code.slice(code.indexOf("WATCHED"), code.indexOf("SIGN_INS_KEPT"));
    const kinds = [...watched.matchAll(/"([a-z_]+\.[a-z_]+)"/g)].map((m) => m[1] as string);
    expect(kinds.length).toBeGreaterThan(15);
    expect(kinds.filter((k) => !(k in WORDS))).toEqual([]);
  });

  it("says who did what to whom", () => {
    expect(sentence(entry({ meta: { role: "manager" } }))).toBe("Ona changed the role of Sam");
    expect(sentence(entry({}), "ona")).toBe("You changed the role of Sam");
    expect(sentence(entry({ kind: "member.signed_in", object_id: "ona" }))).toBe("Ona signed in");
    expect(sentence(entry({ actor_id: "gone", actor_name: null }))).toMatch(/^Somebody no longer/);
  });

  it("says what became of the links of somebody who was removed", () => {
    const removed = (meta: SecurityEntry["meta"]) =>
      detail(entry({ kind: "member.removed", meta }));
    expect(removed({ links: "kept", count: 1 })).toBe("1 link of theirs stays open");
    expect(removed({ links: "ended", count: 3 })).toBe("3 links of theirs ended");
    expect(removed({})).toBe("");
  });

  it("names nobody when the day came for something deleted", () => {
    const erased = entry({
      kind: "project.erased",
      actor_id: null,
      actor_name: null,
      object_type: "project",
      object_id: "p",
      object_name: null,
    });
    expect(sentence(erased)).toBe("Rune erased a project for good");
    expect(detail(erased)).toBe("Its days were over");
  });
});
