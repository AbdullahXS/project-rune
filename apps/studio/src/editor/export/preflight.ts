/** What would go wrong on paper or in the sent file, found before it is made. */
import type { RuneDocument } from "@rune/document";
import { blend, contrastRatio, parseColor, type Rgba, toHex } from "@rune/graphics";
import { deviceCmyk, type ToCmyk } from "@rune/print";
import type { PrintSettings } from "./print-settings.ts";

/** One element as it was laid out. Lengths are design pixels. */
export interface Fact {
  nodeId: string;
  pageId: string;
  box: { x: number; y: number; width: number; height: number };
  page: { width: number; height: number };
  text?: {
    size: number;
    bold: boolean;
    colour: string;
    /** What is behind it, when that is one solid colour. */
    behind: string | null;
    family: string;
  };
  picture?: { width: number; height: number; fit: string };
  /** Solid colours it paints: fill and border. */
  paints: string[];
  border: number;
  /** Shadows, blends and filters, which are screen effects. */
  effect: boolean;
  /** A link or button that leads nowhere. */
  deadLink: boolean;
}

export type FindingId =
  "resolution" | "bleed" | "edge" | "thin" | "effects" | "ink" | "font" | "contrast" | "link";

export interface Finding {
  id: FindingId;
  label: string;
  /** In words, for the tooltip. */
  detail: string;
  nodeIds: string[];
  fix?: Fix;
}

export type Fix =
  | { label: string; type: "print"; patch: Partial<PrintSettings> }
  | { label: string; type: "style"; set: Record<string, unknown> };

const MM = 72 / 25.4;
/** Printers ask for at least this; under it the dots show. */
export const MIN_PPI = 150;
/** The thinnest line that holds on a press, in points. */
export const MIN_LINE_PT = 0.25;
/** Text this close to the cut may be cut into. */
export const SAFE_MM = 3;

/** How many of the picture's own pixels land on an inch of paper. */
export function effectivePpi(fact: Fact, ppi: number): number | null {
  const { picture, box } = fact;
  if (!picture?.width || !picture.height || !box.width || !box.height) return null;
  const x = box.width / picture.width;
  const y = box.height / picture.height;
  const scale =
    picture.fit === "contain" ? Math.min(x, y) : picture.fit === "none" ? 1 : Math.max(x, y);
  return Math.round(ppi / scale);
}

export interface PreflightOptions {
  format: "print" | "pdf" | "tiff" | "pptx" | "email";
  print: PrintSettings;
  /** Ink as the loaded profile would lay it. */
  convert?: ToCmyk | undefined;
  /** Font families that could not be found. */
  missingFonts: ReadonlySet<string>;
}

const inkOf = (colour: string, convert: ToCmyk) => {
  const c = parseColor(colour);
  if (!c?.a) return 0;
  const out = new Float64Array(4);
  convert(c.r, c.g, c.b, out);
  return Math.round(out.reduce((a, b) => a + b, 0) * 100);
};

const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };
const BLACK: Rgba = { r: 0, g: 0, b: 0, a: 1 };

