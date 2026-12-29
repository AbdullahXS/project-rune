// @vitest-environment node
import "fake-indexeddb/auto";
import { createDocument } from "@rune/document";
import { beforeEach, expect, it, vi } from "vitest";
import { runeFileOf } from "../features/project-files.ts";
import { getPlatform } from "../platform/index.ts";
import type { EditorStore } from "../store/editor-store.ts";
import { openFiles } from "./open-files.ts";

const insertImageFiles = vi.hoisted(() => vi.fn(async () => ["a.png: no"]));
vi.mock("../editor/insert.ts", () => ({ insertImageFiles }));

// Files are Node's own here: jsdom's cannot be packed into one another.
beforeEach(() => {
  vi.stubGlobal("window", { location: { hash: "#/" } });
});
const rune = async (name: string) =>
  new File([(await runeFileOf(createDocument({ name }))).file], `${name}.rune`);

it("makes each project file a project, and opens the last", async () => {
  expect(await openFiles([await rune("One"), await rune("Two")])).toEqual([]);
  expect((await getPlatform().projects.list()).map((p) => p.name).sort()).toEqual(["One", "Two"]);
  const id = window.location.hash.slice("#/p/".length);
  expect((await getPlatform().projects.getSummary(id))?.name).toBe("Two");
});

it("stays where the problem can be read", async () => {
  const problems = await openFiles([await rune("Three"), new File(["x"], "letter.doc")]);
  expect(problems).toEqual([
    'Could not import "letter.doc". Rune opens .rune, PSD, PDF, SVG and picture files.',
  ]);
  expect(window.location.hash).toBe("#/");
});

it("places files on a page, all but fonts", async () => {
  const store = {} as EditorStore;
  const place = { containerId: null, at: { x: 1, y: 2 } };
  const picture = new File(["x"], "a.png");
  expect(await openFiles([picture, new File(["x"], "b.TTF")], { store, place })).toEqual([
    "a.png: no",
  ]);
  expect(insertImageFiles).toHaveBeenCalledWith(store, [picture], place);
});
