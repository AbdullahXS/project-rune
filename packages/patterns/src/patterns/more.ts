/** Further heroes, galleries, stories, people, comparisons, sign-ups and footers. */
import type { NodeSpec } from "@rune/document";
import { createKit, type Kit } from "../kit.ts";
import type { Link, PatternContext, PatternDefinition } from "../types.ts";
import { glyph, picture } from "./shared.ts";

const actions = (k: Kit, ctx: PatternContext, center = false): NodeSpec =>
  k.wrap(
    "Actions",
    [
      k.button(ctx.content?.primary?.[0] ?? "Get started", {
        href: ctx.content?.primary?.[1] ?? "#",
      }),
      ...(ctx.content?.secondary
        ? [
            k.button(ctx.content.secondary[0], {
              variant: "secondary",
              href: ctx.content.secondary[1],
            }),
          ]
        : []),
    ],
    center ? { justify: "center" } : {},
  );

const HEADLINE = "A headline that is unmistakably yours";
const BODY = "Say who this is for and why it matters, in one or two plain sentences.";

export const heroPoster: PatternDefinition = {
  id: "hero-poster",
  name: "Hero, full colour poster",
  category: "hero",
  description: "An oversized headline on a solid accent ground with a wide picture below.",
  keywords: ["hero", "bold", "poster", "agency", "colour"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    return k.section({ name: "Hero", tone: "accent", gap: 40 }, [
      k.heading(c.title ?? HEADLINE, 1, "display", { maxWidth: 1000 }),
      k.row(
        "Hero foot",
        [
          k.text(c.body ?? BODY, { maxWidth: 520 }),
          k.button(c.primary?.[0] ?? "Get started", { inverse: true, href: c.primary?.[1] ?? "#" }),
        ],
        { justify: "space-between", gap: 32 },
      ),
      picture(k, ctx, "Artwork showing the studio's way of working", c.art, { ratio: "21/9" }),
    ]);
  },
};

export const heroVisual: PatternDefinition = {
  id: "hero-visual",
  name: "Hero, picture first",
  category: "hero",
  description: "A large picture on the left with the headline and actions beside it.",
  keywords: ["hero", "image left", "restaurant", "shop", "picture"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    return k.section({ name: "Hero", tone: "surface" }, [
      k.grid(
        "Hero columns",
        2,
        [
          picture(k, ctx, "A picture of what you make or serve", c.art, { ratio: "1/1" }),
          k.stack("Hero copy", 24, [
            k.text(c.eyebrow ?? "Open now", { role: "label", color: "accent", tag: "span" }),
            k.heading(c.title ?? HEADLINE, 1, "display", { maxWidth: 560 }),
            k.text(c.body ?? BODY, { color: "muted", maxWidth: 480 }),
            actions(k, ctx),
          ]),
        ],
        { gap: 64, align: "center" },
      ),
    ]);
  },
};

export const heroProfile: PatternDefinition = {
  id: "hero-profile",
  name: "Hero, profile and links",
  category: "hero",
  description: "A portrait, a name and a stack of large link buttons.",
  keywords: ["profile", "bio", "links", "avatar", "creator"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const links: readonly Link[] = c.links ?? [
      ["Latest work", "#"],
      ["Newsletter", "#"],
      ["Book a call", "#"],
    ];
    return k.section({ name: "Hero", gap: 24, align: "center" }, [
      picture(k, ctx, "Portrait illustration", c.art, {
        ratio: "1/1",
        style: { width: 148, borderRadius: 9999 },
      }),
      k.heading(c.title ?? "Your name", 1, "h1", { align: "center" }),
      k.text(c.body ?? BODY, { color: "muted", align: "center", maxWidth: 460 }),
      k.frame(
        "Link list",
        {
          base: {
            display: "flex",
            flexDirection: "column",
            gap: k.space(12),
            width: "100%",
            maxWidth: 420,
          },
        },
        links.map(([label, href], i) =>
          k.button(label, { href, variant: i === 0 ? "primary" : "secondary" }),
        ),
      ),
    ]);
  },
};

