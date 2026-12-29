/**
 * A PDF for paper: every page is a drawing of its own that sheets then place, with trim and bleed
 * boxes, printer's marks and, when asked, four-colour inks. For the press it keeps to the rules of
 * PDF/X-4 as far as we know them, but does not claim to: nobody outside has checked a file yet.
 */
import { extendToBleed } from "./bleed.ts";
import { Assembly, type Ink, pathData, type Spots } from "./content.ts";
import { writeFacts } from "./facts.ts";
import { impose, type Layout, type Sheet } from "./impose.ts";
import type { FontProgram, Item, ScenePage } from "./scene.ts";
import { goal, Structure } from "./structure.ts";
import { trimPictures } from "./trim.ts";
import { n, PdfWriter, pdfAscii, pdfText } from "./writer.ts";

export interface Marks {
  crop?: boolean;
  registration?: boolean;
  colourBars?: boolean;
}

export interface PrintOptions {
  /** How many design pixels make an inch on paper. */
  ppi?: number;
  /** Points of paint beyond the cut. */
  bleed?: number;
  /** Points of empty room outside the bleed, for notes. */
  slug?: number;
  marks?: Marks;
  layout?: Layout;
  ink?: Ink | null;
  /** Inks of their own. The colours of the pages name them. */
  spots?: Spots | undefined;
  title?: string;
  /** The language of the words, for those who hear them. */
  lang?: string | undefined;
  metadata?: boolean;
  /** When the file is made. */
  date?: Date | undefined;
  /** A line for the slug, already set in a font: y is measured from its baseline at 0. */
  info?: ((sheet: number, of: number) => Item[]) | undefined;
}

/** Room that marks need outside the bleed, and how far from the cut they stay. */
const MARK_ROOM = 24;
/** Cosine and sine of the turns a copy on a sheet can have, to the right. */
const QUARTERS = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] } as const;
const MARK_LENGTH = 18;
/** Readers stop at 200 inches; larger pages declare a larger unit instead. */
const MAX_POINTS = 14_400;

