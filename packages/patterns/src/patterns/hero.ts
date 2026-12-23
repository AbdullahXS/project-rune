import { createKit } from "../kit.ts";
import type { PatternDefinition } from "../types.ts";
import { picture } from "./shared.ts";

export const heroCentered: PatternDefinition = {
  id: "hero-centered",
  name: "Hero, centered",
  category: "hero",
  description: "Centered headline, supporting text, two actions and a wide product image.",
  keywords: ["hero", "landing", "headline", "centered", "banner"],
  build(ctx) {
    const { dna, content: c = {} } = ctx;
    const k = createKit(dna);
    return k.section({ name: "Hero", gap: 32, align: "center" }, [
      k.stack(
        "Hero copy",
        24,
        [
          k.text(c.eyebrow ?? "Now in early access", {
            role: "label",
            color: "accent",
            align: "center",
            tag: "span",
          }),
          k.heading(c.title ?? "A clear headline that says what you offer", 1, "display", {
            align: "center",
            maxWidth: 880,
          }),
          k.text(
            c.body ??
              "Describe who this is for and the main benefit in one or two sentences. Keep it specific and easy to scan.",
            { color: "muted", align: "center", maxWidth: 640 },
          ),
        ],
        { align: "center" },
      ),
      k.wrap(
        "Hero actions",
        [
          k.button(c.primary?.[0] ?? "Get started", { href: c.primary?.[1] ?? "#" }),
          k.button(c.secondary?.[0] ?? "Learn more", {
            variant: "secondary",
            href: c.secondary?.[1] ?? "#",
          }),
        ],
        {
          justify: "center",
        },
      ),
      picture(k, ctx, "Screenshot of the product showing the main dashboard", c.art, {
        ratio: "16/9",
        radius: 16,
      }),
    ]);
  },
};

export const heroSplit: PatternDefinition = {
  id: "hero-split",
  name: "Hero, text and image",
  category: "hero",
  description:
    "Headline and actions on the left, product image on the right. One column on mobile.",
  keywords: ["hero", "split", "two column", "image", "landing"],
  build(ctx) {
    const { dna, content: c = {} } = ctx;
    const k = createKit(dna);
    return k.section({ name: "Hero" }, [
      k.grid(
        "Hero columns",
        2,
        [
          k.stack("Hero copy", 24, [
            k.text(c.eyebrow ?? "Built for busy teams", {
              role: "label",
              color: "accent",
              tag: "span",
            }),
            k.heading(c.title ?? "A clear headline that says what you offer", 1, "h1", {
              maxWidth: 560,
            }),
            k.text(
              c.body ??
                "Describe who this is for and the main benefit in one or two sentences. Keep it specific and easy to scan.",
              { color: "muted", maxWidth: 520 },
            ),
            k.wrap("Hero actions", [
              k.button(c.primary?.[0] ?? "Get started", { href: c.primary?.[1] ?? "#" }),
              k.button(c.secondary?.[0] ?? "See how it works", {
                variant: "secondary",
                href: c.secondary?.[1] ?? "#",
              }),
            ]),
          ]),
          picture(k, ctx, "Illustration of the product being used by a small team", c.art, {
            ratio: "4/3",
          }),
        ],
        { gap: 48, align: "center" },
      ),
    ]);
  },
};

export const HERO_PATTERNS = [heroCentered, heroSplit] as const;