export const heroEditorial: PatternDefinition = {
  id: "hero-editorial",
  name: "Hero, editorial",
  category: "hero",
  description: "A short kicker and large headline above two columns of text and picture.",
  keywords: ["hero", "editorial", "magazine", "portfolio", "documentation"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    return k.section({ name: "Hero", gap: 32 }, [
      k.text(c.eyebrow ?? "Selected work", { role: "label", color: "accent", tag: "span" }),
      k.heading(c.title ?? HEADLINE, 1, "display", { maxWidth: 900 }),
      k.divider(),
      k.grid(
        "Hero detail",
        2,
        [
          k.stack("Hero copy", 24, [
            k.text(c.body ?? BODY, { color: "muted", maxWidth: 440 }),
            actions(k, ctx),
          ]),
          picture(k, ctx, "A featured piece of work", c.art, { ratio: "3/2" }),
        ],
        { gap: 48 },
      ),
    ]);
  },
};

export const galleryGrid: PatternDefinition = {
  id: "gallery-grid",
  name: "Gallery, three-up",
  category: "gallery",
  description: "Pictures in a grid, each with a title and a line of detail.",
  keywords: ["gallery", "portfolio", "work", "projects", "pictures"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["First piece", "What it was and who it was for"],
      ["Second piece", "What it was and who it was for"],
      ["Third piece", "What it was and who it was for"],
    ];
    return k.section({ name: "Gallery" }, [
      k.intro(c.title ?? "Recent work", c.body, { eyebrow: c.eyebrow ?? "Gallery" }),
      k.grid(
        "Gallery grid",
        3,
        items.map(([title = "", note = ""], i) =>
          k.stack(
            `Piece ${title}`,
            12,
            [
              picture(k, ctx, `Picture of ${title}`, c.arts?.[i % c.arts.length], {
                ratio: "4/3",
                radius: 12,
              }),
              k.heading(title, 3, "h3"),
              k.text(note, { color: "muted" }),
            ],
            { extra: { alignItems: "stretch" } },
          ),
        ),
        { gap: 32 },
      ),
    ]);
  },
};

export const productGrid: PatternDefinition = {
  id: "product-grid",
  name: "Products with prices",
  category: "gallery",
  description: "Product pictures with name, price and a link to buy.",
  keywords: ["shop", "products", "store", "catalogue", "price"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["Product one", "€24"],
      ["Product two", "€38"],
      ["Product three", "€52"],
      ["Product four", "€18"],
    ];
    return k.section({ name: "Products" }, [
      k.intro(c.title ?? "In the shop", c.body, {}),
      k.grid(
        "Product grid",
        4,
        items.map(([name = "", price = ""], i) =>
          k.card(
            `Product ${name}`,
            [
              picture(k, ctx, `Picture of ${name}`, c.arts?.[i % c.arts.length], { ratio: "1/1" }),
              k.heading(name, 3, "h3"),
              k.text(price, { weight: 700 }),
              k.button(c.primary?.[0] ?? "Order", {
                variant: "secondary",
                href: c.primary?.[1] ?? "#",
              }),
            ],
            { gap: 12 },
          ),
        ),
        { gap: 24 },
      ),
    ]);
  },
};

export const menuList: PatternDefinition = {
  id: "menu-list",
  name: "Price list in two columns",
  category: "pricing",
  description: "Dishes or services with a short note and a price.",
  keywords: ["menu", "restaurant", "services", "price list", "food"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["First dish", "What is in it", "€9"],
      ["Second dish", "What is in it", "€14"],
      ["Third dish", "What is in it", "€18"],
      ["Fourth dish", "What is in it", "€8"],
    ];
    return k.section({ name: "Menu", align: "center" }, [
      k.intro(c.title ?? "The menu", c.body, { align: "center" }),
      k.grid(
        "Menu columns",
        2,
        items.map(([name = "", note = "", price = ""]) =>
          k.stack(
            `Dish ${name}`,
            8,
            [
              k.row(
                "Dish line",
                [k.heading(name, 3, "h3"), k.text(price, { weight: 700, tag: "span" })],
                {
                  justify: "space-between",
                },
              ),
              k.text(note, { color: "muted" }),
              k.divider(),
            ],
            { extra: { alignItems: "stretch" } },
          ),
        ),
        { gap: 32 },
      ),
    ]);
  },
};

