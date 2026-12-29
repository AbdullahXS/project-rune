/** Sections that live from photographs: a full-bleed opening, a wall, a story and rooms to choose. */
import type { NodeSpec, StyleProps } from "@rune/document";
import { createKit, type Kit, styleSet } from "../kit.ts";
import { padding } from "../scene.ts";
import type { PatternContext, PatternDefinition } from "../types.ts";

/** A photograph of the app when the caller can store it, otherwise an empty picture to fill. */
export function photo(
  k: Kit,
  ctx: PatternContext,
  i: number,
  alt: string,
  style: { base: StyleProps; tablet?: StyleProps; mobile?: StyleProps },
): NodeSpec {
  const key = ctx.content?.photos?.[i];
  const assetId = key ? (ctx.assets?.picture?.(key) ?? null) : null;
  return {
    type: "image",
    props: { assetId },
    a11y: { alt },
    style: styleSet({
      ...style,
      base: {
        width: "100%",
        maxWidth: "100%",
        objectFit: "cover",
        backgroundColor: k.color("surface"),
        ...style.base,
      },
    }),
  };
}

const fullWidth = (section: NodeSpec): NodeSpec => ({
  ...section,
  style: {
    ...section.style,
    base: { ...section.style?.base, paddingLeft: 0, paddingRight: 0, paddingTop: 0 },
    ...(section.style?.tablet && { tablet: { ...section.style.tablet, paddingTop: 0 } }),
    ...(section.style?.mobile && {
      mobile: { ...section.style.mobile, paddingLeft: 0, paddingRight: 0, paddingTop: 0 },
    }),
  },
});

export const heroPhoto: PatternDefinition = {
  id: "hero-photo",
  name: "Hero, photograph to the edges",
  category: "hero",
  description:
    "A photograph as wide as the window; the headline stands on a card that cuts into it.",
  keywords: ["hero", "photo", "full width", "hotel", "travel", "place"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const section = k.section({ name: "Hero", gap: 0 }, [
      photo(k, ctx, 0, c.items?.[0]?.[0] ?? "The place, as wide as the window", {
        base: { height: 620 },
        tablet: { height: 460 },
        mobile: { height: 320 },
      }),
      k.frame(
        "Card",
        {
          base: {
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: k.space(24),
            width: "62%",
            marginTop: -170,
            marginLeft: "auto",
            ...padding(56),
            position: "relative",
            backgroundColor: k.color("bg"),
          },
          tablet: { width: "80%", marginTop: -110, ...padding(40) },
          mobile: { width: "100%", marginTop: 0, ...padding(20), paddingTop: 32 },
        },
        [
          k.text(c.eyebrow ?? "Where it is", { role: "label", color: "accent", tag: "span" }),
          k.heading(c.title ?? "One plain sentence about the place", 1, "display"),
          k.text(c.body ?? "Say who comes here and why they come back.", {
            color: "muted",
            maxWidth: 520,
          }),
          k.wrap("Actions", [
            k.button(c.primary?.[0] ?? "Get started", { href: c.primary?.[1] ?? "#" }),
            ...(c.secondary
              ? [k.button(c.secondary[0], { variant: "secondary", href: c.secondary[1] })]
              : []),
          ]),
        ],
      ),
    ]);
    const container = section.children?.[0];
    if (container?.style?.base) container.style.base.maxWidth = "100%";
    return fullWidth(section);
  },
};

export const photoWall: PatternDefinition = {
  id: "photo-wall",
  name: "Photographs, wall",
  category: "gallery",
  description: "Five photographs of different sizes that close to one block.",
  keywords: ["gallery", "photos", "mosaic", "wall", "pictures"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const alts = c.items?.map(([alt = "Photograph"]) => alt) ?? [];
    // Two wide ones above three narrower ones.
    const cell = (i: number): NodeSpec => {
      const upper = i < 2;
      return photo(k, ctx, i, alts[i] ?? `Photograph ${i + 1}`, {
        base: { height: upper ? 320 : 250, gridColumnSpan: upper ? 3 : 2 },
        tablet: { height: upper ? 230 : 180 },
        mobile: { height: i === 0 ? 280 : 200, gridColumnSpan: 1 },
      });
    };
    return k.section({ name: "Photographs", gap: 32 }, [
      ...(c.title ? [k.heading(c.title, 2, "h1", { maxWidth: 640 })] : []),
      k.frame(
        "Wall",
        {
          base: { display: "grid", gridColumns: 6, gap: 12 },
          mobile: { gridColumns: 1 },
        },
        [0, 1, 2, 3, 4].map(cell),
      ),
      ...(c.body ? [k.text(c.body, { color: "muted", maxWidth: 560 })] : []),
    ]);
  },
};

