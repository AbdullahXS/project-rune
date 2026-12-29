import type { NodeSpec } from "@rune/document";
import { createKit } from "../kit.ts";
import type { PatternDefinition, SectionContent } from "../types.ts";

interface Tier {
  name: string;
  price: string;
  period: string;
  blurb: string;
  features: string[];
  cta: string;
  featured?: boolean;
}

const TIERS: Tier[] = [
  {
    name: "Starter",
    price: "$0",
    period: "per month",
    blurb: "For individuals trying things out.",
    features: ["1 project", "Basic reports", "Community support"],
    cta: "Start for free",
  },
  {
    name: "Team",
    price: "$24",
    period: "per user, per month",
    blurb: "For growing teams that need to collaborate.",
    features: [
      "Unlimited projects",
      "Advanced reports",
      "Priority email support",
      "Shared workspaces",
    ],
    cta: "Start free trial",
    featured: true,
  },
  {
    name: "Business",
    price: "$59",
    period: "per user, per month",
    blurb: "For organisations with extra security needs.",
    features: ["Everything in Team", "Single sign-on", "Audit log", "Dedicated onboarding"],
    cta: "Contact sales",
  },
];

/** Rows are name, price, period, blurb, action, then features; the second is highlighted. */
const tiersOf = (c: SectionContent): Tier[] =>
  c.items?.map(([name = "", price = "", period = "", blurb = "", cta = "", ...features], i) => ({
    name,
    price,
    period,
    blurb,
    cta,
    features,
    featured: i === 1,
  })) ?? TIERS;

export const pricingTiers: PatternDefinition = {
  id: "pricing-tiers",
  name: "Pricing, three tiers",
  category: "pricing",
  description:
    "Three plan cards with price, feature list and action; the middle plan is highlighted.",
  keywords: ["pricing", "plans", "tiers", "subscription", "cost"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    return k.section({ name: "Pricing", tone: "surface" }, [
      k.intro(
        c.title ?? "Simple, transparent pricing",
        c.body ??
          (c.title ? undefined : "Pick a plan that fits today and change it whenever you need to."),
        { align: "center" },
      ),
      k.grid(
        "Pricing cards",
        3,
        tiersOf(c).map((tier) =>
          k.card(
            `Plan ${tier.name}`,
            [
              ...(tier.featured
                ? [k.text("Most popular", { role: "label", color: "accent", tag: "span" })]
                : []),
              k.heading(tier.name, 3, "h3"),
              k.text(tier.blurb, { color: "muted" }),
              k.stack(
                "Price",
                4,
                [
                  k.text(tier.price, { role: "h1", tag: "span" }),
                  k.text(tier.period, { role: "small", color: "muted", tag: "span" }),
                ],
                { align: "start" },
              ),
              k.frame(
                "Plan features",
                {
                  base: {
                    display: "flex",
                    flexDirection: "column",
                    gap: k.space(8),
                    paddingLeft: k.space(24),
                    marginTop: 0,
                    marginBottom: 0,
                  },
                },
                tier.features.map((f) => k.text(f, { tag: "li" })),
                "ul",
              ),
              k.button(tier.cta, {
                variant: tier.featured ? "primary" : "secondary",
                href: c.primary?.[1] ?? "#",
              }),
            ],
            { tone: "bg", highlight: tier.featured === true, gap: 20 },
          ),
        ),
        { gap: 24, align: "stretch" },
      ),
    ]);
  },
};

const FAQS: [string, string][] = [
  [
    "How do I get started?",
    "Create an account, pick a template and invite your team. Most people are set up in under an hour.",
  ],
  [
    "Can I change plans later?",
    "Yes. You can upgrade or downgrade at any time and the change applies from your next billing date.",
  ],
  [
    "Is my data secure?",
    "Data is encrypted in transit and at rest, and you can export everything whenever you like.",
  ],
  [
    "Do you offer discounts for non-profits?",
    "Yes. Get in touch with a few details about your organisation and we will help.",
  ],
  [
    "How can I contact support?",
    "Email us any time. Paid plans include priority responses on business days.",
  ],
];

