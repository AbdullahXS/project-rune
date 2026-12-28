/** A page from a short description, put together from the section library. */
import { createId, type Operation } from "@rune/document";
import { searchIcons } from "@rune/graphics";
import { createAssetSink, getPattern, PATTERNS, type SectionContent } from "@rune/patterns";
import { z } from "zod";
import { sanitizePlainText } from "../../editor/canvas/inline-edit.ts";
import { freeName, freeSlug } from "../../editor/pages/page-commands.ts";
import { AiProblem } from "../problem.ts";
import { message, RULES, type Task } from "../proposal.ts";
import type { Where } from "../targets.ts";

/** What the columns of `items` mean, for the patterns that have a list. */
const ITEMS: Record<string, string> = {
  "features-grid": "3 of [title, text, icon]",
  "feature-split": "2 of [title, text, point, point, point]",
  "logos-strip": "4 to 6 of [name]",
  "stats-row": "4 of [value, label]",
  "testimonials-grid": "3 of [quote, speaker]",
  "pricing-tiers": "3 of [name, price, period, text, button, point, point, point]",
  "faq-list": "4 to 6 of [question, answer]",
  "contact-block": "3 of [label, value]",
  "gallery-grid": "3 to 6 of [title, note]",
  "product-grid": "3 to 6 of [name, price]",
  "menu-list": "4 to 8 of [name, note, price]",
  timeline: "3 to 6 of [when, title, note]",
  "team-grid": "3 to 6 of [name, role]",
  "comparison-table": "4 to 6 of [topic, ours, theirs]; the first is the header",
  "docs-article": "3 to 5 of [title, text]",
  "icon-list": "3 to 5 of [title, note, icon]",
};
/** Which column names an icon. */
const ICON: Record<string, number> = { "features-grid": 2, "icon-list": 2 };

/**
 * Only the columns named above are taken over: a further one can be the address of a link, which
 * an answer must never set.
 */
const columnsOf = (id: string) => ITEMS[id]?.match(/\[(.*)\]/)?.[1]?.split(",").length ?? 0;

const IDS = PATTERNS.map((p) => p.id) as [string, ...string[]];

const Section = z.strictObject({
  pattern: z.enum(IDS),
  eyebrow: z.string().max(200),
  title: z.string().max(300),
  body: z.string().max(3000),
  primary: z.string().max(100),
  secondary: z.string().max(100),
  links: z.array(z.string().max(60)).max(12),
  items: z.array(z.array(z.string().max(1500)).max(10)).max(12),
});
const Page = z.strictObject({
  name: z.string().max(200),
  brand: z.string().max(100),
  sections: z.array(Section).min(1).max(12),
});
type PageAnswer = z.infer<typeof Page>;

const catalogue = PATTERNS.map(
  (p) => `${p.id}: ${p.description}${ITEMS[p.id] ? ` items: ${ITEMS[p.id]}.` : ""}`,
).join("\n");

const PAGE_RULES = `${RULES}
Draft one web page from the request, in the language of the request. Choose 5 to 8 different sections, in a sensible order, only from this list:
${catalogue}
Fill in what a section shows and use "" or [] for the rest. eyebrow: a few words above the title. title: at most 10 words. body: one or two sentences. primary and secondary: button labels. links: page names in headers and footers. An icon is one simple English word, such as clock. name: what to call the page, in one or two words. brand: the name of the business if the request gives one, otherwise "".`;

const clean = (text: string) => sanitizePlainText(text, "text").trim();

function iconFor(word: string): string {
  const name = clean(word).toLowerCase();
  return (searchIcons(name, 1)[0] ?? searchIcons("star", 1)[0])?.name ?? "star";
}

function contentOf(section: PageAnswer["sections"][number], brand: string): SectionContent {
  const words = (name: "eyebrow" | "title" | "body") => {
    const text = clean(section[name]);
    return text ? { [name]: text } : {};
  };
  const link = (label: string) => [clean(label), "#"] as const;
  const icon = ICON[section.pattern];
  const items = section.items
    .map((row) =>
      row
        .slice(0, columnsOf(section.pattern))
        .map((cell, i) => (i === icon ? iconFor(cell) : clean(cell))),
    )
    .filter((row) => row.some(Boolean));
  const links = section.links.filter((l) => clean(l)).map(link);
  return {
    ...(brand && { brand }),
    ...words("eyebrow"),
    ...words("title"),
    ...words("body"),
    ...(clean(section.primary) && { primary: link(section.primary) }),
    ...(clean(section.secondary) && { secondary: link(section.secondary) }),
    ...(links.length > 0 && { links }),
    ...(items.length > 0 && ITEMS[section.pattern] && { items }),
  };
}

/** One header at the top and one footer at the bottom, whatever the answer says. */
function inOrder(sections: PageAnswer["sections"]) {
  const kind = (id: string) => getPattern(id)?.category;
  const head = sections.filter((s) => kind(s.pattern) === "navigation").slice(0, 1);
  const foot = sections.filter((s) => kind(s.pattern) === "footer").slice(-1);
  const middle = sections.filter(
    (s) => kind(s.pattern) !== "navigation" && kind(s.pattern) !== "footer",
  );
  return [...head, ...middle, ...foot];
}

export function draftPage(where: Where, description: string): Task<PageAnswer> {
  const { doc } = where;
  const wanted = description.trim();
  if (!wanted) throw new AiProblem("Describe the page first.");
  return {
    rules: PAGE_RULES,
    text: message(wanted.slice(0, 4000), { project: doc.meta.name }),
    pictures: [],
    answer: Page,
    room: 2_500,
    propose(answer) {
      const brand = sanitizePlainText(answer.brand, "heading") || doc.meta.name;
      const open = doc.pages[where.activePageId];
      const root = open && doc.nodes[open.rootId];
      const empty = open && !open.artboard && root?.children.length === 0;
      const pageId = empty ? open.id : createId("p");
      const rootId = empty ? open.rootId : createId("n");
      const ops: Operation[] = [];
      const name = freeName(doc, sanitizePlainText(answer.name, "heading").slice(0, 60) || "Page");
      if (!empty) {
        const slug = freeSlug(doc, name);
        ops.push({ type: "page.add", params: { pageId, rootId, name, slug } });
      }
      const assets = createAssetSink(doc.dna, createId);
      const nodes = inOrder(answer.sections).map((section) => {
        const pattern = getPattern(section.pattern);
        if (!pattern) throw new AiProblem("The answer named an unknown section.");
        return pattern.build({ dna: doc.dna, assets, content: contentOf(section, brand) });
      });
      ops.push(
        ...assets.operations(),
        ...nodes.map((node) => ({ type: "node.insert", params: { parentId: rootId, node } })),
      );
      return {
        label: "Draft page",
        pick: "one",
        pageId,
        base: doc,
        choices: [{ id: "page", title: name, ops, about: ["dna", ...(empty ? [rootId] : [])] }],
      };
    },
  };
}
