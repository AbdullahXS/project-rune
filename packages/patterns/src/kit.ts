import type { NodeSpec, StyleProps, StyleSet, VisualDNA } from "@rune/document";
import { contrastRatio } from "@rune/presets";

type Tok = { token: string };

export type ColorName = "bg" | "surface" | "text" | "muted" | "accent" | "onAccent" | "border";
export type Tone = "bg" | "surface" | "accent";

/** Per-breakpoint style input. Undefined values are dropped, so a missing token just omits the property. */
export interface Responsive {
  base: StyleProps;
  tablet?: StyleProps;
  mobile?: StyleProps;
  hover?: StyleProps;
}

const clean = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function styleSet(r: Responsive): Partial<StyleSet> {
  const out: Partial<StyleSet> = { base: clean(r.base) };
  for (const key of ["tablet", "mobile", "hover"] as const) {
    const value = r[key];
    if (!value) continue;
    const cleaned = clean(value);
    if (Object.keys(cleaned).length > 0) out[key] = cleaned;
  }
  return out;
}

/** Which colour roles to try, in order. The first role present in the DNA wins. */
const COLOR_ROLES: Record<ColorName, readonly string[]> = {
  bg: ["bg"],
  surface: ["surface", "bg"],
  text: ["text"],
  muted: ["muted", "text"],
  accent: ["accent", "text"],
  onAccent: ["on-accent", "bg"],
  border: ["border", "muted", "text"],
};

const TEXT_SIZES: Record<string, number> = {
  display: 64,
  h1: 48,
  h2: 36,
  h3: 24,
  body: 17,
  small: 14,
  label: 13,
};
/** One step smaller on mobile. */
const MOBILE_STEP: Record<string, string> = { display: "h1", h1: "h2", h2: "h3" };

const SHADOW_ORDER = ["sm", "md", "lg"] as const;

export type TextRole = "display" | "h1" | "h2" | "h3" | "body" | "small" | "label";
export type Align = "start" | "center";

export interface SectionOptions {
  name: string;
  tag?: "section" | "header" | "footer";
  tone?: Tone;
  /** Gap between the section's direct content blocks, in px (snapped to the nearest space token). */
  gap?: number;
  align?: Align;
}

