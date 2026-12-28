/** Frames as PowerPoint slides: text stays text, plain boxes stay shapes, the rest are pictures. */
import type { RuneDocument } from "@rune/document";
import {
  type Slide,
  type SlideColour,
  type SlideFill,
  type SlideItem,
  type SlideParagraph,
  type SlideRun,
  writePptx,
} from "@rune/print";
import { boxOf, colourIn, hasOwnText, isShown, pictureOf, styleOf, wholePicture } from "./dom.ts";
import { layoutPage, type PageLayout, type Resources } from "./layout.ts";

const DEG: Record<string, number> = {
  "to top": 0,
  "to right": 90,
  "to bottom": 180,
  "to left": 270,
};

/** A single CSS `linear-gradient` of plain colours, or null. */
export function gradientOf(image: string): SlideFill | null {
  const found = /^linear-gradient\((.*)\)$/s.exec(image);
  if (!found) return null;
  // Commas inside colour functions do not separate stops.
  const parts = found[1]!.split(/,(?![^(]*\))/).map((p) => p.trim());
  let angle = 180;
  const first = parts[0]!;
  if (/deg$/.test(first)) angle = Number.parseFloat(parts.shift()!);
  else if (first.startsWith("to ")) angle = DEG[parts.shift()!] ?? 180;
  const stops = parts.map((part, i) => {
    const at = /\s(-?[\d.]+)%$/.exec(part);
    const colour = colourIn(at ? part.slice(0, at.index) : part) ?? { hex: "000000", alpha: 0 };
    return { at: at ? Number(at[1]) / 100 : i / Math.max(1, parts.length - 1), colour };
  });
  return stops.length > 1 ? { type: "linear", angle, stops } : null;
}

const cased = (text: string, transform: string) =>
  transform === "uppercase"
    ? text.toUpperCase()
    : transform === "lowercase"
      ? text.toLowerCase()
      : text;

const ALIGN: Record<string, SlideParagraph["align"]> = {
  left: "left",
  center: "center",
  right: "right",
  justify: "justify",
};

/** PowerPoint names sides, not ends, so `start` and `end` are turned into one. */
export function sideOf(align: string, rtl: boolean): SlideParagraph["align"] {
  const end = align === "end" ? !rtl : rtl;
  return ALIGN[align] ?? (end ? "right" : "left");
}

/** The language of a run, which is how PowerPoint picks its right-to-left shaping and proofing. */
export function languageOf(text: string, document: string): string | undefined {
  if (/\p{Script=Hebrew}/u.test(text)) return "he-IL";
  if (!/\p{Script=Arabic}/u.test(text)) return undefined;
  return /^(ar|ur|fa|ps|sd)\b/.test(document) ? document : "ar-SA";
}

