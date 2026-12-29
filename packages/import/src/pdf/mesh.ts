/** Colour meshes of a PDF as pixels: triangles with a colour at every corner. */
import type { Box } from "../parts.ts";

/** As pdf.js hands it over: `["Mesh", type, coords, colors, figures, bounds, bbox, background]`. */
export interface Figure {
  type: "lattice" | "triangles";
  coords: ArrayLike<number>;
  colors: ArrayLike<number>;
  verticesPerRow?: number;
}

export function paintMesh(
  coords: ArrayLike<number>,
  colors: ArrayLike<number>,
  figures: readonly Figure[],
  place: (x: number, y: number) => { x: number; y: number },
  box: Box,
  width: number,
  height: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const at = (p: number) => {
    const q = place(coords[p] as number, coords[p + 1] as number);
    return [((q.x - box.x) / box.width) * width, ((q.y - box.y) / box.height) * height] as const;
  };
  let budget = 2_000_000;
  // Pixels looked at, so that a few thousand triangles over the whole page cannot take minutes.
  let looked = 400_000_000;
  const triangle = (p: [number, number, number], c: [number, number, number]) => {
    if (budget-- < 0 || looked < 0) return;
    const [a, b, d] = [at(p[0]), at(p[1]), at(p[2])];
    const area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
    if (!Number.isFinite(area) || Math.abs(area) < 1e-9) return;
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1]) - 0.5));
    const y1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], d[1]) + 0.5));
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0]) - 0.5));
    const x1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], d[0]) + 0.5));
    looked -= Math.max(0, x1 - x0 + 1) * Math.max(0, y1 - y0 + 1);
    // A little over the edge, so that no gaps stay between neighbours.
    const over = -0.6 / Math.sqrt(Math.abs(area));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const v = ((px - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (py - a[1])) / area;
        const w = ((b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1])) / area;
        const u = 1 - v - w;
        if (u < over || v < over || w < over) continue;
        const o = (y * width + x) * 4;
        for (let i = 0; i < 3; i++) {
          out[o + i] =
            u * (colors[c[0] + i] as number) +
            v * (colors[c[1] + i] as number) +
            w * (colors[c[2] + i] as number);
        }
        out[o + 3] = 255;
      }
    }
  };
  for (const f of figures) {
    const P = (i: number) => f.coords[i] as number;
    const C = (i: number) => f.colors[i] as number;
    if (f.type === "triangles") {
      for (let i = 0; i + 2 < f.coords.length; i += 3) {
        triangle([P(i), P(i + 1), P(i + 2)], [C(i), C(i + 1), C(i + 2)]);
      }
      continue;
    }
    const row = f.verticesPerRow ?? 2;
    const rows = Math.floor(f.coords.length / row) - 1;
    for (let r = 0; r < rows; r++) {
      for (let q = r * row; q < r * row + row - 1; q++) {
        const [a, b, c, d] = [q, q + 1, q + row, q + row + 1];
        triangle([P(a), P(b), P(c)], [C(a), C(b), C(c)]);
        triangle([P(d), P(b), P(c)], [C(d), C(b), C(c)]);
      }
    }
  }
  return out;
}
