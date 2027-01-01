import { expect, it } from "vitest";
import guide from "../../../../GUIDE.md?raw";
import { parseMarkdown, toSections } from "./markdown.ts";
import { withoutServer } from "./without-server.ts";
import { SERVER_WORDS } from "./words.ts";

const titles = (text: string) => toSections(parseMarkdown(text)).map((s) => s.title);

it("leaves nothing in the guide that needs a server, and keeps the rest", () => {
  const text = withoutServer(guide, false);
  expect(text.split("\n").filter((line) => SERVER_WORDS.test(line))).toEqual([]);
  expect(titles(text)).not.toContain("Business hub");
  for (const title of ["The start page", "History", "Settings and accessibility", "Backing up"])
    expect(titles(text)).toContain(title);
  // Only sections about a server go: eight of them.
  expect(titles(guide).length - titles(text).length).toBe(8);
});

it("links to no section that was left out", () => {
  const blocks = parseMarkdown(withoutServer(guide, false));
  const ids = new Set(blocks.flatMap((b) => (b.type === "heading" ? [b.id] : [])));
  const links = [...JSON.stringify(blocks).matchAll(/"href":"#([^"]+)"/g)].map((m) => m[1]);
  expect(links.length).toBeGreaterThan(0);
  expect(links.filter((id) => !ids.has(id ?? ""))).toEqual([]);
});

it("tells of the workspace on this computer where the app has one", () => {
  const text = withoutServer(guide, true);
  expect(titles(text)).toContain("Workspace on this computer");
  expect(text.split("\n").filter((line) => SERVER_WORDS.test(line))).toEqual([]);
});

it("knows the words from others that look like them", () => {
  for (const words of ["Sign in", "Signed in", "the cloud", "Publish again", "two accounts"])
    expect(words).toMatch(SERVER_WORDS);
  for (const words of ["a web server", "your Windows account", "not signed yet", "A sign"])
    expect(words).not.toMatch(SERVER_WORDS);
});