/** The element's text as paragraphs of runs, one look to a run. */
function paragraphsOf(el: Element, language: string): SlideParagraph[] {
  const base = styleOf(el);
  const paragraph = (of: Element = el): SlideParagraph => {
    const rtl = styleOf(of).direction === "rtl";
    return {
      align: sideOf(base.textAlign, rtl),
      ...(rtl && { rtl }),
      lineHeight: Number.parseFloat(base.lineHeight) || undefined,
      runs: [],
    };
  };
  const out = [paragraph()];
  const visit = (node: Node) => {
    if (node.nodeType === 3) {
      const parent = node.parentElement!;
      const s = styleOf(parent);
      const verbatim = s.whiteSpace.startsWith("pre");
      const raw = node.textContent ?? "";
      const lines = verbatim ? raw.split("\n") : [raw.replace(/\s+/g, " ")];
      lines.forEach((line, i) => {
        if (i > 0) out.push(paragraph());
        if (!line) return;
        const run: SlideRun = {
          text: cased(line, s.textTransform),
          font: s.fontFamily.split(",")[0]!.replace(/["']/g, "").trim(),
          size: Number.parseFloat(s.fontSize),
          colour: colourIn(s.color) ?? { hex: "000000", alpha: 1 },
          bold: Number(s.fontWeight) >= 600,
          italic: s.fontStyle === "italic",
          underline: s.textDecorationLine.includes("underline"),
          href: parent.closest("a")?.getAttribute("href") ?? undefined,
        };
        const lang = languageOf(line, language);
        if (lang) run.lang = lang;
        out.at(-1)!.runs.push(run);
      });
      return;
    }
    const element = node as Element;
    if (element.localName === "br") {
      out.push(paragraph());
      return;
    }
    if (element !== el && (element.hasAttribute("data-rune-id") || !isShown(element))) return;
    const block = element !== el && /^(block|list-item)$/.test(styleOf(element).display);
    if (block) {
      // A paragraph may run its own way; an empty one is taken over.
      if (out.at(-1)!.runs.length) out.push(paragraph(element));
      else out[out.length - 1] = paragraph(element);
    }
    for (const child of element.childNodes) visit(child);
  };
  visit(el);
  // Spaces at the ends of a paragraph only move centred text off centre.
  for (const p of out) {
    const first = p.runs[0];
    const last = p.runs.at(-1);
    if (first) first.text = first.text.trimStart();
    if (last) last.text = last.text.trimEnd();
  }
  return out.filter((p, i) => p.runs.length || (i > 0 && i < out.length - 1));
}

const nameOf = (el: Element, doc: RuneDocument) => {
  const id = el.getAttribute("data-rune-id") ?? "";
  return doc.nodes[id]?.name ?? doc.nodes[id]?.type ?? el.localName;
};

export async function slideOf(
  doc: RuneDocument,
  layout: PageLayout,
  signal?: AbortSignal,
): Promise<{ slide: Slide; pictured: number }> {
  const items: SlideItem[] = [];
  let pictured = 0;
  const shot = async (el: Element, options: { own?: boolean; pad?: number }) => {
    const found = await pictureOf(layout, el, { density: 2, signal, ...options });
    if (!found) return;
    pictured++;
    items.push({
      kind: "picture",
      name: nameOf(el, doc),
      png: found.png,
      description: el.getAttribute("alt") ?? el.getAttribute("aria-label") ?? "",
      ...found.box,
    });
  };

  const visit = async (el: Element) => {
    signal?.throwIfAborted();
    if (!isShown(el) || el.localName === "script" || el.localName === "style") return;
    if (wholePicture(el)) return shot(el, {});
    const s = styleOf(el);
    const box = boxOf(el);
    const image = s.backgroundImage;
    const gradient = image === "none" ? null : gradientOf(image);
    const uneven = new Set([
      s.borderTopWidth,
      s.borderRightWidth,
      s.borderBottomWidth,
      s.borderLeftWidth,
    ]);
    const radius = Number.parseFloat(s.borderTopLeftRadius) || 0;
    if (s.boxShadow !== "none" || (image !== "none" && !gradient) || uneven.size > 1) {
      await shot(el, { own: true, pad: s.boxShadow === "none" ? 0 : 48 });
    } else if (box.width > 0 && box.height > 0) {
      const colour = colourIn(s.backgroundColor);
      const width = Number.parseFloat(s.borderTopWidth) || 0;
      const ink = s.borderTopStyle !== "none" ? colourIn(s.borderTopColor) : null;
      const fill: SlideFill | undefined =
        gradient ?? (colour ? { type: "solid", colour } : undefined);
      if (fill || (width && ink)) {
        const round = radius >= Math.min(box.width, box.height) / 2 && box.width === box.height;
        items.push({
          kind: "shape",
          name: nameOf(el, doc),
          shape: round ? "ellipse" : radius ? "roundRect" : "rect",
          radius,
          ...box,
          ...(fill && { fill }),
          ...(width && ink && { line: { colour: ink, width } }),
        });
      }
    }
    if (hasOwnText(el)) {
      const pad = (side: "Top" | "Right" | "Bottom" | "Left") =>
        (Number.parseFloat(s[`padding${side}`]) || 0) +
        (Number.parseFloat(s[`border${side}Width`]) || 0);
      const paragraphs = paragraphsOf(el, doc.meta.lang);
      const inner = {
        x: box.x + pad("Left"),
        y: box.y + pad("Top"),
        width: box.width - pad("Left") - pad("Right"),
        height: box.height - pad("Top") - pad("Bottom"),
      };
      if (paragraphs.length && inner.width > 0) {
        // PowerPoint measures type a little differently; a touch of room avoids a new line.
        const spare = Math.max(2, inner.width * 0.02);
        const align = paragraphs[0]!.align;
        items.push({
          kind: "text",
          name: nameOf(el, doc),
          paragraphs,
          ...inner,
          x: inner.x - (align === "center" ? spare / 2 : align === "right" ? spare : 0),
          width: inner.width + spare,
        });
      }
    }
    for (const child of el.children) {
      // Formatted spans were read with their element's text.
      if (hasOwnText(el) && !child.hasAttribute("data-rune-id") && !wholePicture(child)) continue;
      await visit(child);
    }
  };

  const body = layout.document.body;
  for (const child of body.children) await visit(child);
  const background: SlideColour = colourIn(styleOf(body).backgroundColor) ?? {
    hex: "FFFFFF",
    alpha: 1,
  };
  return {
    slide: { width: layout.width, height: layout.height, background, items },
    pictured,
  };
}

export async function exportPptx(
  doc: RuneDocument,
  pageIds: readonly string[],
  options: {
    resources: Resources;
    viewportWidth: number;
    title: string;
    signal?: AbortSignal | undefined;
    onPage?: (done: number, label: string) => void;
  },
): Promise<{ bytes: Uint8Array; pictured: number }> {
  const slides: Slide[] = [];
  let pictured = 0;
  for (const [i, pageId] of pageIds.entries()) {
    options.onPage?.(i, doc.pages[pageId]!.name);
    const layout = await layoutPage(doc, pageId, options.resources, options.viewportWidth);
    try {
      const made = await slideOf(doc, layout, options.signal);
      slides.push(made.slide);
      pictured += made.pictured;
    } finally {
      layout.dispose();
    }
  }
  return { bytes: writePptx(slides, options.title), pictured };
}
