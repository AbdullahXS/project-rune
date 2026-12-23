import { createKit } from "../kit.ts";
import type { PatternDefinition } from "../types.ts";

export const navHeader: PatternDefinition = {
  id: "nav-header",
  name: "Header with navigation",
  category: "navigation",
  description: "Brand name, a row of page links and a primary action. Stacks on small screens.",
  keywords: ["header", "navbar", "navigation", "menu", "top bar"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    const links = (
      c.links ?? ["Product", "Pricing", "About", "Contact"].map((l) => [l, "#"] as const)
    ).map(([label, href]) => k.link(label, href, { role: "body", color: "text" }));
    const section = k.section({ name: "Header", tag: "header", gap: 0 }, [
      k.row(
        "Header bar",
        [
          k.link(c.brand ?? "Your brand", "/", { role: "h3", color: "text" }),
          k.wrap("Navigation links", links, { gap: 32 }),
          k.button(c.primary?.[0] ?? "Get started", { href: c.primary?.[1] ?? "#" }),
        ],
        { justify: "space-between", gap: 24 },
      ),
    ]);
    // A header is a slim band, not a full content section.
    const pad = dna.layout.gutter;
    section.style = {
      ...section.style,
      base: { ...section.style?.base, paddingTop: pad, paddingBottom: pad },
      tablet: { paddingTop: pad, paddingBottom: pad },
      mobile: { ...section.style?.mobile, paddingTop: 16, paddingBottom: 16 },
    };
    return section;
  },
};

export const NAVIGATION_PATTERNS = [navHeader] as const;
