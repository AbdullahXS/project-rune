/** Cuts pictures down to what a page shows of them, so that a file never holds more than is seen. */
import type { Raster } from "../bytes.ts";
import type { Item, Matrix, PathOp, PdfImage } from "./scene.ts";

export interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const meet = (a: Area, b: Area): Area => ({
  x0: Math.max(a.x0, b.x0),
  y0: Math.max(a.y0, b.y0),
  x1: Math.min(a.x1, b.x1),
  y1: Math.min(a.y1, b.y1),
});

function around(points: readonly (readonly [number, number])[]): Area {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** The upright box around a path. The handles of a curve lie outside it at worst, never inside. */
function boxOf(path: readonly PathOp[]): Area {
  return around(
    path.flatMap((op): [number, number][] => {
      if (op[0] === "Z") return [];
      const out: [number, number][] = [];
      for (let i = 1; i < op.length; i += 2) out.push([op[i] as number, op[i + 1] as number]);
      return out;
    }),
  );
}

/** What of an area can be seen through a matrix, in the space inside it. */
function inside(area: Area, [a, b, c, d, e, f]: Matrix): Area | null {
  const det = a * d - b * c;
  if (Math.abs(det) < 1e-9) return null;
  const back = (x: number, y: number) =>
    [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det] as const;
  return around([
    back(area.x0, area.y0),
    back(area.x1, area.y0),
    back(area.x0, area.y1),
    back(area.x1, area.y1),
  ]);
}

function part(raster: Raster, x: number, y: number, width: number, height: number): Raster {
  const data = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * raster.width + x) * 4;
    data.set(raster.data.subarray(from, from + width * 4), row * width * 4);
  }
  return { width, height, data };
}

export function trimPictures(items: readonly Item[], seen: Area): Item[] {
  return items.flatMap((item): Item[] => {
    if (item.type === "group") {
      const through = item.matrix ? inside(seen, item.matrix) : seen;
      // Nothing can be seen of what is pressed flat.
      if (!through) return [];
      const own = item.clip ? meet(through, boxOf(item.clip.path)) : through;
      return [{ ...item, items: trimPictures(item.items, own) }];
    }
    if (item.type !== "image") return [item];
    const { width: w, height: h } = item.image.raster;
    const shown = meet(seen, {
      x0: item.x,
      y0: item.y,
      x1: item.x + item.width,
      y1: item.y + item.height,
    });
    if (shown.x1 <= shown.x0 || shown.y1 <= shown.y0) return [];
    const [kx, ky] = [item.width / w, item.height / h];
    const x0 = Math.max(0, Math.floor((shown.x0 - item.x) / kx + 0.001));
    const y0 = Math.max(0, Math.floor((shown.y0 - item.y) / ky + 0.001));
    const x1 = Math.min(w, Math.ceil((shown.x1 - item.x) / kx - 0.001));
    const y1 = Math.min(h, Math.ceil((shown.y1 - item.y) / ky - 0.001));
    const [cw, ch] = [Math.max(1, x1 - x0), Math.max(1, y1 - y0)];
    if (cw >= w && ch >= h) return [item];
    const image: PdfImage = {
      raster: part(item.image.raster, x0, y0, cw, ch),
      photo: Boolean(item.image.jpeg ?? item.image.photo),
    };
    return [
      {
        ...item,
        image,
        x: item.x + x0 * kx,
        y: item.y + y0 * ky,
        width: cw * kx,
        height: ch * ky,
      },
    ];
  });
}
