/** The sheet of a press as a PDF: every copy with its artwork, and the lines as inks of their own. */
import {
  boundsOf,
  type Dieline,
  dielineAsset,
  footprint,
  type LayerId,
  type Nest,
  PX,
} from "@rune/dielines";
import { type RuneDocument, sequentialIds } from "@rune/document";
import { type PathOp, type ScenePage, toPt } from "@rune/print";
import { svgText } from "../../create/svg.ts";
import { encode } from "../../editor/export/encode.ts";
import { loadResources } from "../../editor/export/layout.ts";
import { outgoing } from "../../editor/export/outgoing.ts";
import { printPages } from "../../editor/export/print-export.ts";
import { markSpots } from "../../editor/export/spots.ts";
import { vectorise } from "../../editor/export/vector.ts";
import type { Placed } from "./model.ts";

type Turn = Nest["copies"][number]["turn"];

/** Where the corner of the flat box's frame lands for each copy, in millimetres from the top left. */
export function corners(d: Dieline, gap: number, { copies }: Nest) {
  // The nesting measures from the bleed with half a gap around it.
  const ring = boundsOf(footprint(d, gap));
  const [dx, dy] = [d.frame.x - ring.x, d.frame.y - ring.y];
  const at: Record<Turn, readonly [number, number]> = {
    0: [dx, dy],
    90: [ring.height - dy, dx],
    180: [ring.width - dx, ring.height - dy],
    270: [dy, ring.width - dx],
  };
  return copies.map(({ x, y, turn }) => ({ x: x + at[turn][0], y: y + at[turn][1], turn }));
}

/** The outline of the bleed on a page where the frame's corner lies at `left`, `top`. */
const outline = (d: Dieline, left: number, top: number): PathOp[] => [
  ...footprint(d, 0).map(
    ([x, y], i): PathOp => [i ? "L" : "M", left + (x - d.frame.x) * PX, top + (y - d.frame.y) * PX],
  ),
  ["Z"],
];

export async function pressPdf(options: {
  dieline: Dieline;
  hidden: ReadonlySet<LayerId>;
  sheet: { width: number; height: number; gap: number };
  nest: Nest;
  title: string;
  /** The box on its page, for the artwork. Without it only the lines are printed. */
  art?: { doc: RuneDocument; placed: Placed } | undefined;
  signal?: AbortSignal | undefined;
}): Promise<{ bytes: Uint8Array; notes: string[] }> {
  const { dieline: d, sheet, art, signal } = options;
  if (!options.nest.copies.length) throw new Error("The box does not fit the sheet.");
  const notes: string[] = [];
  const pageId = art?.placed.pageId;
  let page: ScenePage;
  let fonts = new Map();
  let spots: ReturnType<typeof markSpots>["spots"] = {};
  let [left, top] = [0, 0];
  if (art && pageId) {
    const clean = await outgoing(art.doc, notes, signal);
    const marked = markSpots(clean, [pageId]);
    const resources = await loadResources(marked.doc, [pageId], signal);
    const made = await printPages(marked.doc, [pageId], {
      resources,
      viewportWidth: 1440,
      ppi: 96,
      spots: marked.colours,
      signal,
    });
    page = made.pages[0]!;
    fonts = made.book.programs();
    spots = marked.spots;
    notes.push(...resources.warnings, ...made.pictured);
    const { left: x, top: y } = art.placed.box.style.base;
    left = typeof x === "number" ? x : 0;
    top = typeof y === "number" ? y : 0;
  } else {
    const asset = dielineAsset(d, options.hidden, sequentialIds("s"));
    const { FontBook } = await import("@rune/print");
    const { items } = await vectorise(
      svgText(asset, () => undefined),
      { book: new FontBook(), density: 1, fontCss: "", signal },
    );
    page = {
      width: d.frame.width * PX,
      height: d.frame.height * PX,
      items: [{ type: "group", matrix: [PX, 0, 0, PX, 0, 0], items }],
    };
    spots = Object.fromEntries(
      Object.values(asset.nodes).flatMap((n) => (n.spot ? [[n.spot, { overprint: true }]] : [])),
    );
  }
  // From the corner of the box to that of its page.
  const shift = (turn: Turn) => {
    const [x, y] = [left / PX, top / PX];
    return { 0: [-x, -y], 90: [y, -x], 180: [x, y], 270: [-y, x] }[turn] as [number, number];
  };
  const bytes = await encode(
    {
      kind: "pdf",
      pages: [{ ...page, links: [] }],
      fonts,
      ink: { limit: 300 },
      spots,
      options: {
        ppi: 96,
        title: options.title,
        layout: {
          type: "placed",
          sheet: { width: toPt(sheet.width, "mm"), height: toPt(sheet.height, "mm") },
          copies: corners(d, sheet.gap, options.nest).map(({ x, y, turn }) => {
            const [dx, dy] = shift(turn);
            return { x: toPt(x + dx, "mm"), y: toPt(y + dy, "mm"), turn };
          }),
          clip: outline(d, left, top),
        },
      },
    },
    signal,
  );
  return { bytes, notes: [...new Set(notes)] };
}
