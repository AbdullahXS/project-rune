/** Layout helpers for artboards: absolutely placed blocks whose contents flow, so text never collides. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Art, Ink } from "../art.ts";
import { plate } from "../art.ts";
import { lineWidth } from "../measure.ts";
import { PICTURES, type PictureKey } from "../pictures.ts";
import { type FontKey, type Scene, type TextOptions, token } from "../scene.ts";

export interface Frame {
  x: number;
  y: number;
  w: number;
  h?: number;
}

export interface StackOptions {
  gap?: number;
  justify?: "flex-start" | "center" | "flex-end" | "space-between";
  align?: "flex-start" | "center" | "flex-end" | "stretch";
  style?: StyleProps;
  name?: string;
}

export interface PhotoOptions {
  /** What a screen reader says; the name of the picture otherwise. */
  alt?: string;
  /** Point that stays in view, in percent. */
  x?: number;
  y?: number;
  radius?: number;
  /** Larger than the panel it lies in, and cut by it. */
  over?: boolean;
  style?: StyleProps;
}

type Shade = readonly [color: string, at: number];
export interface CoverOptions extends StackOptions {
  /** Laid over the picture from `angle`, so that words stay readable: colour and place. */
  shade?: readonly Shade[];
  angle?: number;
  pad?: number;
  /** Part of the picture that is kept when it is cut. */
  keep?: "center" | "top" | "bottom" | "left" | "right";
}

export interface LinesOptions extends Omit<TextOptions, "size"> {
  max?: number;
  to?: "top" | "middle" | "bottom";
}

const r = Math.round;
/** On photographs, whatever the palette. */
export const WHITE = "#FFFFFF";
export const BLACK = "#0E0E0C";