export const timeline: PatternDefinition = {
  id: "timeline",
  name: "Timeline",
  category: "features",
  description: "Dated steps one under another, for a history, a process or a programme.",
  keywords: ["timeline", "history", "process", "steps", "schedule"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["Week 1", "Listen", "We learn how you work today."],
      ["Week 3", "Shape", "We agree what to make first."],
      ["Week 8", "Launch", "It goes live and we watch it closely."],
    ];
    return k.section({ name: "Timeline", tone: "surface" }, [
      k.intro(c.title ?? "How it goes", c.body, {
        ...((c.eyebrow || !c.title) && { eyebrow: c.eyebrow ?? "Timeline" }),
      }),
      k.frame(
        "Steps",
        {
          base: {
            display: "flex",
            flexDirection: "column",
            gap: k.space(32),
            width: "100%",
            maxWidth: 860,
          },
        },
        items.map(([when = "", title = "", note = ""]) =>
          k.stack(
            `Step ${title}`,
            8,
            [
              k.divider(),
              k.text(when, { role: "label", color: "accent", tag: "span" }),
              k.heading(title, 3, "h3"),
              k.text(note, { color: "muted" }),
            ],
            { extra: { alignItems: "stretch" } },
          ),
        ),
      ),
    ]);
  },
};

export const teamGrid: PatternDefinition = {
  id: "team-grid",
  name: "Team",
  category: "team",
  description: "People with portrait, name and role.",
  keywords: ["team", "people", "about", "staff", "volunteers"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["Alex Moreau", "Founder"],
      ["Sam Okafor", "Design"],
      ["Priya Nair", "Operations"],
      ["Jonas Weber", "Support"],
    ];
    return k.section({ name: "Team", align: "center" }, [
      k.intro(c.title ?? "The people behind it", c.body, { align: "center" }),
      k.grid(
        "People",
        4,
        items.map(([name = "", role = ""], i) =>
          k.stack(
            `Person ${name}`,
            12,
            [
              picture(k, ctx, `Portrait of ${name}`, c.arts?.[i % c.arts.length], {
                ratio: "1/1",
                style: { width: 160 },
              }),
              k.heading(name, 3, "h3", { align: "center" }),
              k.text(role, { color: "muted", align: "center" }),
            ],
            { align: "center" },
          ),
        ),
        { gap: 32 },
      ),
    ]);
  },
};

export const comparisonTable: PatternDefinition = {
  id: "comparison-table",
  name: "Comparison table",
  category: "features",
  description: "Your offer beside the usual alternative, row by row.",
  keywords: ["comparison", "versus", "table", "plans", "difference"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["", "With us", "The usual way"],
      ["Setup", "One afternoon", "Several weeks"],
      ["Updates", "Included", "Charged each time"],
      ["Your data", "Export any time", "On request"],
    ];
    return k.section({ name: "Comparison", align: "center" }, [
      k.intro(c.title ?? "How we compare", c.body, { align: "center" }),
      k.frame(
        "Table",
        {
          base: {
            display: "flex",
            flexDirection: "column",
            gap: k.space(12),
            width: "100%",
            maxWidth: 900,
          },
        },
        items.map((cells, row) =>
          k.stack(
            `Row ${row + 1}`,
            12,
            [
              k.grid(
                "Cells",
                3,
                cells.map((cell) => k.text(cell || "Feature", { weight: row === 0 ? 700 : 400 })),
                { tabletCols: 1, gap: 16 },
              ),
              k.divider(),
            ],
            { extra: { alignItems: "stretch" } },
          ),
        ),
      ),
    ]);
  },
};

export const docsArticle: PatternDefinition = {
  id: "docs-article",
  name: "Documentation article",
  category: "features",
  description: "A list of topics beside an article with headed sections.",
  keywords: ["documentation", "docs", "article", "guide", "sidebar"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const topics: readonly Link[] = c.links ?? [
      ["Getting started", "#"],
      ["Concepts", "#"],
      ["Guides", "#"],
      ["Reference", "#"],
    ];
    const parts = c.items ?? [
      ["Before you begin", "List what a reader needs to have ready."],
      ["Install", "Give the exact steps, one at a time."],
      ["Check that it works", "Describe what success looks like."],
    ];
    return k.section({ name: "Documentation" }, [
      k.grid(
        "Docs columns",
        4,
        [
          k.stack("Topics", 12, [
            k.text("On this site", { role: "label", color: "muted", tag: "span" }),
            ...topics.map(([label, href]) => k.link(label, href, { role: "body", color: "text" })),
          ]),
          k.frame(
            "Article",
            {
              base: {
                display: "flex",
                flexDirection: "column",
                gap: k.space(24),
                gridColumnSpan: 3,
              },
              tablet: { gridColumnSpan: 1 },
              mobile: { gridColumnSpan: 1 },
            },
            [
              k.heading(c.title ?? "Getting started", 2, "h2"),
              k.text(c.body ?? "A short statement of what this page helps you do.", {
                color: "muted",
              }),
              ...parts.map(([title = "", text = ""], i) =>
                k.stack(`Part ${title}`, 8, [
                  k.heading(`${i + 1}. ${title}`, 3, "h3"),
                  k.text(text, {}),
                ]),
              ),
            ],
          ),
        ],
        { gap: 48 },
      ),
    ]);
  },
};

