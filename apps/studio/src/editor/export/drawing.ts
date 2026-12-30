/**
 * A page as a drawing that looks like the page. The compiler draws shapes and words; the browser
 * then draws both the page and the drawing, and any element that does not look the same is put in
 * as a picture of itself, with its words lying unseen on top. So a file may hold a picture more
 * than it needs, but never another look.
 */
import { type ExportAsset, exportPageSvg, type SvgShot } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import type { Word } from "@rune/print";
import { encode } from "./encode.ts";
import {
  type Box,
  exportFonts,
  keyOf,
  measureBoxes,
  measureLines,
  type PageLayout,
  type Resources,
  STILL,
  sizesIn,
  toDataUrl,
  under,
  withSizes,
} from "./layout.ts";
import { outgoingFile } from "./outgoing.ts";
import { ONLY_MARKED, pageSvg } from "./raster.ts";
import { loadImage, rasterOf } from "./vector.ts";
import { wordsIn } from "./words.ts";

export interface DrawnPage {
  svg: string;
  words: Map<string, Word[]>;
  /** What became a picture, in words for people. */
  pictured: string[];
}

export async function exportFiles(doc: RuneDocument): Promise<Map<string, ExportAsset>> {
  const out = new Map<string, ExportAsset>();
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind !== "image" && asset.kind !== "font") continue;
    const bytes = await outgoingFile(doc, asset);
    if (bytes) out.set(asset.id, { bytes, fileName: asset.name });
  }
  return out;
}

/**
 * Words as wide as they were measured, as the PDF writes them. Where a browser puts the letters of a
 * page on whole pixels, those of a drawing would otherwise drift away from them along a line.
 */
export const asMeasured = (svg: string) =>
  svg.replace(
    /data-w="([\d.]+)"([^>]*>[^<]*[^<\s]<)/g,
    'textLength="$1" lengthAdjust="spacingAndGlyphs"$2',
  );

const url = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

async function paint(svg: string, width: number, height: number, k = 1) {
  const image = await loadImage(url(svg));
  await image.decode().catch(() => undefined);
  return rasterOf(image, Math.round(width * k), Math.round(height * k));
}

/** Pages this long are compared at a smaller size, to stay within what a canvas can hold. */
const MAX_PIXELS = 24_000_000;
const CELL = 4;
/** How far the average colour of a cell may be off: the soft edges of letters always differ a bit. */
const FAR = 30;
const NEAR = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Cells of 4 by 4 pixels in which two pictures of a page do not look alike. */
export function differences(
  a: { width: number; height: number; data: ArrayLike<number> },
  b: { width: number; height: number; data: ArrayLike<number> },
): { columns: number; rows: number; off: Uint8Array } {
  const columns = Math.floor(a.width / CELL);
  const rows = Math.floor(a.height / CELL);
  const off = new Uint8Array(columns * rows);
  /** How far a cell of one is from the other, moved by some pixels. */
  const apart = (row: number, column: number, dx: number, dy: number) => {
    let [r, g, bl] = [0, 0, 0];
    for (let y = 0; y < CELL; y++) {
      let i = ((row * CELL + y) * a.width + column * CELL) * 4;
      let j = i + (dy * a.width + dx) * 4;
      for (let x = 0; x < CELL; x++, i += 4, j += 4) {
        r += a.data[i]! - b.data[j]!;
        g += a.data[i + 1]! - b.data[j + 1]!;
        bl += a.data[i + 2]! - b.data[j + 2]!;
      }
    }
    return Math.max(Math.abs(r), Math.abs(g), Math.abs(bl)) / (CELL * CELL);
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (apart(row, column, 0, 0) <= FAR) continue;
      // Browsers put letters on whole pixels in a page and between them in a drawing.
      const inner = row > 0 && column > 0 && row < rows - 1 && column < columns - 1;
      if (inner && NEAR.some(([dx, dy]) => apart(row, column, dx, dy) <= FAR)) continue;
      off[row * columns + column] = 1;
    }
  }
  return { columns, rows, off };
}

interface Part {
  key: string;
  el: Element;
  box: Box;
}

/** Elements that do not look right, innermost first in blame: each cell counts for one element. */
export function blame(
  parts: readonly Pick<Part, "key" | "box">[],
  { columns, rows, off }: ReturnType<typeof differences>,
  k = 1,
): string[] {
  const counts = new Map<string, number>();
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      if (!off[row * columns + column]) continue;
      const x = ((column + 0.5) * CELL) / k;
      const y = ((row + 0.5) * CELL) / k;
      // The last one written lies on top.
      const part = parts.findLast(
        ({ box }) =>
          x >= box.x - 2 &&
          x <= box.x + box.width + 2 &&
          y >= box.y - 2 &&
          y <= box.y + box.height + 2,
      );
      if (part) counts.set(part.key, (counts.get(part.key) ?? 0) + 1);
    }
  }
  return parts.flatMap(({ key, box }) => {
    const cells = (box.width * k * box.height * k) / (CELL * CELL);
    const count = counts.get(key) ?? 0;
    return count >= Math.max(5, Math.min(400, cells * 0.012)) ? [key] : [];
  });
}

type Shoot = { key: string; own: boolean };

