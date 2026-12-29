/** Which part of a picture can be seen where it is placed. All sizes are pixels of the page. */

export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Size {
  x: number;
  y: number;
}

export function meet(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

export function around(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

const length = (value: string, whole: number): number | null =>
  value.endsWith("%")
    ? (Number.parseFloat(value) / 100) * whole
    : value.endsWith("px") || value === "0"
      ? Number.parseFloat(value)
      : null;

/** Where the browser draws the picture in its box, from the computed styles. Null: not known. */
export function drawnAt(box: Size, picture: Size, size: string, position: string): Rect | null {
  const by = (scale: number) => ({
    width: picture.width * scale,
    height: picture.height * scale,
  });
  const [kx, ky] = [box.width / picture.width, box.height / picture.height];
  let drawn: Size;
  if (size === "cover") drawn = by(Math.max(kx, ky));
  else if (size === "contain") drawn = by(Math.min(kx, ky));
  else if (size === "scale-down") drawn = by(Math.min(1, kx, ky));
  else if (size === "none" || size === "auto" || size === "auto auto") drawn = by(1);
  else if (size === "fill") drawn = box;
  else {
    const [w = "auto", h = "auto"] = size.split(/\s+/);
    const width = length(w, box.width);
    const height = length(h, box.height);
    if ((width === null && w !== "auto") || (height === null && h !== "auto")) return null;
    if (width !== null && height !== null) drawn = { width, height };
    else if (width !== null) drawn = by(width / picture.width);
    else if (height !== null) drawn = by(height / picture.height);
    else drawn = by(1);
  }
  const [px = "50%", py = "50%"] = position.split(/\s+/);
  const x = length(px, box.width - drawn.width);
  const y = length(py, box.height - drawn.height);
  return x === null || y === null ? null : { x: x + 0, y: y + 0, ...drawn }; // no -0
}

/** Numbers are not exact: an edge that lies this close to a pixel lies on it. */
const NEAR = 1e-3;

/** The part of the picture itself, in whole pixels of its own: no column more than what is seen. */
export function partShown(drawn: Rect, seen: Rect, picture: Size): Rect {
  const kx = picture.width / drawn.width;
  const ky = picture.height / drawn.height;
  const x = Math.max(0, Math.floor((seen.x - drawn.x) * kx + NEAR));
  const y = Math.max(0, Math.floor((seen.y - drawn.y) * ky + NEAR));
  const right = Math.min(picture.width, Math.ceil((seen.x + seen.width - drawn.x) * kx - NEAR));
  const bottom = Math.min(picture.height, Math.ceil((seen.y + seen.height - drawn.y) * ky - NEAR));
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y) };
}
