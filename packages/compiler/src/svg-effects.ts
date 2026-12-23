/** CSS box effects as SVG geometry: clip shapes, borders of differing widths, background images. */
import type { ImageAsset, StyleProps } from "@rune/document";
import { formatNumber as n } from "@rune/graphics";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Horizontal and vertical radius of each corner, clockwise from the top left. */
export type Corners = [[number, number], [number, number], [number, number], [number, number]];

const CORNERS = ["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const;

/** Corner radii as the browser uses them: resolved, and scaled down together when they collide. */
export function cornersOf(
  s: StyleProps,
  box: Box,
  token: (value: { token: string }) => number,
): Corners {
  const one = (value: unknown, whole: number): number => {
    if (typeof value === "number") return value;
    const m = typeof value === "string" ? /^([\d.]+)(px|%|rem)$/.exec(value) : null;
    if (m) return Number(m[1]) * (m[2] === "%" ? whole / 100 : m[2] === "rem" ? 16 : 1);
    return typeof value === "object" && value !== null ? token(value as { token: string }) : 0;
  };
  const raw = CORNERS.map((c) => {
    const value = s[`border${c}Radius`] ?? s.borderRadius;
    return [one(value, box.width), one(value, box.height)];
  }) as Corners;
  const [tl, tr, br, bl] = raw;
  const room = (space: number, sum: number) => (sum > space && sum > 0 ? space / sum : 1);
  const k = Math.min(
    room(box.width, tl[0] + tr[0]),
    room(box.width, bl[0] + br[0]),
    room(box.height, tl[1] + bl[1]),
    room(box.height, tr[1] + br[1]),
  );
  return raw.map(([x, y]) => [Math.max(0, x * k), Math.max(0, y * k)]) as Corners;
}

type Shape = { tag: string; attrs: Record<string, string> };

/** The element that a `clip-path` CSS shape corresponds to, in the same user space as the box. */
export function clipShapeElement(
  clip: Exclude<NonNullable<StyleProps["clipShape"]>, { type: "none" }>,
  box: Box,
): Shape {
  const x = (percent: number) => box.x + (percent / 100) * box.width;
  const y = (percent: number) => box.y + (percent / 100) * box.height;
  switch (clip.type) {
    case "circle": {
      // CSS measures a circle's percentage against the box diagonal over the square root of two.
      const r = (clip.radius / 100) * (Math.hypot(box.width, box.height) / Math.SQRT2);
      return { tag: "circle", attrs: { cx: n(x(clip.x)), cy: n(y(clip.y)), r: n(Math.max(0, r)) } };
    }
    case "ellipse":
      return {
        tag: "ellipse",
        attrs: {
          cx: n(x(clip.x)),
          cy: n(y(clip.y)),
          rx: n(Math.max(0, (clip.radiusX / 100) * box.width)),
          ry: n(Math.max(0, (clip.radiusY / 100) * box.height)),
        },
      };
    case "inset": {
      const left = x(clip.left);
      const top = y(clip.top);
      const width = Math.max(0, x(100 - clip.right) - left);
      const height = Math.max(0, y(100 - clip.bottom) - top);
      const round = Math.min(clip.round ?? 0, width / 2, height / 2);
      return {
        tag: "rect",
        attrs: {
          x: n(left),
          y: n(top),
          width: n(width),
          height: n(height),
          ...(round > 0 && { rx: n(round) }),
        },
      };
    }
    case "polygon":
      return {
        tag: "polygon",
        attrs: { points: clip.points.map(([px, py]) => `${n(x(px))},${n(y(py))}`).join(" ") },
      };
  }
}

/** A rounded rectangle whose corners may be elliptical, clockwise from the top left. */
export function rounded(box: Box, radii: [number, number][]): string {
  const { x, y, width, height } = box;
  const [tl, tr, br, bl] = radii.map(([rx, ry]) =>
    rx > 0 && ry > 0 ? ([rx, ry] as const) : ([0, 0] as const),
  ) as [readonly [number, number], ...(readonly [number, number])[]];
  const corner = (r: readonly [number, number], toX: number, toY: number) =>
    r[0] > 0 ? `A${n(r[0])} ${n(r[1])} 0 0 1 ${n(toX)} ${n(toY)}` : `L${n(toX)} ${n(toY)}`;
  const t = tr as readonly [number, number];
  const b = br as readonly [number, number];
  const l = bl as readonly [number, number];
  return [
    `M${n(x + tl[0])} ${n(y)}`,
    `L${n(x + width - t[0])} ${n(y)}`,
    corner(t, x + width, y + t[1]),
    `L${n(x + width)} ${n(y + height - b[1])}`,
    corner(b, x + width - b[0], y + height),
    `L${n(x + l[0])} ${n(y + height)}`,
    corner(l, x, y + height - l[1]),
    `L${n(x)} ${n(y + tl[1])}`,
    corner(tl, x + tl[0], y),
    "Z",
  ].join("");
}

/** The ring between the outer and inner edge of a border; fill it with `evenodd`. */
export function borderPath(
  box: Box,
  corners: Corners,
  widths: { top: number; right: number; bottom: number; left: number },
): string {
  const { top, right, bottom, left } = widths;
  const inner: Box = {
    x: box.x + left,
    y: box.y + top,
    width: Math.max(0, box.width - left - right),
    height: Math.max(0, box.height - top - bottom),
  };
  const [tl, tr, br, bl] = corners;
  return (
    rounded(box, corners) +
    rounded(inner, [
      [tl[0] - left, tl[1] - top],
      [tr[0] - right, tr[1] - top],
      [br[0] - right, br[1] - bottom],
      [bl[0] - left, bl[1] - bottom],
    ])
  );
}

/** Where a background picture goes, like `background-size` and `background-position`. */
export function backgroundPlacement(
  background: NonNullable<StyleProps["backgroundAsset"]>,
  storage: ImageAsset["storage"],
  box: Box,
): Box {
  const size = background.size ?? "cover";
  const scale =
    size === "auto"
      ? 1
      : (size === "cover" ? Math.max : Math.min)(
          box.width / storage.width,
          box.height / storage.height,
        );
  const width = storage.width * scale;
  const height = storage.height * scale;
  const position = background.position ?? "center";
  const px = position === "left" ? 0 : position === "right" ? 1 : 0.5;
  const py = position === "top" ? 0 : position === "bottom" ? 1 : 0.5;
  return {
    x: box.x + (box.width - width) * px,
    y: box.y + (box.height - height) * py,
    width,
    height,
  };
}