/** A picture of one element as the page shows it. */
async function shoot(
  layout: PageLayout,
  el: Element,
  { own, behind }: { own: boolean; behind: boolean },
  density: number,
  signal: AbortSignal | undefined,
): Promise<SvgShot | null> {
  const marked: Element[] = [];
  const mark = (target: Element, name: string) => {
    target.setAttribute(name, "");
    marked.push(target);
  };
  // The drawing turns what holds the element, so its picture is taken as if nothing did.
  let still = "";
  if (!behind) {
    for (let up = own ? el : el.parentElement; up; up = up.parentElement) mark(up, "data-xs");
    still = "[data-xs]{transform:none!important}";
  }
  const all = under(layout.document, still, () => el.getBoundingClientRect());
  // Shadows and blurs reach beyond the box; what lies behind frosted glass does not.
  const pad = behind ? 0 : 48;
  const x = Math.max(0, Math.floor(all.x - pad));
  const y = Math.max(0, Math.floor(all.y - pad));
  const width = Math.min(layout.width, Math.ceil(all.right + pad)) - x;
  const height = Math.min(layout.height, Math.ceil(all.bottom + pad)) - y;
  const clean = () => {
    for (const target of marked) {
      for (const name of ["data-xp", "data-xh", "data-xs"]) target.removeAttribute(name);
    }
  };
  if (width < 1 || height < 1) {
    clean();
    return null;
  }
  let css: string;
  if (behind) {
    // Everything that was painted before it stays; what is on it or comes later does not.
    for (const other of layout.document.body.querySelectorAll("*")) {
      const place = el.compareDocumentPosition(other);
      if (place & 4) mark(other, "data-xh");
    }
    css = "[data-xh]{visibility:hidden!important}";
  } else {
    mark(el, "data-xp");
    css = own
      ? `${ONLY_MARKED}[data-xp]{visibility:visible!important;color:transparent!important;text-shadow:none!important}`
      : `${ONLY_MARKED}[data-xp],[data-xp] *{visibility:visible!important}[hidden]{display:none!important}`;
    css += "[data-xp]{mix-blend-mode:normal!important}";
  }
  let svg: string;
  try {
    svg = pageSvg(layout.document, layout.width, layout.height, css + still);
  } finally {
    clean();
  }
  signal?.throwIfAborted();
  const image = await loadImage(url(svg));
  await image.decode().catch(() => undefined);
  const k = Math.min(density, Math.sqrt(16_000_000 / (width * height)));
  const canvas = new OffscreenCanvas(Math.ceil(width * k), Math.ceil(height * k));
  const context = canvas.getContext("2d")!;
  context.drawImage(image, -x * k, -y * k, layout.width * k, layout.height * k);
  const raster = rasterOf(canvas, canvas.width, canvas.height);
  const png = await encode({ kind: "png", raster, options: {} }, signal);
  return { href: toDataUrl(png, "image/png"), box: { x, y, width, height }, own };
}

export async function drawPageAsShapes(
  doc: RuneDocument,
  pageId: string,
  layout: PageLayout,
  options: {
    assets: ReadonlyMap<string, ExportAsset>;
    resources: Resources;
    density: number;
    signal?: AbortSignal | undefined;
  },
): Promise<DrawnPage> {
  const { assets, density, signal, resources } = options;
  const { width, height } = layout;
  const [boxes, lines] = under(layout.document, STILL, () => [
    measureBoxes(layout.document),
    measureLines(layout.document),
  ]);
  const shots = new Map<string, SvgShot>();
  const words = new Map<string, Word[]>();
  const elements = new Map<string, Element>();
  for (const el of layout.document.querySelectorAll("[data-rune-id],[data-rune-part]")) {
    const key = keyOf(el);
    if (key) elements.set(key, el);
  }
  const sized = withSizes(doc, pageId, sizesIn(layout.document));
  const draw = () => {
    const made = exportPageSvg(sized, pageId, {
      assets,
      boxes,
      lines,
      view: { width, height },
      marked: true,
      shots,
    });
    if (!made.ok) throw new Error(made.reason);
    return made;
  };
  const styles = exportFonts(doc, resources).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const named = new Set<string>();
  const take = async ({ key, own }: Shoot, behind: boolean) => {
    const el = elements.get(key);
    if (!el || (shots.has(key) && (own || !shots.get(key)?.own))) return false;
    const shot = await shoot(layout, el, { own, behind }, density, signal);
    if (!shot) return false;
    shots.set(key, shot);
    if (!own) words.set(key, wordsIn(el));
    const id = key.split("/").at(-1)!;
    named.add(doc.nodes[id]?.name || doc.nodes[id]?.type || "element");
    return true;
  };

  let made = draw();
  for (const part of made.unsupported) await take(part, part.own);
  if (made.unsupported.length) made = draw();

  const k = Math.min(1, Math.sqrt(MAX_PIXELS / (width * height)));
  const truth = await paint(pageSvg(layout.document, width, height), width, height, k);
  const parts: Part[] = [...elements].flatMap(([key, el]) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0 ? [{ key, el, box: { x, y, width, height } }] : [];
  });
  for (let round = 0; round < 3; round++) {
    signal?.throwIfAborted();
    const seen = await paint(
      asMeasured(made.svg).replace(/^<svg [^>]*>/, (open) => `${open}<style>${styles}</style>`),
      width,
      height,
      k,
    );
    const wrong = blame(parts, differences(truth, seen), k);
    let changed = false;
    for (const key of wrong) {
      const el = elements.get(key)!;
      const inner = parts.some((p) => p.el !== el && el.contains(p.el));
      // First the ground of a box alone; if that did not help, the box with all that is in it.
      changed = (await take({ key, own: inner && round === 0 }, false)) || changed;
    }
    if (!changed) break;
    made = draw();
  }
  return {
    svg: made.svg,
    words,
    pictured: [
      ...made.warnings.filter((w) => !/^Backdrop blur/.test(w)),
      ...(named.size ? [`Placed as pictures: ${[...named].slice(0, 6).join(", ")}`] : []),
    ],
  };
}
