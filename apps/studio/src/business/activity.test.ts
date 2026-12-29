// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { activityText, PHRASES } from "./home/activity.tsx";

describe("activity", () => {
  it("has words for everything the server records, as a sentence with You and with a name", () => {
    const folder = new URL("../../../../backend/app/services/", import.meta.url);
    const recorded = new Set<string>();
    for (const file of readdirSync(folder).filter((f) => f.endsWith(".py"))) {
      const code = readFileSync(new URL(file, folder), "utf8");
      for (const call of code.matchAll(/(?:verb=|\b_log\([^()]*?)"([a-z_]+\.[a-z_]+)"/g))
        recorded.add(call[1] as string);
    }
    expect(recorded.size).toBeGreaterThan(30);
    expect([...recorded].filter((verb) => !(verb in PHRASES))).toEqual([]);
    // "You created", never "You share link created": each begins with what was done.
    const nouns = /^(share|link|project|delivery|review|job|request|webhook|extension|file)\b/;
    for (const phrase of Object.values(PHRASES)) expect(phrase).not.toMatch(nouns);
    const received = {
      id: "1",
      actor_id: null,
      actor_name: "Sam",
      verb: "delivery.received",
      object_id: "x",
      object_type: "delivery",
      workspace_id: null,
      created_at: "",
    };
    expect(activityText({ ...received, meta: { title: "Print files" } }, [])).toBe(
      "Sam confirmed receipt of Print files",
    );
    expect(activityText({ ...received, meta: {} }, [])).toBe("Sam confirmed receipt");
  });
});
