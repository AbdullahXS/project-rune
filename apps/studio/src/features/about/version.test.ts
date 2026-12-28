import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { facts, parseChangelog, stageOf, VERSION } from "./version.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("version", () => {
  it("is the number the Windows app carries, and has its section in the changelog", () => {
    const conf = JSON.parse(read("../../../../desktop/src-tauri/tauri.conf.json"));
    expect(VERSION).toBe(conf.version);
    const releases = parseChangelog(read("../../../../../CHANGELOG.md"));
    expect(releases[0]?.version).toBe(VERSION);
    expect(releases[0]?.groups.flatMap((g) => g.items).length).toBeGreaterThan(0);
  });
  it("reads groups, items and dates", () => {
    expect(
      parseChangelog(
        "# x\n\n## [1.2.0] - 2027-01-02\n**Faster.** Much.\n\n### Added\n- **One** goes (ADR-0001)\n- `Two`\n",
      ),
    ).toEqual([
      {
        version: "1.2.0",
        date: "2027-01-02",
        intro: { lead: "Faster.", text: " Much." },
        groups: [
          {
            title: "Added",
            items: [
              { lead: "One", text: " goes" },
              { lead: "", text: "Two" },
            ],
          },
        ],
      },
    ]);
  });
  it("names the stage and the browser", () => {
    expect([stageOf("1.0.0-alpha.2"), stageOf("1.0.0-beta.1"), stageOf("1.0.0")]).toEqual([
      "Alpha",
      "Beta",
      "Stable",
    ]);
    const engine = (agent: string) => facts(agent).find((f) => f.label === "Browser engine")?.value;
    expect(engine("Mozilla/5.0 Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0")).toBe("Edge 143");
    expect(engine("Mozilla/5.0 Chrome/143.0.0.0 Safari/537.36")).toBe("Chrome 143");
    expect(engine("Mozilla/5.0 Version/19.1 Safari/605.1.15")).toBe("Safari 19");
  });
});
