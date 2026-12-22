import { createKit } from "../kit.ts";
import type { PatternDefinition } from "../types.ts";

const COLUMNS: [string, string[]][] = [
  ["Product", ["Features", "Pricing", "Changelog"]],
  ["Company", ["About", "Careers", "Contact"]],
  ["Resources", ["Help centre", "Guides", "Privacy policy"]],
];

export const footerColumns: PatternDefinition = {
  id: "footer-columns",
  name: "Footer with link columns",
  category: "footer",
  description: "Brand blurb, three link columns and a legal row. One column on mobile.",
  keywords: ["footer", "links", "legal", "copyright", "sitemap"],
  build({ dna }) {
    const k = createKit(dna);
    return k.section({ name: "Footer", tag: "footer", tone: "surface", gap: 48 }, [
      k.grid(
        "Footer columns",
        4,
        [
          k.stack("Footer brand", 12, [
            k.link("Your brand", "/", { role: "h3", color: "text" }),
            k.text("A short line about what you do and who it is for.", {
              role: "small",
              color: "muted",
              maxWidth: 280,
            }),
          ]),
          ...COLUMNS.map(([title, links]) =>
            k.stack(`Footer ${title}`, 12, [
              k.text(title, { role: "label", color: "muted", tag: "span" }),
              ...links.map((label) => k.link(label, "#", { role: "small", color: "text" })),
            ]),
          ),
        ],
        { gap: 32 },
      ),
      k.divider(),
      k.row(
        "Legal row",
        [
          k.text("© Your company. All rights reserved.", { role: "small", color: "muted" }),
          k.wrap("Legal links", [
            k.link("Terms", "#", { color: "muted" }),
            k.link("Privacy", "#", { color: "muted" }),
          ]),
        ],
        { justify: "space-between" },
      ),
    ]);
  },
};

export const FOOTER_PATTERNS = [footerColumns] as const;
