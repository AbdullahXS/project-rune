/** Layout helpers for artboards: absolutely placed blocks whose contents flow, so text never collides. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Art, Ink } from "../art.ts";
import { plate } from "../art.ts";
import { type Scene, type TextOptions, token } from "../scene.ts";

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

const r = Math.round;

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
