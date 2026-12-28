/** What every insertable part is made of: its definition and the drawing helpers. */
import type { NodeSpec, StyleProps, VisualDNA } from "@rune/document";
import { type ColorName, createKit } from "./kit.ts";
import type { AssetSink } from "./types.ts";

export type BlockGroup = "ui" | "graphic";

export interface BlockDefinition {
  id: string;
  name: string;
  group: BlockGroup;
  category: string;
  keywords: string;
  /** Ids of the workspaces that show it first. Search finds it from every other one as well. */
  suits: readonly string[];
  /** Natural size in pixels before scaling. */
  width: number;
  height: number;
  build(ctx: BlockContext): NodeSpec;
}

export interface BlockContext {
  dna: VisualDNA;
  assets: AssetSink;
  /** Multiplies every length, so graphic elements suit large canvases. */
  scale?: number;
  /** Widest the part may be, in pixels. */
  maxWidth?: number;
}

/** Drawing helpers bound to one project's identity and scale. */
export function tools({ dna, assets, scale = 1, maxWidth }: BlockContext) {
  const kit = createKit(dna);
  const n = (v: number) => Math.round(v * scale);
  /** Letters keep a size the document allows, however small or large the canvas. */
  const type = (size: number) => Math.min(400, Math.max(6, n(size)));
  const color = (name: ColorName) => kit.color(name);
  const font = (key: "display" | "body"): StyleProps =>
    Object.hasOwn(dna.font, key) ? { fontFamily: { token: `font.${key}` } } : {};

  const box = (name: string, style: StyleProps, children: NodeSpec[] = []): NodeSpec => ({
    type: "frame",
    name,
    style: { base: style },
    children,
  });
  const col = (name: string, gap: number, children: NodeSpec[], style: StyleProps = {}) =>
    box(name, { display: "flex", flexDirection: "column", gap: n(gap), ...style }, children);
  const row = (name: string, gap: number, children: NodeSpec[], style: StyleProps = {}) =>
    box(
      name,
      { display: "flex", flexDirection: "row", alignItems: "center", gap: n(gap), ...style },
      children,
    );
  /** Columns of equal width. */
  const grid = (
    name: string,
    gridColumns: number,
    gap: number,
    children: NodeSpec[],
    style: StyleProps = {},
  ) => box(name, { display: "grid", gridColumns, gap: n(gap), ...style }, children);
  const pad = (y: number, x = y): StyleProps => ({
    paddingTop: n(y),
    paddingRight: n(x),
    paddingBottom: n(y),
    paddingLeft: n(x),
  });
  const line = (ink: ColorName = "border", w = 1): StyleProps => ({
    borderWidth: n(w),
    borderStyle: "solid",
    borderColor: color(ink),
  });
  /** The root frame of a block: its natural width, narrowed to what the canvas allows. */
  const root = (name: string, width: number, style: StyleProps, children: NodeSpec[]) =>
    col(name, 12, children, {
      width: maxWidth ? Math.min(n(width), maxWidth) : n(width),
      maxWidth: "100%",
      ...style,
    });
  const card = (name: string, width: number, children: NodeSpec[], style: StyleProps = {}) =>
    root(
      name,
      width,
      { backgroundColor: color("surface"), borderRadius: n(14), ...pad(20), ...line(), ...style },
      children,
    );

  const text = (
    content: string,
    size: number,
    ink: ColorName = "text",
    style: StyleProps = {},
  ): NodeSpec => ({
    type: "text",
    props: { text: content },
    style: {
      base: {
        ...font(size >= 22 ? "display" : "body"),
        fontSize: type(size),
        lineHeight: size >= 22 ? 1.15 : 1.4,
        color: color(ink),
        ...style,
      },
    },
  });
  const strong = (content: string, size: number, ink: ColorName = "text", style: StyleProps = {}) =>
    text(content, size, ink, { fontWeight: 700, ...style });

  const icon = (
    name: string,
    size = 20,
    ink: "text" | "muted" | "accent" | "onAccent" = "text",
  ): NodeSpec => ({
    type: "icon",
    name: `Icon ${name}`,
    a11y: { decorative: true },
    props: { assetId: assets.icon(name, ink) },
    style: { base: { width: n(size), height: n(size), flexShrink: 0 } },
  });

  const button = (
    label: string,
    o: {
      icon?: string;
      side?: "start" | "end";
      kind?: "primary" | "secondary" | "ghost";
      aria?: string;
      style?: StyleProps;
    } = {},
  ): NodeSpec => {
    const kind = o.kind ?? "primary";
    const ink = kind === "primary" ? "onAccent" : "text";
    return {
      type: "button",
      name: label || o.aria || "Button",
      ...(o.aria && { a11y: { label: o.aria } }),
      props: {
        label,
        href: "#",
        variant: kind,
        ...(o.icon && { icon: { assetId: assets.icon(o.icon, ink), side: o.side ?? "start" } }),
      },
      style: {
        base: {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          gap: n(8),
          minHeight: n(44),
          ...pad(0, label ? 18 : 0),
          ...(!label && { width: n(44), height: n(44) }),
          ...(kind === "secondary" ? line() : { borderWidth: 0 }),
          borderRadius: n(10),
          backgroundColor: kind === "primary" ? color("accent") : "transparent",
          color: color(ink),
          ...font("body"),
          fontSize: type(15),
          fontWeight: 600,
          ...o.style,
        },
      },
    };
  };

  const vector = (
    art: Parameters<AssetSink["art"]>[0],
    width: number | "100%",
    style: StyleProps = {},
  ): NodeSpec => ({
    type: "vector",
    name: art.name,
    a11y: { decorative: true },
    props: { assetId: assets.art(art) },
    style: {
      base: {
        width: width === "100%" ? width : n(width),
        aspectRatio: `${art.width}/${art.height}`,
        flexShrink: 0,
        ...style,
      },
    },
  });

  const fill = (ink: ColorName) => color(ink);
  const link = (content: string, size: number, ink: ColorName = "text"): NodeSpec => ({
    type: "link",
    props: { text: content, href: "#" },
    style: {
      base: {
        ...font("body"),
        fontSize: type(size),
        lineHeight: 1.4,
        color: color(ink),
        textDecoration: "underline",
      },
    },
  });
  const rule = (ink: ColorName = "border", w = 1) =>
    box("Rule", { width: "100%", height: Math.max(1, n(w)), backgroundColor: color(ink) });
  /** A box of fixed size with its content in the middle; round unless told otherwise. */
  const tile = (
    name: string,
    size: number,
    ink: ColorName,
    children: NodeSpec[],
    style: StyleProps = {},
  ) =>
    box(
      name,
      {
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: n(size),
        height: n(size),
        flexShrink: 0,
        borderRadius: 9999,
        backgroundColor: color(ink),
        ...style,
      },
      children,
    );
  /** An empty place for a photo. */
  const photo = (name: string, aspectRatio: string, style: StyleProps = {}): NodeSpec => ({
    type: "image",
    name,
    a11y: { label: name },
    props: { assetId: null },
    style: {
      base: {
        width: "100%",
        aspectRatio,
        objectFit: "cover",
        backgroundColor: color("border"),
        ...style,
      },
    },
  });
  /** A line of a list: words on the left, a figure that never breaks on the right. */
  const pair = (left: NodeSpec, right: NodeSpec, style: StyleProps = {}) => {
    if (right.style?.base) Object.assign(right.style.base, { whiteSpace: "nowrap", flexShrink: 0 });
    return row("Line", 16, [left, right], { justifyContent: "space-between", ...style });
  };
  return {
    n,
    box,
    col,
    row,
    grid,
    pad,
    line,
    root,
    card,
    text,
    strong,
    icon,
    button,
    vector,
    fill,
    link,
    rule,
    tile,
    photo,
    pair,
  };
}

export type Tools = ReturnType<typeof tools>;

export const block = (
  group: BlockGroup,
  category: string,
  id: string,
  name: string,
  [width, height]: [number, number],
  keywords: string,
  draw: (t: Tools) => NodeSpec,
  suits: readonly string[] = [],
): BlockDefinition => ({
  id,
  name,
  group,
  category,
  keywords,
  suits,
  width,
  height,
  build: (ctx) => draw(tools(ctx)),
});

/**
 * Graphic parts made for one workspace; `also` names others they suit as well. Where the canvas is
 * narrower than the part, all of it gets smaller, so that nothing is squeezed.
 */
export const partsFor =
  (workspace: string) =>
  (
    category: string,
    id: string,
    name: string,
    size: [number, number],
    keywords: string,
    draw: (t: Tools) => NodeSpec,
    also: readonly string[] = [],
  ): BlockDefinition => ({
    ...block("graphic", category, id, name, size, keywords, draw, [workspace, ...also]),
    build: (ctx) => {
      const { scale = 1, maxWidth = Number.POSITIVE_INFINITY } = ctx;
      return draw(tools({ ...ctx, scale: Math.min(scale, maxWidth / size[0]) }));
    },
  });
