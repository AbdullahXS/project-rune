/** Which page lies where on which sheet. Lengths in points; sheets have y going up. */

import type { PathOp } from "./scene.ts";

export interface Placement {
  page: number;
  /** Bottom left corner of the trimmed page. */
  x: number;
  y: number;
  /** How much of the bleed each side may keep, so that neighbours do not paint over each other. */
  bleed: { left: number; right: number; top: number; bottom: number };
  /** Only of copies placed by hand: a quarter turn to the right or more. */
  turn?: 0 | 90 | 180 | 270;
}

export interface Sheet {
  width: number;
  height: number;
  placements: Placement[];
}

export type Layout =
  | { type: "pages" }
  /** Facing pages side by side, the first page alone, as in an opened book. */
  | { type: "spreads" }
  /** Copies on larger paper, to be cut apart. */
  | { type: "nup"; sheet: { width: number; height: number }; gap: number; repeat: boolean }
  /**
   * Copies of the first page wherever they were put. `x` and `y` are where its top left corner
   * lands, measured from the top left of the sheet.
   */
  | {
      type: "placed";
      sheet: { width: number; height: number };
      copies: readonly { x: number; y: number; turn: 0 | 90 | 180 | 270 }[];
      /** What of a copy is printed, in its own pixels. */
      clip?: PathOp[] | undefined;
    }
  /** Sheets to be folded once and stapled through the fold. */
  | { type: "booklet" };

/** Page order for saddle stitching: two sides a sheet, -1 is a blank page. */
export function bookletOrder(count: number): [number, number][] {
  const total = Math.ceil(count / 4) * 4;
  const at = (i: number) => (i < count ? i : -1);
  const sides: [number, number][] = [];
  for (let s = 0; s < total / 4; s++) {
    sides.push([at(total - 1 - 2 * s), at(2 * s)]);
    sides.push([at(2 * s + 1), at(total - 2 - 2 * s)]);
  }
  return sides;
}

export function impose(
  count: number,
  trim: { width: number; height: number },
  bleed: number,
  /** Room outside the bleed for marks and notes, on every side. */
  margin: number,
  layout: Layout,
): Sheet[] {
  const { width: w, height: h } = trim;
  if (layout.type === "placed") {
    const none = { left: 0, right: 0, top: 0, bottom: 0 };
    return [
      {
        ...layout.sheet,
        placements: layout.copies.map((copy) => ({ page: 0, bleed: none, ...copy })),
      },
    ];
  }
  const edge = bleed + margin;
  const all = { left: bleed, right: bleed, top: bleed, bottom: bleed };
  const pair = (left: number, right: number): Sheet => ({
    width: 2 * w + 2 * edge,
    height: h + 2 * edge,
    placements: [
      ...(left >= 0 ? [{ page: left, x: edge, y: edge, bleed: { ...all, right: 0 } }] : []),
      ...(right >= 0 ? [{ page: right, x: edge + w, y: edge, bleed: { ...all, left: 0 } }] : []),
    ],
  });
  if (layout.type === "pages") {
    return Array.from({ length: count }, (_, page) => ({
      width: w + 2 * edge,
      height: h + 2 * edge,
      placements: [{ page, x: edge, y: edge, bleed: all }],
    }));
  }
  if (layout.type === "spreads") {
    const sheets = [pair(-1, 0)];
    for (let i = 1; i < count; i += 2) sheets.push(pair(i, i + 1 < count ? i + 1 : -1));
    return sheets;
  }
  if (layout.type === "booklet") return bookletOrder(count).map(([l, r]) => pair(l, r));

  const gap = Math.max(0, layout.gap);
  const fit = (paper: { width: number; height: number }) => ({
    paper,
    across: Math.floor((paper.width - 2 * edge + gap) / (w + gap)),
    down: Math.floor((paper.height - 2 * edge + gap) / (h + gap)),
  });
  // The paper is turned whichever way holds more.
  const upright = fit(layout.sheet);
  const turned = fit({ width: layout.sheet.height, height: layout.sheet.width });
  const best =
    Math.max(0, turned.across) * Math.max(0, turned.down) >
    Math.max(0, upright.across) * Math.max(0, upright.down)
      ? turned
      : upright;
  const { paper, across, down } = best;
  if (across < 1 || down < 1) throw new Error("The page is larger than this paper.");
  const left = (paper.width - across * w - (across - 1) * gap) / 2;
  const bottom = (paper.height - down * h - (down - 1) * gap) / 2;
  const slots = across * down;
  const pages = Array.from({ length: count }, (_, i) => i);
  // Repeated: a sheet full of each page. Otherwise the pages follow one another.
  const groups = layout.repeat
    ? pages.map((p) => new Array<number>(slots).fill(p))
    : Array.from({ length: Math.ceil(count / slots) }, (_, s) =>
        pages.slice(s * slots, (s + 1) * slots),
      );
  const half = gap / 2;
  return groups.map((group) => ({
    width: paper.width,
    height: paper.height,
    placements: group.map((page, i) => {
      const col = i % across;
      const row = Math.floor(i / across);
      return {
        page,
        x: left + col * (w + gap),
        y: bottom + (down - 1 - row) * (h + gap),
        bleed: {
          left: col === 0 ? bleed : Math.min(bleed, half),
          right: col === across - 1 ? bleed : Math.min(bleed, half),
          top: row === 0 ? bleed : Math.min(bleed, half),
          bottom: row === down - 1 ? bleed : Math.min(bleed, half),
        },
      };
    }),
  }));
}
