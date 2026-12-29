import { describe, expect, it } from "vitest";
import { FORMATS } from "../../editor/export/settings.ts";
import { describeScope, reachOf } from "./scopes.ts";

describe("what a permission reaches", () => {
  it("is said for projects, where the name alone promises less", () => {
    expect(describeScope("projects:read")).toBe("Read projects");
    expect(reachOf("projects:read")).toBe(
      "All texts, tables and pages of your projects, hidden ones too.",
    );
  });

  it("adds nothing to the others", () => {
    for (const scope of ["workspaces:read", "projects:write", "jobs:read", "clients:read"]) {
      expect(reachOf(scope)).toBeUndefined();
    }
  });
});

it("a Rune file is offered as the whole project", () => {
  expect(FORMATS.find((f) => f.id === "rune")?.hint).toBe("Everything, to reopen in Rune");
});