/** Builders that resolve every value against one DNA, falling back gracefully when a token is missing. */
export function createKit(dna: VisualDNA) {
  const color = (name: ColorName): Tok | undefined => {
    for (const role of COLOR_ROLES[name]) {
      const hit = Object.entries(dna.color).find(([key, c]) => c.role === role || key === role);
      if (hit) return { token: `color.${hit[0]}` };
    }
    return undefined;
  };

  /** The accent colour where it reads as small text, otherwise the text colour. */
  const accentInk = (): Tok | undefined => {
    const value = (name: ColorName) => dna.color[color(name)?.token.slice(6) ?? ""]?.value;
    const accent = value("accent");
    const reads = (["bg", "surface"] as const).every((on) => {
      const behind = value(on);
      return accent && behind && contrastRatio(accent, behind) >= 4.5;
    });
    return reads ? color("accent") : color("text");
  };

  const nearest = (group: "space" | "radius", px: number): Tok | number => {
    const entries = Object.entries(dna[group]);
    let best: [string, number] | undefined;
    for (const entry of entries) {
      if (!best || Math.abs(entry[1] - px) < Math.abs(best[1] - px)) best = entry;
    }
    return best ? { token: `${group}.${best[0]}` } : px;
  };
  const space = (px: number) => nearest("space", px);
  const radius = (px: number) => nearest("radius", px);

  const textStyle = (role: TextRole): Tok | undefined => {
    if (Object.hasOwn(dna.text, role)) return { token: `text.${role}` };
    const target = TEXT_SIZES[role] ?? 17;
    let best: [string, number] | undefined;
    for (const [key, value] of Object.entries(dna.text)) {
      if (!best || Math.abs(value.size - target) < Math.abs(best[1] - target)) {
        best = [key, value.size];
      }
    }
    return best ? { token: `text.${best[0]}` } : undefined;
  };
  const mobileTextStyle = (role: TextRole): Tok | undefined => {
    const next = MOBILE_STEP[role];
    return next ? textStyle(next as TextRole) : undefined;
  };

  const shadow = (preferred: (typeof SHADOW_ORDER)[number]): Tok | undefined => {
    const keys = [preferred, ...SHADOW_ORDER];
    for (const key of keys) if (Object.hasOwn(dna.shadow, key)) return { token: `shadow.${key}` };
    const first = Object.keys(dna.shadow)[0];
    return first ? { token: `shadow.${first}` } : undefined;
  };

  const pad = dna.layout.sectionPadding;
  const gutter = dna.layout.gutter;
  const mobileGutter = Math.min(gutter, 20);

  const toneColor = (tone: Tone): Tok | undefined =>
    tone === "accent" ? color("accent") : color(tone);

  // ── structure ──────────────────────────────────────────────────────────────

  function frame(
    name: string,
    style: Responsive,
    children: NodeSpec[],
    tag?: "div" | "ul" | "li" | "article" | "figure",
  ): NodeSpec {
    return {
      type: "frame",
      name,
      ...(tag && { props: { tag } }),
      style: styleSet(style),
      children,
    };
  }

  function section(opts: SectionOptions, children: NodeSpec[]): NodeSpec {
    const tone = opts.tone ?? "bg";
    const gap = opts.gap ?? 48;
    const center = opts.align === "center";
    return {
      type: "section",
      name: opts.name,
      props: { tag: opts.tag ?? "section" },
      style: styleSet({
        base: {
          backgroundColor: toneColor(tone),
          color: tone === "accent" ? color("onAccent") : undefined,
          paddingTop: pad.desktop,
          paddingBottom: pad.desktop,
          paddingLeft: gutter,
          paddingRight: gutter,
        },
        tablet: { paddingTop: pad.tablet, paddingBottom: pad.tablet },
        mobile: {
          paddingTop: pad.mobile,
          paddingBottom: pad.mobile,
          paddingLeft: mobileGutter,
          paddingRight: mobileGutter,
        },
      }),
      children: [
        frame(
          "Container",
          {
            base: {
              display: "flex",
              flexDirection: "column",
              alignItems: center ? "center" : "stretch",
              gap: space(gap),
              width: "100%",
              maxWidth: dna.layout.maxWidth,
              marginLeft: "auto",
              marginRight: "auto",
            },
            mobile: { gap: space(Math.max(24, Math.round(gap * 0.75))) },
          },
          children,
        ),
      ],
    };
  }

  /** Vertical flex stack. */
  function stack(
    name: string,
    gapPx: number,
    children: NodeSpec[],
    opts: { align?: Align; tag?: "div" | "li" | "article" | "figure"; extra?: StyleProps } = {},
  ): NodeSpec {
    return frame(
      name,
      {
        base: {
          display: "flex",
          flexDirection: "column",
          alignItems: opts.align === "center" ? "center" : "flex-start",
          gap: space(gapPx),
          ...opts.extra,
        },
      },
      children,
      opts.tag,
    );
  }

  /** Equal-column grid that collapses: `cols` on desktop, `tabletCols` on tablet, one column on mobile. */
  function grid(
    name: string,
    cols: number,
    children: NodeSpec[],
    opts: { gap?: number; tabletCols?: number; align?: "stretch" | "center" } = {},
  ): NodeSpec {
    return frame(
      name,
      {
        base: {
          display: "grid",
          gridColumns: cols,
          gap: space(opts.gap ?? 24),
          alignItems: opts.align ?? "stretch",
          width: "100%",
        },
        tablet: { gridColumns: opts.tabletCols ?? (cols > 2 ? 2 : 1) },
        mobile: { gridColumns: 1 },
      },
      children,
    );
  }

  /** Horizontal flex row that stacks into a column on mobile. */
  function row(
    name: string,
    children: NodeSpec[],
    opts: {
      gap?: number;
      justify?: StyleProps["justifyContent"];
      align?: StyleProps["alignItems"];
      mobileAlign?: StyleProps["alignItems"];
    } = {},
  ): NodeSpec {
    return frame(
      name,
      {
        base: {
          display: "flex",
          flexDirection: "row",
          justifyContent: opts.justify ?? "flex-start",
          alignItems: opts.align ?? "center",
          gap: space(opts.gap ?? 16),
          width: "100%",
        },
        mobile: {
          flexDirection: "column",
          alignItems: opts.mobileAlign ?? "flex-start",
          justifyContent: "flex-start",
        },
      },
      children,
    );
  }

  /** Wrapping flex row (buttons, links, logos). Wraps instead of needing a mobile override. */
  function wrap(
    name: string,
    children: NodeSpec[],
    opts: {
      gap?: number;
      justify?: StyleProps["justifyContent"];
      align?: StyleProps["alignItems"];
    } = {},
  ): NodeSpec {
    return frame(
      name,
      {
        base: {
          display: "flex",
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: opts.justify ?? "flex-start",
          alignItems: opts.align ?? "center",
          gap: space(opts.gap ?? 16),
        },
      },
      children,
    );
  }

  /** Bordered card surface. */
  function card(
    name: string,
    children: NodeSpec[],
    opts: { tone?: "bg" | "surface"; highlight?: boolean; gap?: number } = {},
  ): NodeSpec {
    const highlight = opts.highlight === true;
    return frame(
      name,
      {
        base: {
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: space(opts.gap ?? 16),
          backgroundColor: color(opts.tone ?? "bg"),
          borderWidth: highlight ? 2 : 1,
          borderStyle: "solid",
          borderColor: highlight ? color("accent") : color("border"),
          borderRadius: radius(16),
          boxShadow: highlight ? shadow("md") : undefined,
          paddingTop: space(32),
          paddingBottom: space(32),
          paddingLeft: space(32),
          paddingRight: space(32),
        },
        mobile: {
          paddingTop: space(24),
          paddingBottom: space(24),
          paddingLeft: space(24),
          paddingRight: space(24),
        },
      },
      children,
      "article",
    );
  }

  // ── content ────────────────────────────────────────────────────────────────

  /** Centred text narrower than its container must also centre its box. */
  const centred = (opts: { align?: "left" | "center"; maxWidth?: number }) =>
    opts.align === "center" && opts.maxWidth !== undefined
      ? { marginLeft: "auto", marginRight: "auto" }
      : {};

  function heading(
    content: string,
    level: 1 | 2 | 3,
    visual: TextRole,
    opts: { align?: "left" | "center"; maxWidth?: number; color?: ColorName } = {},
  ): NodeSpec {
    return {
      type: "heading",
      props: { text: content, level },
      style: styleSet({
        base: {
          textStyle: textStyle(visual),
          textAlign: opts.align,
          maxWidth: opts.maxWidth,
          ...centred(opts),
          color: opts.color ? color(opts.color) : undefined,
        },
        mobile: { textStyle: mobileTextStyle(visual) },
      }),
    };
  }

  function text(
    content: string,
    opts: {
      role?: TextRole;
      color?: ColorName;
      align?: "left" | "center";
      maxWidth?: number;
      tag?: "p" | "span" | "small" | "blockquote" | "figcaption" | "li";
      mobileRole?: TextRole;
      weight?: number;
    } = {},
  ): NodeSpec {
    const role = opts.role ?? "body";
    return {
      type: "text",
      props: { text: content, ...(opts.tag && { tag: opts.tag }) },
      style: styleSet({
        base: {
          textStyle: textStyle(role),
          color: opts.color === "accent" ? accentInk() : opts.color ? color(opts.color) : undefined,
          textAlign: opts.align,
          maxWidth: opts.maxWidth,
          ...centred(opts),
          fontWeight: opts.weight,
        },
        mobile: { textStyle: opts.mobileRole ? textStyle(opts.mobileRole) : mobileTextStyle(role) },
      }),
    };
  }

  function button(
    label: string,
    opts: { variant?: "primary" | "secondary"; href?: string; inverse?: boolean } = {},
  ): NodeSpec {
    const variant = opts.variant ?? "primary";
    const inverse = opts.inverse === true;
    const primary = variant === "primary";
    const fill = primary ? (inverse ? color("onAccent") : color("accent")) : undefined;
    const ink = primary
      ? inverse
        ? color("accent")
        : color("onAccent")
      : inverse
        ? color("onAccent")
        : color("text");
    const outline = primary ? undefined : inverse ? color("onAccent") : color("text");
    return {
      type: "button",
      props: { label, href: opts.href ?? "#", variant },
      style: styleSet({
        base: {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: fill ?? "transparent",
          color: ink,
          textStyle: textStyle("label"),
          paddingTop: space(16),
          paddingBottom: space(16),
          paddingLeft: space(32),
          paddingRight: space(32),
          borderRadius: radius(10),
          borderWidth: primary ? 0 : 1,
          borderStyle: primary ? "none" : "solid",
          borderColor: outline,
          boxShadow: primary && !inverse ? shadow("sm") : undefined,
        },
        hover: { opacity: 0.9 },
      }),
      motion: { hover: { preset: "lift" } },
    };
  }

  function link(
    label: string,
    href: string,
    opts: { role?: TextRole; color?: ColorName } = {},
  ): NodeSpec {
    return {
      type: "link",
      props: { text: label, href },
      style: styleSet({
        base: {
          textStyle: textStyle(opts.role ?? "small"),
          color: opts.color ? color(opts.color) : undefined,
          textDecoration: "none",
        },
        hover: { textDecoration: "underline" },
      }),
    };
  }

  /** Image placeholder (no asset yet) with meaningful alt text. */
  function image(
    alt: string,
    opts: {
      ratio?: string;
      fill?: "surface" | "border";
      radius?: number;
      width?: number | string;
    } = {},
  ): NodeSpec {
    return {
      type: "image",
      props: { assetId: null },
      a11y: { alt },
      style: styleSet({
        base: {
          width: opts.width ?? "100%",
          maxWidth: "100%",
          aspectRatio: opts.ratio ?? "4/3",
          objectFit: "cover",
          backgroundColor: color(opts.fill ?? "surface"),
          borderRadius: radius(opts.radius ?? 16),
        },
      }),
    };
  }

  /** Decorative icon placeholder. */
  function icon(fill: "surface" | "border" = "surface"): NodeSpec {
    return {
      type: "icon",
      props: { assetId: null },
      a11y: { decorative: true },
      style: styleSet({
        base: {
          width: 44,
          height: 44,
          backgroundColor: color(fill),
          borderRadius: radius(10),
        },
      }),
    };
  }

  function divider(): NodeSpec {
    return {
      type: "divider",
      style: styleSet({
        base: { width: "100%", borderWidth: 1, borderStyle: "solid", borderColor: color("border") },
      }),
    };
  }

  /** Section header: optional eyebrow, h2 and intro paragraph. */
  function intro(
    title: string,
    body: string | undefined,
    opts: { align?: Align; eyebrow?: string } = {},
  ): NodeSpec {
    const center = opts.align === "center";
    const align = center ? "center" : "left";
    return stack(
      "Section intro",
      16,
      [
        ...(opts.eyebrow
          ? [text(opts.eyebrow, { role: "label", color: "accent", align, tag: "span" })]
          : []),
        heading(title, 2, "h2", { align, maxWidth: 720 }),
        ...(body ? [text(body, { color: "muted", align, maxWidth: 640 })] : []),
      ],
      { align: center ? "center" : "start" },
    );
  }

  return {
    dna,
    color,
    space,
    radius,
    textStyle,
    shadow,
    section,
    frame,
    stack,
    grid,
    row,
    wrap,
    card,
    heading,
    text,
    button,
    link,
    image,
    icon,
    divider,
    intro,
  };
}

export type Kit = ReturnType<typeof createKit>;
