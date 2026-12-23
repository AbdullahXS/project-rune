/** CSS box effects as SVG geometry: clip shapes, borders of differing widths, background images. */
import type { ImageAsset, StyleProps } from "@rune/document";
import { formatNumber as n } from "@rune/graphics";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Shape = { tag: string; attrs: Record<string, string> };

/** The element that a `clip-path` CSS shape corresponds to, in the same user space as the box. */
export function clipShapeElement(clip: NonNullable<StyleProps["clipShape"]>, box: Box): Shape {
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
function rounded(box: Box, radii: [number, number][]): string {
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
  radius: number,
  widths: { top: number; right: number; bottom: number; left: number },
): string {
  const { top, right, bottom, left } = widths;
  const inner: Box = {
    x: box.x + left,
    y: box.y + top,
    width: Math.max(0, box.width - left - right),
    height: Math.max(0, box.height - top - bottom),
  };
  const outer = rounded(box, [
    [radius, radius],
    [radius, radius],
    [radius, radius],
    [radius, radius],
  ]);
  return (
    outer +
    rounded(inner, [
      [radius - left, radius - top],
      [radius - right, radius - top],
      [radius - right, radius - bottom],
      [radius - left, radius - bottom],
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
