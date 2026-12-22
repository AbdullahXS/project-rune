import type { NodeSpec } from "@rune/document";

const space = (k: string) => ({ token: `space.${k}` });

/** A hero-style section built only from design tokens, so it follows the project's identity. */
export const starterSection = (): NodeSpec => ({
  type: "section",
  name: "Hero",
  style: {
    base: {
      display: "flex",
      flexDirection: "column",
      alignItems: "flex-start",
      gap: space("md"),
      paddingTop: space("huge"),
      paddingBottom: space("huge"),
      paddingLeft: space("xl"),
      paddingRight: space("xl"),
    },
  },
  children: [
    {
      type: "heading",
      props: { text: "A clear headline for your page", level: 1 },
      style: { base: { textStyle: { token: "text.h1" } } },
    },
    {
      type: "text",
      props: { text: "Say what this is and who it is for in a sentence or two." },
      style: {
        base: { textStyle: { token: "text.body" }, color: { token: "color.muted" }, maxWidth: 560 },
      },
    },
    {
      type: "button",
      props: { label: "Get started", href: "#" },
      style: {
        base: {
          backgroundColor: { token: "color.accent" },
          color: { token: "color.onAccent" },
          textStyle: { token: "text.label" },
          paddingTop: space("sm"),
          paddingBottom: space("sm"),
          paddingLeft: space("lg"),
          paddingRight: space("lg"),
          borderRadius: { token: "radius.md" },
          borderWidth: 0,
        },
      },
    },
  ],
});