export const faqList: PatternDefinition = {
  id: "faq-list",
  name: "FAQ",
  category: "faq",
  description: "A heading and a stacked list of common questions with short answers.",
  keywords: ["faq", "questions", "answers", "help", "support"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    return k.section({ name: "FAQ", align: "center" }, [
      k.intro(
        c.title ?? "Frequently asked questions",
        c.body ?? (c.title ? undefined : "Quick answers to the things people ask most often."),
        {
          align: "center",
        },
      ),
      k.frame(
        "Questions",
        {
          base: {
            display: "flex",
            flexDirection: "column",
            gap: k.space(16),
            width: "100%",
            maxWidth: 800,
          },
        },
        (c.items ?? FAQS).map(([q = "", a = ""]) =>
          k.card("Question", [k.heading(q, 3, "h3"), k.text(a, { color: "muted" })], {
            tone: "bg",
            gap: 8,
          }),
        ),
      ),
    ]);
  },
};

export const ctaBand: PatternDefinition = {
  id: "cta-band",
  name: "Call to action band",
  category: "cta",
  description: "Full-width accent band with a headline and two actions. Stacks on mobile.",
  keywords: ["cta", "call to action", "banner", "signup", "band"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    return k.section({ name: "Call to action", tone: "accent", gap: 0 }, [
      k.row(
        "CTA content",
        [
          k.stack("CTA copy", 12, [
            k.heading(c.title ?? "Ready to get started?", 2, "h2", { maxWidth: 560 }),
            k.text(c.body ?? "Create your account in minutes. No credit card required.", {
              maxWidth: 520,
            }),
          ]),
          k.wrap("CTA actions", [
            k.button(c.primary?.[0] ?? "Get started", {
              inverse: true,
              href: c.primary?.[1] ?? "#",
            }),
            k.button(c.secondary?.[0] ?? "Talk to us", {
              variant: "secondary",
              inverse: true,
              href: c.secondary?.[1] ?? "#",
            }),
          ]),
        ],
        { justify: "space-between", gap: 32 },
      ),
    ]);
  },
};

/** An address stays on one line in its card; only one that is longer than any size allows may break. */
const fitting = (node: NodeSpec, fontSize: number | undefined): NodeSpec => ({
  ...node,
  style: {
    ...node.style,
    base: { ...node.style?.base, overflowWrap: "anywhere", ...(fontSize && { fontSize }) },
  },
});

export const contactBlock: PatternDefinition = {
  id: "contact-block",
  name: "Contact details",
  category: "contact",
  description: "Heading with email, phone and address cards. No form: links only.",
  keywords: ["contact", "email", "phone", "address", "reach us"],
  build({ dna, content: c = {} }) {
    const k = createKit(dna);
    const item = (label: string, value: string, href: string) =>
      k.card(
        `Contact ${label}`,
        [
          k.text(label, { role: "label", color: "muted", tag: "span" }),
          fitting(k.link(value, href, { role: "h3", color: "text" }), size),
        ],
        { tone: "bg", gap: 8 },
      );
    const items = c.items ?? [
      ["Email", "hello@example.com", "mailto:hello@example.com"],
      ["Phone", "+1 555 010 0199", "tel:+15550100199"],
      ["Visit", "123 Example Street, Sample City", "#"],
    ];
    // Three cards beside each other have about 300 px for the longest address or number.
    const longest = Math.max(
      ...items.map(([, value = ""]) => (/\s/.test(value) ? 0 : value.length)),
    );
    const size = longest > 20 ? Math.max(15, Math.floor(300 / (longest * 0.58))) : undefined;
    return k.section({ name: "Contact", tone: "surface" }, [
      k.intro(
        c.title ?? "Get in touch",
        c.body ??
          (c.title
            ? undefined
            : "Questions before you start? We usually reply within one business day."),
        { align: "center" },
      ),
      k.grid("Contact options", 3, [
        ...items.map(([label = "", value = "", href = "#"]) => item(label, value, href)),
      ]),
    ]);
  },
};

export const CONVERSION_PATTERNS = [pricingTiers, faqList, ctaBand, contactBlock] as const;
