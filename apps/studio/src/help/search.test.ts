import { describe, expect, it } from "vitest";
import { parseMarkdown, searchSections, toSections } from "./markdown.ts";

const sections = toSections(
  parseMarkdown(
    "# Guide\n\nHello.\n\n## Install\n\nWindows.\n\n## Editor\n\nThe canvas.\n\n### Pages\n\nAdd a `frame`.\n\n### Words\n\n| Key | Tool |\n|---|---|\n| T | Text |\n\n## Glossary\n\n- Stroke: a line",
  ),
);
const titles = (query: string) => searchSections(sections, query).map((s) => s.title);

describe("help search", () => {
  it("shows everything for an empty query", () => {
    expect(titles("  ")).toEqual(["Guide", "Install", "Editor", "Pages", "Words", "Glossary"]);
  });

  it("finds text in paragraphs, code, tables and lists", () => {
    expect(titles("windows")).toEqual(["Install"]);
    expect(titles("FRAME")).toEqual(["Editor", "Pages"]);
    expect(titles("text")).toEqual(["Editor", "Words"]);
    expect(titles("stroke")).toEqual(["Glossary"]);
  });

  it("needs every word, in one section", () => {
    expect(titles("add frame")).toEqual(["Editor", "Pages"]);
    expect(titles("windows frame")).toEqual([]);
  });

  it("brings the parts of a section whose title matches", () => {
    expect(titles("editor")).toEqual(["Editor", "Pages", "Words"]);
  });
});
