import { describe, expect, it } from "vitest";
import guide from "../../../../GUIDE.md?raw";
import { type Block, parseInline, parseMarkdown, plainText, slug } from "./markdown.ts";

const linksIn = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(linksIn);
  if (typeof value !== "object" || value === null) return [];
  const node = value as { type?: string; href?: string };
  return [
    ...(node.type === "link" ? [node.href!] : []),
    ...Object.values(value).flatMap((v) => linksIn(v)),
  ];
};

describe("inline", () => {
  it("reads code, bold and links", () => {
    expect(parseInline("Press `Ctrl+K`, **now**, [here](#top).")).toEqual([
      { type: "text", text: "Press " },
      { type: "code", text: "Ctrl+K" },
      { type: "text", text: ", " },
      { type: "bold", children: [{ type: "text", text: "now" }] },
      { type: "text", text: ", " },
      { type: "link", href: "#top", children: [{ type: "text", text: "here" }] },
      { type: "text", text: "." },
    ]);
  });

  it.each(["javascript:alert", "data:text/html,x", "file:///c:/x", "//host", "page.md"])(
    "leaves a link to %s as text",
    (href) => {
      expect(parseInline(`[label](${href})`)).toEqual([{ type: "text", text: "label" }]);
    },
  );

  it("keeps HTML as text", () => {
    expect(parseInline("<img src=x onerror=a>")).toEqual([
      { type: "text", text: "<img src=x onerror=a>" },
    ]);
  });
});

describe("blocks", () => {
  it("reads headings, paragraphs, lists, tables and code", () => {
    const blocks = parseMarkdown(
      "# A title\r\n\r\nOne\r\ntwo.\r\n\r\n- a\r\n  - b\r\n- c\r\n\r\n1. d\r\n\r\n| K | V |\r\n|---|---|\r\n| `x` | y |\r\n\r\n```\r\n# not a heading\r\n```\r\n",
    );
    expect(blocks.map((b) => b.type)).toEqual([
      "heading",
      "paragraph",
      "list",
      "list",
      "table",
      "code",
    ]);
    const [, paragraph, bullets, numbers, table, code] = blocks as Extract<Block, object>[];
    expect(paragraph).toMatchObject({ content: [{ text: "One two." }] });
    expect(bullets).toMatchObject({ ordered: false });
    expect((bullets as { items: unknown[] }).items).toHaveLength(2);
    expect(bullets).toMatchObject({ items: [{ sub: { items: [{}] } }, {}] });
    expect(numbers).toMatchObject({ ordered: true });
    expect((table as { rows: unknown[] }).rows).toHaveLength(1);
    expect(code).toEqual({ type: "code", text: "# not a heading" });
  });

  it("does not show comments, except inside code", () => {
    const blocks = parseMarkdown("a <!-- no -->\n\n<!--\nTO FILL\n-->\n\n```\n<!-- yes -->\n```\n");
    expect(blocks).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "a" }] },
      { type: "code", text: "<!-- yes -->" },
    ]);
  });

  it("gives equal headings their own ids", () => {
    expect(parseMarkdown("## Same\n\n## Same").map((b) => (b as { id: string }).id)).toEqual([
      "same",
      "same-1",
    ]);
    expect(slug("Offline and backup?")).toBe("offline-and-backup");
  });
});

describe("GUIDE.md", () => {
  const blocks = parseMarkdown(guide);
  const headings = blocks.flatMap((b) => (b.type === "heading" ? [b] : []));

  it("has the sections the app and the writers rely on", () => {
    const titles = headings.map((h) => plainText(h.content));
    for (const title of ["Exporting", "Shortcuts", "Troubleshooting", "Glossary"]) {
      expect(titles).toContain(title);
    }
  });

  it("links only to headings that exist, or to the web", () => {
    const ids = new Set(headings.map((h) => h.id));
    const broken = linksIn(blocks).filter((l) => l.startsWith("#") && !ids.has(l.slice(1)));
    expect(broken).toEqual([]);
  });
});