export const iconList: PatternDefinition = {
  id: "icon-list",
  name: "Features, icon list",
  category: "features",
  description: "A heading beside a column of short points with icons.",
  keywords: ["features", "icons", "list", "values", "impact"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["First point", "One sentence that makes it concrete.", "check"],
      ["Second point", "One sentence that makes it concrete.", "clock"],
      ["Third point", "One sentence that makes it concrete.", "heart"],
    ];
    return k.section({ name: "Highlights" }, [
      k.grid(
        "Highlight columns",
        2,
        [
          k.intro(c.title ?? "What you can count on", c.body, { eyebrow: c.eyebrow ?? "Why us" }),
          k.stack(
            "Points",
            32,
            items.map(([title = "", note = "", icon]) =>
              k.row(
                `Point ${title}`,
                [
                  glyph(k, ctx, icon),
                  k.stack("Point text", 4, [
                    k.heading(title, 3, "h3"),
                    k.text(note, { color: "muted" }),
                  ]),
                ],
                { align: "flex-start", gap: 20 },
              ),
            ),
          ),
        ],
        { gap: 64 },
      ),
    ]);
  },
};

export const newsletter: PatternDefinition = {
  id: "newsletter",
  name: "Newsletter sign-up",
  category: "cta",
  description: "An invitation to subscribe, with a button that opens an email.",
  keywords: ["newsletter", "subscribe", "email", "updates", "sign up"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    return k.section({ name: "Newsletter", tone: "surface", align: "center", gap: 24 }, [
      k.heading(c.title ?? "One useful letter a month", 2, "h2", { align: "center" }),
      k.text(c.body ?? "News and notes, no more often than that. Unsubscribe with one reply.", {
        color: "muted",
        align: "center",
        maxWidth: 520,
      }),
      k.button(c.primary?.[0] ?? "Subscribe by email", {
        href: c.primary?.[1] ?? "mailto:hello@example.com?subject=Subscribe",
      }),
    ]);
  },
};

export const footerSimple: PatternDefinition = {
  id: "footer-simple",
  name: "Footer, one line",
  category: "footer",
  description: "Brand, a row of links and a legal line.",
  keywords: ["footer", "minimal", "links"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    return k.section({ name: "Footer", tag: "footer", gap: 24 }, [
      k.divider(),
      k.row(
        "Footer line",
        [
          k.text(`© ${c.brand ?? "Your company"}`, { role: "small", color: "muted" }),
          k.wrap(
            "Footer links",
            (
              c.links ?? [
                ["Terms", "#"],
                ["Privacy", "#"],
              ]
            ).map(([label, href]) => k.link(label, href, { color: "text" })),
            { gap: 24 },
          ),
        ],
        { justify: "space-between" },
      ),
    ]);
  },
};

export const footerStatement: PatternDefinition = {
  id: "footer-statement",
  name: "Footer, statement",
  category: "footer",
  description: "A closing sentence in large type on a solid ground, then the links.",
  keywords: ["footer", "statement", "bold", "closing"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    return k.section({ name: "Footer", tag: "footer", tone: "accent", gap: 40 }, [
      k.heading(c.title ?? "Let us make something good", 2, "h2", { maxWidth: 800 }),
      k.wrap(
        "Footer links",
        (c.links ?? [["Email us", "mailto:hello@example.com"]]).map(([label, href]) =>
          k.link(label, href, { role: "body" }),
        ),
        { gap: 32 },
      ),
      k.text(`© ${c.brand ?? "Your company"}. All rights reserved.`, { role: "small" }),
    ]);
  },
};

export const MORE_PATTERNS = [
  heroPoster,
  heroVisual,
  heroProfile,
  heroEditorial,
  galleryGrid,
  productGrid,
  menuList,
  timeline,
  teamGrid,
  comparisonTable,
  docsArticle,
  iconList,
  newsletter,
  footerSimple,
  footerStatement,
] as const;