export function preflight(facts: readonly Fact[], options: PreflightOptions): Finding[] {
  const { format, print } = options;
  const onPaper = format === "print" || format === "pdf" || format === "tiff";
  const press = format === "print";
  const found = new Map<string, Finding>();
  const add = (id: FindingId, label: string, detail: string, nodeId: string, fix?: Fix) => {
    const key = `${id}:${label}`;
    const finding = found.get(key) ?? { id, label, detail, nodeIds: [], ...(fix && { fix }) };
    if (!finding.nodeIds.includes(nodeId)) finding.nodeIds.push(nodeId);
    found.set(key, finding);
  };
  const toPt = 72 / print.ppi;
  const pxOfMm = (mm: number) => (mm * MM) / toPt;

  for (const fact of facts) {
    const { nodeId, box, page, text } = fact;
    const gaps = [box.x, box.y, page.width - box.x - box.width, page.height - box.y - box.height];

    if (onPaper) {
      const ppi = effectivePpi(fact, print.ppi);
      if (ppi !== null && ppi < MIN_PPI) {
        add(
          "resolution",
          "Picture too small for its size",
          `Under ${MIN_PPI} dots per inch at the printed size. Use a larger picture or show it smaller.`,
          nodeId,
        );
      }
      const lines = [fact.border, box.width, box.height].filter((v) => v > 0);
      const thinShape = !text && fact.paints.length > 0 && Math.min(box.width, box.height) > 0;
      const thinnest = Math.min(
        ...(fact.border > 0 ? [fact.border] : []),
        ...(thinShape ? lines.slice(fact.border > 0 ? 1 : 0) : []),
      );
      if (thinnest * toPt < MIN_LINE_PT) {
        const width = Math.ceil((MIN_LINE_PT / toPt) * 100) / 100;
        add(
          "thin",
          fact.border > 0 ? "Lines too thin to print" : "Shapes too thin to print",
          `Thinner than ${MIN_LINE_PT} pt.`,
          nodeId,
          fact.border > 0
            ? { label: "Thicken", type: "style", set: { borderWidth: width } }
            : undefined,
        );
      }
    }

    if (press) {
      const covers = fact.paints.length > 0 || fact.picture;
      if (covers && print.bleed === 0 && gaps.some((g) => g <= 0.5)) {
        add(
          "bleed",
          "Reaches the edge but there is no bleed",
          "A cut is never exact: without bleed a white sliver can show.",
          nodeId,
          { label: "Add 3 mm bleed", type: "print", patch: { bleed: 3 } },
        );
      }
      if (covers && gaps.some((g) => g > 0.5 && g < pxOfMm(1))) {
        add(
          "bleed",
          "Stops just short of the edge",
          "Stretch it to the edge so that it can bleed, or move it well inside.",
          nodeId,
        );
      }
      if (text && gaps.some((g) => g < pxOfMm(SAFE_MM) - 0.5)) {
        add(
          "edge",
          "Text close to the cut",
          `Closer than ${SAFE_MM} mm to the edge of the page.`,
          nodeId,
        );
      }
      if (fact.effect) {
        add(
          "effects",
          "Screen effects",
          "Shadows, blends and filters are drawn in screen colour and converted: proof them.",
          nodeId,
        );
      }
      if (print.colour === "cmyk") {
        const colours = [...fact.paints, ...(text ? [text.colour] : [])];
        const most = Math.max(0, ...colours.map((c) => inkOf(c, options.convert ?? deviceCmyk)));
        if (most > print.inkLimit) {
          add(
            "ink",
            "More ink than the limit",
            `These colours are lightened to ${print.inkLimit}% in the file.`,
            nodeId,
          );
        }
      }
    }

    if (text) {
      if (options.missingFonts.has(text.family)) {
        add(
          "font",
          `Font not found: ${text.family}`,
          "Another font takes its place in the file.",
          nodeId,
        );
      }
      const under = text.behind ? parseColor(text.behind) : null;
      const colour = parseColor(text.colour);
      if (under && colour) {
        const large = text.size >= 24 || (text.bold && text.size >= 18.66);
        const need = large ? 3 : 4.5;
        if (contrastRatio(blend(colour, under), under) < need) {
          const better = contrastRatio(BLACK, under) > contrastRatio(WHITE, under) ? BLACK : WHITE;
          add(
            "contrast",
            better === BLACK ? "Faint text on a light ground" : "Faint text on a dark ground",
            `Contrast under ${need}:1.`,
            nodeId,
            {
              label: better === BLACK ? "Use black text" : "Use white text",
              type: "style",
              set: { color: toHex(better) },
            },
          );
        }
      }
    }

    if (fact.deadLink && format !== "tiff") {
      add("link", "Link that leads nowhere", "Give it an address, or remove the link.", nodeId);
    }
  }
  return [...found.values()];
}

/** Elements of the document that are links without an address. */
export function isDeadLink(doc: RuneDocument, nodeId: string): boolean {
  const node = doc.nodes[nodeId];
  if (!node) return false;
  const href = "href" in node.props ? node.props.href : undefined;
  if (node.type === "link") return !href || href === "#";
  return href === "#" || href === "";
}
