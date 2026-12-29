import { createKit } from "../kit.ts";
import type { PatternDefinition } from "../types.ts";
import { glyph, picture } from "./shared.ts";

export const featuresGrid: PatternDefinition = {
  id: "features-grid",
  name: "Features, three-up",
  category: "features",
  description: "Section heading and three feature cards with icon, title and description.",
  keywords: ["features", "benefits", "grid", "cards", "three columns", "services"],
  build(ctx) {
    const { dna, content: c = {} } = ctx;
    const k = createKit(dna);
    const items: readonly (readonly string[])[] = c.items ?? [
      [
        "Plan together",
        "Keep every task, note and deadline in one shared place so nothing slips.",
        "layers",
      ],
      [
        "Move faster",
        "Automate the repetitive steps and spend your time on the work that matters.",
        "zap",
      ],
      [
        "Stay in control",
        "See progress at a glance and adjust the plan as priorities change.",
        "chart-column",
      ],
    ];
    return k.section({ name: "Features" }, [
      k.intro(
        c.title ?? "Everything you need to get started",
        c.body ??
          (c.title
            ? undefined
            : "A short overview of the main things your product helps people do."),
        { align: "center", eyebrow: c.eyebrow ?? "Features" },
      ),
      k.grid(
        "Feature cards",
        3,
        items.map(([title = "", body = "", icon]) =>
          k.card(
            `Feature ${title}`,
            [glyph(k, ctx, icon), k.heading(title, 3, "h3"), k.text(body, { color: "muted" })],
            { tone: "bg" },
          ),
        ),
      ),
    ]);
  },
};

export const featureSplit: PatternDefinition = {
  id: "feature-split",
  name: "Features, alternating text and image",
  category: "features",
  description: "Two feature rows, each with text beside an image; the image side alternates.",
  keywords: ["feature", "split", "alternating", "image", "zigzag", "showcase"],
  build(ctx) {
    const { dna, content: c = {} } = ctx;
    const k = createKit(dna);
    const copy = (title: string, body: string, points: readonly string[]) =>
      k.stack("Feature copy", 16, [
        k.heading(title, 2, "h2"),
        k.text(body, { color: "muted", maxWidth: 520 }),
        k.frame(
          "Feature points",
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
          points.map((p) => k.text(p, { tag: "li" })),
          "ul",
        ),
      ]);
    /** Items are rows of title, text, then any number of bullet points. */
    const row = (i: number, fallback: string[]) => {
      const [title = "", body = "", ...points] = c.items?.[i] ?? fallback;
      return [title, body, points] as const;
    };
    const first = row(0, [
      "Everything in one workspace",
      "Bring your plans, files and conversations together so the whole team works from the same page.",
      "Shared boards and timelines",
      "Comments next to the work",
      "Search across everything",
    ]);
    const second = row(1, [
      "Clear reports without the busywork",
      "See how projects are tracking and share an update in a few clicks instead of a few hours.",
      "Automatic weekly summaries",
      "Export to share with anyone",
      "Filters that remember your view",
    ]);
    return k.section({ name: "Feature showcase", tone: "surface", gap: 64 }, [
      k.grid(
        "Feature row one",
        2,
        [
          copy(...first),
          picture(k, ctx, "Screenshot of the shared workspace with a project board", c.arts?.[0], {
            fill: "border",
          }),
        ],
        { gap: 48, align: "center" },
      ),
      k.grid(
        "Feature row two",
        2,
        [
          picture(
            k,
            ctx,
            "Screenshot of the reporting view with weekly progress charts",
            c.arts?.[1],
            {
              fill: "border",
            },
          ),
          copy(...second),
        ],
        { gap: 48, align: "center" },
      ),
    ]);
  },
};

export const FEATURE_PATTERNS = [featuresGrid, featureSplit] as const;
