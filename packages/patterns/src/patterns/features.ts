import { createKit } from "../kit.ts";
import type { PatternDefinition } from "../types.ts";

export const featuresGrid: PatternDefinition = {
  id: "features-grid",
  name: "Features, three-up",
  category: "features",
  description: "Section heading and three feature cards with icon, title and description.",
  keywords: ["features", "benefits", "grid", "cards", "three columns", "services"],
  build({ dna }) {
    const k = createKit(dna);
    const items: [string, string][] = [
      ["Plan together", "Keep every task, note and deadline in one shared place so nothing slips."],
      [
        "Move faster",
        "Automate the repetitive steps and spend your time on the work that matters.",
      ],
      ["Stay in control", "See progress at a glance and adjust the plan as priorities change."],
    ];
    return k.section({ name: "Features" }, [
      k.intro(
        "Everything you need to get started",
        "A short overview of the main things your product helps people do.",
        { align: "center", eyebrow: "Features" },
      ),
      k.grid(
        "Feature cards",
        3,
        items.map(([title, body]) =>
          k.card(
            `Feature ${title}`,
            [k.icon("surface"), k.heading(title, 3, "h3"), k.text(body, { color: "muted" })],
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
  build({ dna }) {
    const k = createKit(dna);
    const copy = (title: string, body: string, points: string[]) =>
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
    return k.section({ name: "Feature showcase", tone: "surface", gap: 64 }, [
      k.grid(
        "Feature row one",
        2,
        [
          copy(
            "Everything in one workspace",
            "Bring your plans, files and conversations together so the whole team works from the same page.",
            [
              "Shared boards and timelines",
              "Comments next to the work",
              "Search across everything",
            ],
          ),
          k.image("Screenshot of the shared workspace with a project board", { fill: "border" }),
        ],
        { gap: 48, align: "center" },
      ),
      k.grid(
        "Feature row two",
        2,
        [
          k.image("Screenshot of the reporting view with weekly progress charts", {
            fill: "border",
          }),
          copy(
            "Clear reports without the busywork",
            "See how projects are tracking and share an update in a few clicks instead of a few hours.",
            [
              "Automatic weekly summaries",
              "Export to share with anyone",
              "Filters that remember your view",
            ],
          ),
        ],
        { gap: 48, align: "center" },
      ),
    ]);
  },
};

export const FEATURE_PATTERNS = [featuresGrid, featureSplit] as const;
