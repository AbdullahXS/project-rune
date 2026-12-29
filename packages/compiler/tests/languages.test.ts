import { commit, createDocument, type Operation, sequentialIds } from "@rune/document";
import { expect, it } from "vitest";
import { exportSite, formatValue, validateExport } from "../src/index.ts";

const op = (type: string, params: Record<string, unknown>) => ({ type, params }) as Operation;

/** Two pages in English, German and Arabic; the text of the second is not translated. */
function shop() {
  const doc = createDocument({ name: "Shop", ids: sequentialIds() });
  const home = doc.pages[doc.pageOrder[0] as string];
  const made = commit(
    doc,
    [
      op("page.add", {
        pageId: "p_about0001",
        name: "About",
        slug: "about",
        rootId: "n_about0001",
      }),
      op("node.insert", {
        parentId: home?.rootId,
        node: {
          type: "section",
          children: [
            { type: "heading", id: "n_title0001", props: { text: "Fresh bread", level: 1 } },
            {
              type: "text",
              id: "n_price0001",
              props: { text: "{{price: 1200.5 EUR}} on {{date: 2027-03-14}}" },
            },
            { type: "link", id: "n_link00001", props: { text: "About us", href: "/about" } },
            { type: "link", id: "n_german001", props: { text: "Deutsch", href: "/de/about" } },
            { type: "link", id: "n_engl00001", props: { text: "English", href: "/en/" } },
          ],
        },
      }),
      op("node.insert", {
        parentId: "n_about0001",
        node: { type: "section", children: [{ type: "text", props: { text: "Since 1920" } }] },
      }),
      op("page.update", { pageId: home?.id, seo: { title: "Bread" } }),
      op("language.set", { lang: "de" }),
      op("language.set", { lang: "ar", currency: "AED" }),
      op("language.translate", {
        lang: "de",
        texts: {
          n_title0001: { words: { text: "Frisches Brot", of: "Fresh bread" } },
          n_link00001: { words: { text: "Über uns", of: "About us" } },
        },
        pages: { [home?.id as string]: { title: "Brot" } },
      }),
      op("language.translate", {
        lang: "ar",
        texts: { n_title0001: { words: { text: "خبز طازج", of: "Fresh bread" } } },
      }),
    ],
    { actor: "user" },
  );
  if (!made.ok) throw new Error(`${made.error.opType}: ${made.error.message}`);
  return made.doc;
}

it("writes each page in every language, and leads from one to the other", () => {
  const { files, warnings } = exportSite(shop(), { baseUrl: "https://bread.example" });
  expect(validateExport(files).problems).toEqual([]);
  const pages = [...files.keys()].filter((name) => name.endsWith(".html"));
  expect(pages.sort()).toEqual([
    "about.html",
    "ar-about.html",
    "ar.html",
    "de-about.html",
    "de.html",
    "index.html",
  ]);
  const page = (name: string) => files.get(name) as string;
  expect(page("de.html")).toContain('<html lang="de">');
  expect(page("de.html")).toContain("<title>Brot</title>");
  expect(page("de.html")).toContain("Frisches Brot");
  // A link stays in the language that is read; one with a language in it changes it.
  expect(page("de.html")).toMatch(/href="de-about\.html"[^>]*>Über uns/);
  expect(page("index.html")).toMatch(/href="de-about\.html"[^>]*>Deutsch/);
  expect(page("de.html")).toMatch(/href="index\.html"[^>]*>English/);
  expect(page("ar.html")).toContain('<html lang="ar" dir="rtl">');
  for (const name of ["index.html", "de.html", "ar.html"]) {
    expect(page(name)).toContain(
      'rel="alternate" hreflang="de" href="https://bread.example/de.html"',
    );
    expect(page(name)).toContain('rel="alternate" hreflang="en" href="https://bread.example/"');
  }
  expect((files.get("sitemap.xml") as string).match(/<loc>/g)).toHaveLength(6);
  // The "on" between price and date is a word too; the names of the languages are not counted.
  expect(warnings).toEqual([
    '2 texts are not translated into "de"',
    '4 texts are not translated into "ar"',
  ]);
});

it("writes dates, numbers and amounts as each language does", () => {
  const { files } = exportSite(shop());
  const words = (name: string) =>
    (files.get(name) as string).replace(/<[^>]*>/g, " ").replace(/[\u00a0\u202f]/g, " ");
  expect(words("index.html")).toContain("€1,200.50 on March 14, 2027");
  expect(words("de.html")).toContain("1.200,50 € on 14. März 2027");
  // A language with a currency of its own.
  expect(words("ar.html")).toContain("د.إ");

  const none = () => null;
  expect(formatValue("number: 1234.5", "de", undefined, none)).toBe("1.234,5");
  expect(formatValue("date: 2027-02-30", "en", undefined, none)).toBeNull();
  expect(formatValue("price: much EUR", "en", undefined, none)).toBeNull();
  expect(formatValue("price: Cost EUR", "en", undefined, () => "20")).toBe("€20");
  expect(formatValue("heading", "en", undefined, none)).toBeNull();
});

it("a design with one language is exported as before", () => {
  const doc = createDocument({ name: "One", ids: sequentialIds() });
  const { files } = exportSite(doc);
  expect([...files.keys()].sort()).toEqual(["index.html", "styles.css"]);
  expect(files.get("index.html")).not.toContain("hreflang");
});