export const photoStory: PatternDefinition = {
  id: "photo-story",
  name: "Photograph and a story",
  category: "features",
  description: "A tall photograph next to a headline, two paragraphs and a short list of facts.",
  keywords: ["story", "about", "photo", "text", "facts"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const facts = c.items ?? [
      ["1911", "The year it began"],
      ["Nine", "People who look after it"],
    ];
    return k.section({ name: "Story", tone: "surface" }, [
      k.frame(
        "Story columns",
        {
          base: {
            display: "grid",
            gridTemplateColumns: [
              { min: 0, max: { fr: 5 } },
              { min: 0, max: { fr: 6 } },
            ],
            gap: 72,
            alignItems: "center",
          },
          tablet: { gap: 40 },
          mobile: { gridTemplateColumns: [{ min: 0, max: { fr: 1 } }], gap: 32 },
        },
        [
          photo(k, ctx, 0, c.eyebrow ?? "The place itself", { base: { aspectRatio: "4/5" } }),
          k.stack("Story", 24, [
            k.heading(c.title ?? "How this began", 2, "h1", { maxWidth: 560 }),
            k.text(c.body ?? "Two or three sentences only you could write.", { maxWidth: 520 }),
            k.frame(
              "Facts",
              { base: { display: "flex", flexDirection: "column", width: "100%", maxWidth: 520 } },
              facts.map(([what = "", why = ""]) =>
                k.frame(
                  what,
                  {
                    base: {
                      display: "flex",
                      gap: k.space(24),
                      alignItems: "baseline",
                      paddingTop: 16,
                      paddingBottom: 16,
                      borderTopWidth: 1,
                      borderTopStyle: "solid",
                      borderColor: k.color("border"),
                    },
                  },
                  [
                    k.frame("Fact", { base: { width: 120, flexShrink: 0 } }, [
                      k.heading(what, 3, "h3"),
                    ]),
                    k.text(why, { color: "muted" }),
                  ],
                ),
              ),
            ),
          ]),
        ],
      ),
    ]);
  },
};

export const photoCards: PatternDefinition = {
  id: "photo-cards",
  name: "Photographs to choose from",
  category: "gallery",
  description: "Tall photographs side by side, each with a name, a line and a price.",
  keywords: ["rooms", "cards", "photo", "price", "choose", "products"],
  build(ctx) {
    const k = createKit(ctx.dna);
    const c = ctx.content ?? {};
    const items = c.items ?? [
      ["First", "What is special about it", "€90"],
      ["Second", "What is special about it", "€110"],
      ["Third", "What is special about it", "€140"],
    ];
    return k.section({ name: "Choose" }, [
      k.row(
        "Title",
        [
          k.heading(c.title ?? "Choose one", 2, "h1", { maxWidth: 620 }),
          ...(c.body ? [k.text(c.body, { color: "muted", maxWidth: 320 })] : []),
        ],
        { justify: "space-between", gap: 32 },
      ),
      k.grid(
        "Cards",
        3,
        items.map(([name = "", note = "", price = ""], i) =>
          k.stack(
            name,
            16,
            [
              photo(k, ctx, i, `${name}: ${note}`, {
                base: { aspectRatio: i % 2 ? "4/5" : "1/1", marginTop: i % 2 ? 0 : 48 },
                mobile: { aspectRatio: "4/3", marginTop: 0 },
              }),
              k.row(name, [k.heading(name, 3, "h3"), k.text(price, { role: "h3" })], {
                justify: "space-between",
                gap: 16,
              }),
              k.text(note, { color: "muted" }),
            ],
            { extra: { alignItems: "stretch" } },
          ),
        ),
        { gap: 24 },
      ),
    ]);
  },
};

export const PHOTO_PATTERNS: readonly PatternDefinition[] = [
  heroPhoto,
  photoWall,
  photoStory,
  photoCards,
];