export function createGraphicKit(s: Scene, W: number, H: number) {
  const short = Math.min(W, H);
  /** One hundredth of the shorter side. */
  const u = short / 100;

  const place = (f: Frame): StyleProps => ({
    position: "absolute",
    left: r(f.x),
    top: r(f.y),
    width: r(f.w),
    ...(f.h !== undefined && { height: r(f.h) }),
  });

  /** A column of content inside a placed box. */
  const stack = (f: Frame, children: NodeSpec[], o: StackOptions = {}): NodeSpec =>
    s.col(o.name ?? "Block", r(o.gap ?? u * 2), children, {
      ...place(f),
      justifyContent: o.justify ?? "flex-start",
      alignItems: o.align ?? "flex-start",
      ...o.style,
    });

  const strip = (f: Frame, children: NodeSpec[], o: StackOptions = {}): NodeSpec =>
    s.row(o.name ?? "Row", r(o.gap ?? u * 2), children, {
      ...place(f),
      justifyContent: o.justify ?? "flex-start",
      alignItems: o.align ?? "center",
      ...o.style,
    });

  const art = (a: Art, f: Frame & { h: number }, style: StyleProps = {}): NodeSpec =>
    s.vec(a, r(f.w), r(f.h), { ...place(f), ...style });

  /** A flat colour block. */
  const block = (ink: Ink, f: Frame & { h: number }, radius = 0, opacity?: number): NodeSpec => ({
    ...s.box("Colour block", {
      ...place(f),
      backgroundColor: token(ink),
      ...(radius > 0 && { borderRadius: r(radius) }),
      ...(opacity !== undefined && { opacity }),
    }),
  });

  const text = (content: string, o: TextOptions): NodeSpec => s.text(content, o);
  const title = (content: string, o: TextOptions): NodeSpec =>
    s.heading(content, 1, { lh: 0.98, ls: -0.02, ...o });

  /**
   * The largest size up to `ideal` at which the longest line of `content` still fits `width`.
   * `em` is the average advance of the font, in ems.
   */
  const fit = (content: string, width: number, ideal: number, em = 0.62): number => {
    const longest = Math.max(...content.split(/\s+/).map((word) => word.length), 1);
    return Math.floor(Math.min(ideal, width / (longest * em)));
  };
  /** The same for a line that must not wrap. */
  const fitLine = (content: string, width: number, ideal: number, em = 0.62): number =>
    Math.floor(Math.min(ideal, width / (content.length * em)));

  /** Largest size, up to `max`, at which one line is as wide as `width`: from the font's own widths. */
  const fill = (
    line: string,
    width: number,
    o: { font?: FontKey; weight?: number; ls?: number; upper?: boolean; max?: number } = {},
  ): number => {
    const font = s.theme.fonts[o.font ?? "display"];
    const words = o.upper ? line.toUpperCase() : line;
    const em = lineWidth(words, font.family, o.weight ?? 700, o.ls ?? 0);
    return Math.min(400, o.max ?? 400, (width * 0.985) / Math.max(em, 0.1));
  };

  /** Words that begin at the left end at the edge of the sheet, however wide their place is. */
  const within = (f: Frame, o: TextOptions): Frame =>
    (o.align ?? "left") === "left" && f.x > 0 && f.x + f.w > W ? { ...f, w: W - f.x } : f;
  /** Words at a place of their own. */
  const put = (content: string, f: Frame, o: TextOptions): NodeSpec =>
    s.text(content, { ...o, style: { ...place(within(f, o)), ...o.style } });
  /** The same as the heading of the sheet. */
  const head = (content: string, f: Frame, o: TextOptions): NodeSpec =>
    title(content, { ...o, style: { ...place(within(f, o)), ...o.style } });

  /** Lines broken by hand, as large as both sides of the frame allow. */
  const lines = (words: readonly string[], f: Frame & { h: number }, o: LinesOptions): NodeSpec => {
    const lh = o.lh ?? 1;
    const size = Math.min(
      o.max ?? 400,
      f.h / (words.length * lh),
      ...words.map((line) => fill(line, f.w, { font: "display", ...o, max: 400 })),
    );
    // The frame keeps its height, so that `to` can hang the lines at its foot.
    return s.col("Headline", 0, [s.heading(words.join("\n"), 1, { ls: -0.02, ...o, size, lh })], {
      ...place(f),
      justifyContent: o.to === "bottom" ? "flex-end" : o.to === "middle" ? "center" : "flex-start",
      alignItems: "stretch",
    });
  };

  /** A photograph, cut to its frame. */
  const photo = (key: PictureKey, f: Frame & { h: number }, o: PhotoOptions = {}): NodeSpec => ({
    type: "image",
    name: PICTURES[key].name,
    props: { assetId: s.pictureId(key) },
    a11y: { alt: o.alt ?? PICTURES[key].name },
    style: {
      base: {
        ...place(f),
        // A picture may be meant to run over its sheet or panel; by itself it stays within.
        ...((f.w > W || o.over) && { maxWidth: r(f.w) }),
        objectFit: "cover",
        ...((o.x !== undefined || o.y !== undefined) && {
          objectPosition: { x: o.x ?? 50, y: o.y ?? 50 },
        }),
        ...(o.radius && { borderRadius: r(o.radius) }),
        ...o.style,
      },
    },
  });

  /** A photograph with words on it. */
  const cover = (
    key: PictureKey,
    f: Frame & { h: number },
    children: NodeSpec[],
    o: CoverOptions = {},
  ): NodeSpec =>
    stack(f, children, {
      name: PICTURES[key].name,
      ...o,
      style: {
        backgroundColor: BLACK,
        backgroundLayers: [
          ...(o.shade
            ? [
                {
                  type: "gradient" as const,
                  gradient: {
                    type: "linear" as const,
                    angle: o.angle ?? 180,
                    stops: o.shade.map(([color, at]) => ({ color, at })),
                  },
                },
              ]
            : []),
          {
            type: "image",
            assetId: s.pictureId(key),
            size: "cover",
            position: o.keep ?? "center",
          },
        ],
        overflow: "hidden",
        ...(o.pad !== undefined && {
          paddingTop: r(o.pad),
          paddingBottom: r(o.pad),
          paddingLeft: r(o.pad),
          paddingRight: r(o.pad),
        }),
        ...o.style,
      },
    });

  /** A small filled label. */
  const tag = (content: string, size: number, fill: Ink = "accent", ink?: Ink): NodeSpec =>
    s.row(
      "Tag",
      0,
      [
        s.text(content, {
          size,
          weight: 700,
          ink: ink ?? s.readable(fill, "onAccent"),
          upper: true,
          ls: 0.08,
          nowrap: true,
        }),
      ],
      {
        backgroundColor: token(fill),
        borderRadius: 9999,
        paddingTop: r(size * 0.55),
        paddingBottom: r(size * 0.55),
        paddingLeft: r(size * 1.1),
        paddingRight: r(size * 1.1),
        flexShrink: 0,
      },
    );

  const rule = (width: number, height: number, ink: Ink = "accent"): NodeSpec =>
    s.vec(plate(ink, width, height), r(width), r(height));

  return {
    s,
    W,
    H,
    u,
    short,
    place,
    stack,
    strip,
    art,
    block,
    text,
    title,
    fit,
    fitLine,
    fill,
    lines,
    put,
    head,
    photo,
    cover,
    tag,
    rule,
  };
}

export type Gfx = ReturnType<typeof createGraphicKit>;
/** Frame key to the nodes on that artboard, back to front. */
export type Design = Record<string, (g: Gfx) => NodeSpec[]>;
export interface DesignMeta {
  /** Colour behind everything on a frame. Defaults to `bg`. */
  background?: Partial<Record<string, Ink>>;
}
