import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { changedSince, filesIn } from "./own-folders.mjs";

test("a new and a changed file are found, also one folder further down", () => {
  const dir = mkdtempSync(join(tmpdir(), "rune-own-"));
  try {
    mkdirSync(join(dir, "Below"));
    for (const name of ["same.txt", "changed.txt"]) writeFileSync(join(dir, name), "before");
    const before = filesIn([dir, join(dir, "missing")]);
    assert.deepEqual(changedSince(before, filesIn([dir])), []);
    writeFileSync(join(dir, "changed.txt"), "afterwards");
    writeFileSync(join(dir, "Shop.rune"), "x");
    writeFileSync(join(dir, "Below/Film.mp4"), "x");
    assert.deepEqual(changedSince(before, filesIn([dir])).sort(), [
      join(dir, "Below/Film.mp4"),
      join(dir, "Shop.rune"),
      join(dir, "changed.txt"),
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
