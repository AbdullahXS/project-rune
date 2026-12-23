import { createKit } from "../kit.ts";
import type { PatternDefinition } from "../types.ts";

export const logosStrip: PatternDefinition = {
  id: "logos-strip",
  name: "Logo strip",
  category: "social-proof",
  description: "A short caption above a wrapping row of customer logo placeholders.",
  keywords: ["logos", "clients", "trusted by", "partners", "customers"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    // Named customers are set as wordmarks; otherwise empty frames wait for real logos.
    const logos = c.items
      ? c.items.map(([name = ""]) => k.text(name, { role: "h3", color: "muted", tag: "span" }))
      : [1, 2, 3, 4, 5].map((n) =>
          k.image(`Logo of example customer ${n}`, {
            ratio: "3/1",
            width: 128,
            radius: 6,
            fill: "border",
          }),
        );
    return k.section({ name: "Logo strip", tone: "surface", gap: 32, align: "center" }, [
      k.text(c.title ?? "Trusted by teams at example customers", {
        role: "small",
        color: "muted",
        align: "center",
      }),
      k.wrap("Logos", logos, { justify: "center", gap: 48 }),
    ]);
  },
};

export const statsRow: PatternDefinition = {
  id: "stats-row",
  name: "Stats row",
  category: "social-proof",
  description: "Four headline numbers with short labels. Two columns on tablet, one on mobile.",
  keywords: ["stats", "numbers", "metrics", "results", "kpi"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    const stats: readonly (readonly string[])[] = c.items ?? [
      ["10k+", "Active users"],
      ["99.9%", "Uptime over the last year"],
      ["24/7", "Support coverage"],
      ["4.8/5", "Average customer rating"],
    ];
    return k.section({ name: "Stats", gap: 48 }, [
      k.heading(c.title ?? "Results that speak for themselves", 2, "h2", {
        align: "center",
        maxWidth: 720,
      }),
      k.grid(
        "Stats grid",
        4,
        stats.map(([value = "", label = ""]) =>
          k.stack(
            `Stat ${label}`,
            8,
            [
              k.text(value, { role: "h1", color: "accent", tag: "span" }),
              k.text(label, { role: "small", color: "muted" }),
            ],
            { align: "start" },
          ),
        ),
        { gap: 32 },
      ),
    ]);
  },
};

const QUOTE =
  "The setup took an afternoon and the whole team was using it by the end of the week. It replaced three tools we had before.";

export const testimonialQuote: PatternDefinition = {
  id: "testimonial-quote",
  name: "Testimonial, single quote",
  category: "social-proof",
  description: "One large centered customer quote with the speaker's role.",
  keywords: ["testimonial", "quote", "review", "customer", "social proof"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    return k.section({ name: "Testimonial", tone: "surface", align: "center", gap: 32 }, [
      k.frame(
        "Quote",
        {
          base: {
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: k.space(24),
            maxWidth: 800,
          },
        },
        [
          k.text(`“${c.body ?? QUOTE}”`, { role: "h3", align: "center", tag: "blockquote" }),
          k.text(c.eyebrow ?? "Head of Operations, example customer", {
            role: "small",
            color: "muted",
            align: "center",
            tag: "figcaption",
          }),
        ],
        "figure",
      ),
    ]);
  },
};

export const testimonialsGrid: PatternDefinition = {
  id: "testimonials-grid",
  name: "Testimonials, three cards",
  category: "social-proof",
  description: "Three customer quotes in cards under a section heading. One column on mobile.",
  keywords: ["testimonials", "reviews", "quotes", "grid", "customers"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    const quotes: readonly (readonly string[])[] = c.items ?? [
      ["It cut the time we spend on reporting in half.", "Head of Operations, example customer"],
      [
        "Support answered within minutes and fixed our issue the same day.",
        "Founder, example customer",
      ],
      ["Our team adopted it without any training.", "Product Manager, example customer"],
    ];
    return k.section({ name: "Testimonials", tone: "surface" }, [
      k.intro(c.title ?? "What customers say", c.body, { align: "center" }),
      k.grid(
        "Testimonial cards",
        3,
        quotes.map(([quote = "", role = ""]) =>
          k.card(
            "Testimonial card",
            [
              k.text(`“${quote}”`, { tag: "blockquote" }),
              k.text(role, { role: "small", color: "muted", tag: "figcaption" }),
            ],
            { tone: "bg" },
          ),
        ),
      ),
    ]);
  },
};

export const SOCIAL_PROOF_PATTERNS = [
  logosStrip,
  statsRow,
  testimonialQuote,
  testimonialsGrid,
] as const;
