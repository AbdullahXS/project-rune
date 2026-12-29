/** What the emails of the second shelf share: one column in real pixels. */
import type { NodeSpec, StyleProps } from "@rune/document";
import type { Ink } from "../art.ts";
import type { PictureKey } from "../pictures.ts";
import { token } from "../scene.ts";
import type { Gfx } from "./kit.ts";

/** One rule at the top or bottom of a block. */
export const edge = (ink: Ink, side: "Top" | "Bottom" = "Top", w = 1): StyleProps =>
  ({
    [`border${side}Width`]: w,
    [`border${side}Style`]: "solid",
    [`border${side}Color`]: token(ink),
  }) as StyleProps;

/** A phone gets nearly the same type on a narrower column. */
export function mail(g: Gfx) {
  const k = Math.min(1.06, Math.max(0.9, g.W / 600));
  const n = (v: number) => Math.round(v * k);
  const phone = g.W < 480;
  const side = phone ? 24 : n(40);
  const inner = g.W - side * 2;
  const { s } = g;
  const page = (children: NodeSpec[], style: StyleProps = {}) =>
    g.stack({ x: 0, y: 0, w: g.W, h: g.H }, children, {
      gap: 0,
      align: "stretch",
      name: "Email",
      style: { overflow: "hidden", ...style },
    });
  const part = (name: string, gap: number, children: NodeSpec[], style: StyleProps = {}) =>
    s.col(name, n(gap), children, {
      paddingLeft: side,
      paddingRight: side,
      alignSelf: "stretch",
      flexShrink: 0,
      ...style,
    });
  const small = (text: string, style: StyleProps = {}, ink: Ink = "muted") =>
    g.text(text, { size: n(13), ink, lh: 1.5, style });
  /** Says who sent it and how it stops. */
  const foot = (lines: string, ink: Ink = "muted", style: StyleProps = {}) =>
    part(
      "Footer",
      4,
      [small(lines, {}, ink), small("Unsubscribe", { textDecoration: "underline" }, ink)],
      { paddingTop: n(22), paddingBottom: n(24), ...style },
    );
  /** For a picture that stands in the column instead of lying on the sheet. */
  const flow: StyleProps = { position: "relative", left: 0, top: 0, flexShrink: 0 };
  const picture = (key: PictureKey, w: number, h: number, x = 50, y = 50, style: StyleProps = {}) =>
    g.photo(key, { x: 0, y: 0, w, h }, { x, y, style: { ...flow, ...style } });
  const under = (text: string, size = 15): NodeSpec =>
    g.text(text, { size: n(size), weight: 600, style: { textDecoration: "underline" } });
  return { n, side, inner, phone, page, part, small, foot, flow, picture, under };
}
