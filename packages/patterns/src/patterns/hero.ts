import { createKit } from "../kit.ts";
import type { PatternDefinition } from "../types.ts";

export const heroCentered: PatternDefinition = {
  id: "hero-centered",
  name: "Hero, centered",
  category: "hero",
  description: "Centered headline, supporting text, two actions and a wide product image.",
  keywords: ["hero", "landing", "headline", "centered", "banner"],
  build({ dna }) {
    const k = createKit(dna);
    return k.section({ name: "Hero", gap: 32, align: "center" }, [
      k.stack(
        "Hero copy",
        24,
        [
          k.text("Now in early access", {
            role: "label",
            color: "accent",
            align: "center",
            tag: "span",
          }),
          k.heading("A clear headline that says what you offer", 1, "display", {
            align: "center",
            maxWidth: 880,
          }),
          k.text(
            "Describe who this is for and the main benefit in one or two sentences. Keep it specific and easy to scan.",
            { color: "muted", align: "center", maxWidth: 640 },
          ),
        ],
        { align: "center" },
      ),
      k.wrap(
        "Hero actions",
        [k.button("Get started"), k.button("Learn more", { variant: "secondary" })],
        {
          justify: "center",
        },
      ),
      k.image("Screenshot of the product showing the main dashboard", {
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
  build({ dna }) {
    const k = createKit(dna);
    return k.section({ name: "Hero" }, [
      k.grid(
        "Hero columns",
        2,
        [
          k.stack("Hero copy", 24, [
            k.text("Built for busy teams", { role: "label", color: "accent", tag: "span" }),
            k.heading("A clear headline that says what you offer", 1, "h1", { maxWidth: 560 }),
            k.text(
              "Describe who this is for and the main benefit in one or two sentences. Keep it specific and easy to scan.",
              { color: "muted", maxWidth: 520 },
            ),
            k.wrap("Hero actions", [
              k.button("Get started"),
              k.button("See how it works", { variant: "secondary" }),
            ]),
          ]),
          k.image("Illustration of the product being used by a small team", { ratio: "4/3" }),
        ],
        { gap: 48, align: "center" },
      ),
    ]);
  },
};

export const HERO_PATTERNS = [heroCentered, heroSplit] as const;