function marks(
  sheet: Sheet,
  trim: { width: number; height: number },
  bleed: number,
  set: Marks,
  cmyk: boolean,
) {
  const out: string[] = [];
  // Registration colour: every plate prints it, so it shows when plates do not line up.
  const all = cmyk ? "/CSALL CS 1 SCN /CSALL cs 1 scn" : "0 G 0 g";
  out.push("q", all, "0.25 w");
  const offset = Math.max(bleed, 3) + 3;
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    out.push(`${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
  const boxes = sheet.placements.map((p) => ({
    x0: p.x,
    y0: p.y,
    x1: p.x + trim.width,
    y1: p.y + trim.height,
  }));
  if (!boxes.length) return "";
  const xs = [...new Set(boxes.flatMap((b) => [b.x0, b.x1]))];
  const ys = [...new Set(boxes.flatMap((b) => [b.y0, b.y1]))];
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [bottom, top] = [Math.min(...ys), Math.max(...ys)];
  if (set.crop) {
    // Outside the whole block, so that no mark is left on a finished piece.
    for (const x of xs) {
      line(x, top + offset, x, top + offset + MARK_LENGTH);
      line(x, bottom - offset, x, bottom - offset - MARK_LENGTH);
    }
    for (const y of ys) {
      line(left - offset, y, left - offset - MARK_LENGTH, y);
      line(right + offset, y, right + offset + MARK_LENGTH, y);
    }
  }
  if (set.registration) {
    const circle = (cx: number, cy: number, r: number) => {
      const k = r * 0.5523;
      out.push(
        `${n(cx + r)} ${n(cy)} m ${n(cx + r)} ${n(cy + k)} ${n(cx + k)} ${n(cy + r)} ${n(cx)} ${n(cy + r)} c ${n(cx - k)} ${n(cy + r)} ${n(cx - r)} ${n(cy + k)} ${n(cx - r)} ${n(cy)} c ${n(cx - r)} ${n(cy - k)} ${n(cx - k)} ${n(cy - r)} ${n(cx)} ${n(cy - r)} c ${n(cx + k)} ${n(cy - r)} ${n(cx + r)} ${n(cy - k)} ${n(cx + r)} ${n(cy)} c S`,
      );
      line(cx - r * 1.8, cy, cx + r * 1.8, cy);
      line(cx, cy - r * 1.8, cx, cy + r * 1.8);
    };
    const away = offset + MARK_LENGTH / 2;
    const middle = (left + right) / 2;
    const half = (bottom + top) / 2;
    circle(middle, top + away, 4);
    circle(middle, bottom - away, 4);
    circle(left - away, half, 4);
    circle(right + away, half, 4);
  }
  out.push("Q");
  if (set.colourBars && cmyk) {
    const patches = [
      [1, 0, 0, 0],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
      [1, 1, 0, 0],
      [1, 0, 1, 0],
      [0, 1, 1, 0],
      [0.5, 0, 0, 0],
      [0, 0.5, 0, 0],
      [0, 0, 0.5, 0],
      [0, 0, 0, 0.5],
    ];
    const size = 10;
    const y = top + offset + (MARK_LENGTH - size) / 2;
    out.push("q");
    patches.forEach((p, i) => {
      const x = left + 30 + i * size;
      if (x + size < (left + right) / 2 - 10)
        out.push(`${p.join(" ")} k ${n(x)} ${n(y)} ${size} ${size} re f`);
    });
    out.push("Q");
  }
  return out.join("\n");
}

/** What the size of a sheet depends on. Of the inks it only matters whether there are any. */
type Room = Omit<PrintOptions, "ink"> & { ink?: unknown };

/** Points for each pixel, and the room that marks and notes take outside the bleed. */
function roomOf({ ppi = 96, bleed = 0, slug = 0, marks = {}, ink }: Room) {
  const anyMarks = Boolean(marks.crop || marks.registration || (marks.colourBars && ink));
  return {
    scale: 72 / ppi,
    anyMarks,
    margin: (anyMarks ? MARK_ROOM + Math.max(0, 3 - bleed) : 0) + slug,
  };
}

/** The sheets a file will have, as they are asked for by whoever numbers them. */
export function sheetsOf(
  pages: readonly { width: number; height: number }[],
  options: Room,
): Sheet[] {
  const { bleed = 0, layout = { type: "pages" } } = options;
  const { scale, margin } = roomOf(options);
  const first = pages[0];
  if (!first) return [];
  const size = (p: { width: number; height: number }) => ({
    width: p.width * scale,
    height: p.height * scale,
  });
  if (pages.every((p) => p.width === first.width && p.height === first.height)) {
    return impose(pages.length, size(first), bleed, margin, layout);
  }
  if (layout.type !== "pages") {
    throw new Error("Spreads, booklets and copies on a sheet need pages of one size.");
  }
  return pages.map((page, i) => {
    const [alone] = impose(1, size(page), bleed, margin, layout) as [Sheet];
    return { ...alone, placements: [{ ...alone.placements[0]!, page: i }] };
  });
}

export function writePrintPdf(
  pages: readonly ScenePage[],
  fonts: ReadonlyMap<string, FontProgram>,
  options: PrintOptions = {},
): Uint8Array {
  const first = pages[0];
  if (!first) throw new Error("Choose at least one page.");
  const {
    ppi = 96,
    bleed = 0,
    slug = 0,
    marks: set = {},
    layout = { type: "pages" },
    ink = null,
    spots = {},
    title = "",
    lang,
    metadata = true,
    date = new Date(),
    info,
  } = options;
  const { scale, anyMarks, margin } = roomOf(options);
  const size = (p: ScenePage) => ({ width: p.width * scale, height: p.height * scale });
  const sheets = sheetsOf(pages, options);

  const pdf = new PdfWriter();
  const catalog = pdf.reserve();
  const tree = pdf.reserve();
  const assembly = new Assembly(pdf, ink, fonts, spots);

  // Pages that say what they mean are written straight into their sheet: one for each.
  const structure =
    layout.type === "pages" && !anyMarks && !info && pages.some((p) => p.tags)
      ? new Structure(pdf)
      : null;
  // Each page once, in its own pixel coordinates, bleed included.
  const ready = (page: ScenePage) => {
    const extra = bleed / scale;
    const items = trimPictures(extendToBleed(page.items, page.width, page.height, extra), {
      x0: -extra,
      y0: -extra,
      x1: page.width + extra,
      y1: page.height + extra,
    });
    return { items, extra };
  };
  const forms = structure
    ? []
    : pages.map((page) => {
        const { items, extra } = ready(page);
        return assembly.form(
          assembly.draw(items),
          `${n(-extra)} ${n(-extra)} ${n(page.width + extra)} ${n(page.height + extra)}`,
        );
      });

  const sheetIds = sheets.map(() => pdf.reserve());
  sheets.forEach((sheet, index) => {
    const content: string[] = [];
    const links: string[] = [];
    let marked = "";
    const unit = Math.max(1, Math.max(sheet.width, sheet.height) / MAX_POINTS);
    for (const place of sheet.placements) {
      const page = pages[place.page]!;
      const { width, height } = size(page);
      const b = place.bleed;
      if (layout.type === "placed") {
        // Boxes that slide into one another are cut to their own outline, not to a rectangle.
        const [cos, sin] = QUARTERS[place.turn ?? 0];
        const s = scale;
        const matrix = [cos * s, -sin * s, -sin * s, -cos * s, place.x, sheet.height - place.y];
        content.push(
          "q",
          `${matrix.map(n).join(" ")} cm`,
          ...(layout.clip ? [pathData(layout.clip), "W* n"] : []),
          `/${forms[place.page]!.name} Do`,
          "Q",
        );
        continue;
      }
      content.push(
        "q",
        `${n(place.x - b.left)} ${n(place.y - b.bottom)} ${n(width + b.left + b.right)} ${n(height + b.top + b.bottom)} re W n`,
        `${n(scale)} 0 0 ${n(-scale)} ${n(place.x)} ${n(place.y + height)} cm`,
        structure ? "" : `/${forms[place.page]!.name} Do`,
      );
      if (structure) {
        marked = ` /StructParents ${structure.page(sheetIds[index]!, page)} /Tabs /S`;
        assembly.structure = structure;
        content.push(assembly.draw(ready(page).items));
        assembly.structure = null;
        structure.end();
      }
      content.push("Q");
      // Nothing but the design itself may lie on a page for the press.
      for (const link of ink ? [] : (page.links ?? [])) {
        const rect = [
          place.x + link.x * scale,
          place.y + height - (link.y + link.height) * scale,
          place.x + (link.x + link.width) * scale,
          place.y + height - link.y * scale,
        ];
        let action: string;
        if (typeof link.to === "number") {
          const target = sheets.findIndex((s) => s.placements.some((p) => p.page === link.to));
          if (target < 0) continue;
          action = `/Dest [${sheetIds[target]} 0 R /Fit]`;
        } else action = `/A << /S /URI /URI ${pdfAscii(link.to)} >>`;
        const id = pdf.reserve();
        const says = structure?.link(id, link.tag, link.label) ?? "";
        links.push(
          `${pdf.set(id, `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${rect.map((v) => n(v / unit)).join(" ")}] ${action}${says} >>`)} 0 R`,
        );
      }
    }
    const trim = size(pages[sheet.placements[0]?.page ?? 0]!);
    if (anyMarks) content.push(marks(sheet, trim, bleed, set, Boolean(ink)));
    if (info && slug > 0) {
      // Set in the slug, at the foot of the sheet; the line itself runs in points, y down.
      content.push(
        "q",
        `1 0 0 -1 ${n(margin)} ${n(Math.max(4, slug / 2 - 3))} cm`,
        assembly.draw(info(index, sheets.length)),
        "Q",
      );
    }
    const all = content.join("\n");
    const stream = pdf.stream(
      "",
      unit > 1 ? `q ${n(1 / unit)} 0 0 ${n(1 / unit)} 0 0 cm\n${all}\nQ` : all,
    );

    const boxes = (layout.type === "placed" ? [] : sheet.placements).map((p) => {
      const s = size(pages[p.page]!);
      return [p.x, p.y, p.x + s.width, p.y + s.height] as const;
    });
    const trimBox = boxes.length
      ? [0, 1, 2, 3].map((i) => (i < 2 ? Math.min : Math.max)(...boxes.map((b) => b[i]!)))
      : [0, 0, sheet.width, sheet.height];
    const bleedBox = [
      Math.max(0, trimBox[0]! - bleed),
      Math.max(0, trimBox[1]! - bleed),
      Math.min(sheet.width, trimBox[2]! + bleed),
      Math.min(sheet.height, trimBox[3]! + bleed),
    ];
    const box = (values: number[]) => `[${values.map((v) => n(v / unit)).join(" ")}]`;
    pdf.set(
      sheetIds[index]!,
      `<< /Type /Page /Parent ${tree} 0 R /MediaBox ${box([0, 0, sheet.width, sheet.height])} /TrimBox ${box(trimBox)} /BleedBox ${box(bleedBox)}${unit > 1 ? ` /UserUnit ${n(unit)}` : ""} /Resources ${assembly.resources} 0 R${ink ? " /Group << /S /Transparency /CS /DeviceCMYK >>" : ""} /Contents ${stream} 0 R${marked}${links.length ? ` /Annots [${links.join(" ")}]` : ""} >>`,
    );
  });

  assembly.finish();
  const meaning = structure
    ? structure.finish({
        lang,
        pages: sheets.map((sheet, i) => {
          const page = pages[sheet.placements[0]!.page]!;
          return { id: sheetIds[i]!, name: page.name };
        }),
        place: (id, x, y) => {
          const sheet = sheets[sheetIds.indexOf(id)]!;
          const [place] = sheet.placements;
          const unit = Math.max(1, Math.max(sheet.width, sheet.height) / MAX_POINTS);
          const top = place!.y + pages[place!.page]!.height * scale;
          return goal(id, (place!.x + x * scale) / unit, (top - y * scale) / unit);
        },
      })
    : lang
      ? ` /Lang ${pdfAscii(lang)}`
      : "";
  // How the inks look on the paper they are meant for.
  const intent = ink?.profile
    ? ` /OutputIntents [<< /Type /OutputIntent /S /GTS_PDFX /OutputConditionIdentifier (Custom) /Info ${pdfText(ink.name || "Printer profile")} /DestOutputProfile ${pdf.stream("/N 4 /Alternate /DeviceCMYK", ink.profile)} 0 R >>]`
    : "";
  const id = pdf.fingerprint();
  const facts = metadata ? writeFacts(pdf, { title, lang, date, id }) : null;
  pdf.set(
    catalog,
    `<< /Type /Catalog /Pages ${tree} 0 R /ViewerPreferences << /DisplayDocTitle true >>${meaning}${intent}${facts ? ` /Metadata ${facts.metadata} 0 R` : ""} >>`,
  );
  pdf.set(
    tree,
    `<< /Type /Pages /Count ${sheets.length} /Kids [${sheetIds.map((id) => `${id} 0 R`).join(" ")}] >>`,
  );
  return pdf.finish(catalog, facts?.info ?? null, id, ink ? "1.6" : "1.7");
}
