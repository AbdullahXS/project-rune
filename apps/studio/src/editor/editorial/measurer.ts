/**
 * Measures words and table rows with the browser that also draws them, in a frame of its own that
 * nobody sees. The frame has the project's fonts and tokens; it is kept as long as those stay.
 */
import {
  type Advances,
  classOf,
  compileNodeCss,
  compileStylesheet,
  composeDocument,
  contentOfText,
  cssColor,
  EDITORIAL_PRELUDE,
  googleFontsHref,
  measuresChanged,
  measureVersion,
  pageNodeIds,
  renderNode,
  setMeasurer,
  textChildren,
  toHtml,
  tokenOf,
  usedAxes,
} from "@rune/compiler";
import type { RuneDocument, RuneNode } from "@rune/document";
import { hasRtl } from "@rune/graphics";
import { fontSource } from "../../features/fonts.ts";
import { getPlatform } from "../../platform/index.ts";
import { loadHyphens } from "./hyphens.ts";

interface Frame {
  dna: RuneDocument["dna"];
  fonts: string;
  doc: Document;
  style: HTMLStyleElement;
  host: HTMLElement;
  /** Stylesheet and uploaded fonts have arrived. */
  loaded: Promise<void>;
}
let frame: Frame | null = null;
let iframe: HTMLIFrameElement | null = null;
const uploads = new Map<string, string>();

const HOST = "position:absolute;left:0;top:0;";
/** How long exports wait for fonts that may not come, without a connection. */
const PATIENCE = 4000;
const within = (job: Promise<unknown>) =>
  Promise.race([job, new Promise((done) => setTimeout(done, PATIENCE))]);

const uploadedFonts = (doc: RuneDocument) =>
  Object.values(doc.dna.font).flatMap((f) => {
    const asset = f.source === "asset" && f.assetId ? doc.assets[f.assetId] : undefined;
    return asset?.kind === "font" ? [asset] : [];
  });

function baseCss(doc: RuneDocument): string {
  const css = compileStylesheet(
    { ...doc, pages: {}, pageOrder: [], nodes: {}, flows: undefined },
    [],
    { mode: "canvas", motion: false, assetUrl: (id) => uploads.get(id) },
  );
  return [css, ...EDITORIAL_PRELUDE].join("\n");
}

function frameFor(doc: RuneDocument): Frame | null {
  const axes = usedAxes(doc);
  const fonts = [...uploadedFonts(doc).map((a) => a.id), axes].join();
  if (frame?.dna === doc.dna && frame.fonts === fonts) return frame;
  iframe?.remove();
  iframe = document.createElement("iframe");
  // No scripts can run in it.
  iframe.setAttribute("sandbox", "allow-same-origin");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.cssText =
    "position:fixed;left:-100000px;top:0;border:0;visibility:hidden;width:2000px;height:900px";
  document.body.append(iframe);
  const inner = iframe.contentDocument;
  if (!inner) return null;
  inner.open();
  inner.write("<!doctype html><html><head></head><body></body></html>");
  inner.close();
  const base = inner.createElement("style");
  base.textContent = baseCss(doc);
  const style = inner.createElement("style");
  inner.head.append(base, style);
  const host = inner.createElement("div");
  inner.body.append(host);

  const jobs: Promise<unknown>[] = [];
  const href = fontSource(googleFontsHref(doc.dna, axes));
  if (href) {
    const link = inner.createElement("link");
    link.rel = "stylesheet";
    jobs.push(
      new Promise<void>((done) => {
        link.onload = link.onerror = () => done();
      }),
    );
    link.href = href;
    inner.head.append(link);
  }
  for (const asset of uploadedFonts(doc)) {
    if (uploads.has(asset.id)) continue;
    jobs.push(
      getPlatform()
        .blobs.get(asset.storage.sha256)
        .then((blob) => {
          if (!blob) return;
          const part = new Blob([blob.bytes as BlobPart], { type: asset.storage.mime });
          uploads.set(asset.id, URL.createObjectURL(part));
          base.textContent = baseCss(doc);
        })
        .catch(() => undefined),
    );
  }
  inner.fonts?.addEventListener("loadingdone", measuresChanged);
  const loaded = Promise.all(jobs).then(() => {
    if (jobs.length > 0) measuresChanged();
  });
  frame = { dna: doc.dna, fonts, doc: inner, style, host, loaded };
  return frame;
}

/** Only what makes words wide is given; margins, boxes and columns would get in the way. */
const TYPE_KEYS = [
  "fontFamily",
  "textStyle",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "lineHeight",
  "letterSpacing",
  "textTransform",
  "fontCaps",
  "fontFeatures",
  "fontAxes",
] as const;

function cssOf(doc: RuneDocument, nodes: readonly RuneNode[]): string {
  const seen = new Set<string>();
  return nodes
    .flatMap((node) => {
      const look = classOf(node);
      if (seen.has(look)) return [];
      seen.add(look);
      return compileNodeCss(node, { breakpoints: doc.settings.breakpoints });
    })
    .join("\n");
}

let pen: CanvasRenderingContext2D | null | undefined;

/** The last word of a range may stand left of the first, so what counts is how wide each part is. */
const widthOf = (range: Range) =>
  [...range.getClientRects()].reduce((sum, rect) => sum + rect.width, 0);

function advances(
  doc: RuneDocument,
  node: RuneNode,
  offsets: readonly number[],
  anyDirection: boolean,
): Advances | null {
  if (node.type !== "text" && node.type !== "heading") return null;
  void loadHyphens(doc.meta.lang);
  const own = frameFor(doc);
  if (!own) return null;
  const base: Record<string, unknown> = {};
  for (const key of TYPE_KEYS) {
    if (node.style.base[key] !== undefined) base[key] = node.style.base[key];
  }
  const plain = { ...node, id: "measure", motion: undefined, style: { base } } as RuneNode;
  own.style.textContent = cssOf(doc, [plain]);
  own.host.style.cssText = HOST;
  const tag = node.type === "heading" ? `h${node.props.level ?? 2}` : "p";
  const children = textChildren(
    { ...contentOfText(node), list: undefined, lines: undefined },
    { color: cssColor, font: (v) => tokenOf(v, "font"), href: (h) => h, marks: false },
  );
  own.host.innerHTML = toHtml({
    tag,
    attrs: { class: "r-measure", style: "white-space:nowrap;width:max-content;margin:0" },
    children,
  } as Parameters<typeof toHtml>[0]);
  const el = own.host.firstElementChild!;
  const view = own.doc.defaultView!;
  const css = view.getComputedStyle(el);
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return null;
  pen.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  const metrics = own.doc.createElement("canvas").getContext("2d") ?? pen;
  metrics.font = pen.font;
  const font = metrics.measureText("Hg-");
  const spacing = Number.parseFloat(css.letterSpacing) || 0;

  const walker = own.doc.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = own.doc.createRange();
  const left = el.getBoundingClientRect().left;
  let text = walker.nextNode() as Text | null;
  let start = 0;
  let last = 0;
  const adds = anyDirection && hasRtl(node.props.text);
  if (adds && text) range.setStart(text, 0);
  const x = offsets.map((offset) => {
    while (text && offset > start + text.length) {
      start += text.length;
      const next = walker.nextNode() as Text | null;
      if (!next) break;
      text = next;
    }
    const at = Math.min(text?.length ?? 0, offset - start);
    if (!text || at <= 0) return last;
    if (adds) {
      range.setEnd(text, at);
      last += widthOf(range);
      range.setStart(text, at);
      return last;
    }
    range.setStart(text, at - 1);
    range.setEnd(text, at);
    const rect = range.getBoundingClientRect();
    // A space that is not drawn has no box of its own.
    if (rect.right > left) last = Math.max(last, rect.right - left);
    return last;
  });
  return {
    x,
    hyphen: metrics.measureText("-").width + spacing,
    ascent: font.fontBoundingBoxAscent,
    descent: font.fontBoundingBoxDescent,
  };
}

function rows(doc: RuneDocument, tableId: string, width: number): number[] | null {
  const own = frameFor(doc);
  const table = doc.nodes[tableId];
  const holder = doc.nodes[table?.parentId ?? ""];
  if (!own || !table || !holder) return null;
  const nodes: RuneNode[] = [];
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node) return;
    nodes.push(node);
    for (const child of node.children) visit(child);
  };
  visit(tableId);
  const base: Record<string, unknown> = {};
  for (const key of TYPE_KEYS) {
    if (holder.style.base[key] !== undefined) base[key] = holder.style.base[key];
  }
  const around = { ...holder, id: "measure", children: [], style: { base } } as unknown as RuneNode;
  const el = renderNode(doc, tableId, { mode: "export" });
  if (!el) return null;
  own.style.textContent = cssOf(doc, [around, ...nodes]);
  own.host.style.cssText = `${HOST}width:${width}px`;
  own.host.innerHTML = `<div class="r-measure">${toHtml(el)}</div>`;
  const out = [...own.host.querySelectorAll("tr")].map((r) => r.getBoundingClientRect().height);
  own.host.replaceChildren();
  // Without layout (tests) nothing has a height, and the estimate is better.
  return out.some((h) => h > 0) ? out : null;
}

export const installMeasurer = (): void => setMeasurer({ advances, rows });

/** Waits until fonts and hyphenation are there and the document measures the same twice. */
export async function settleMeasures(doc: RuneDocument, pageIds: readonly string[]): Promise<void> {
  if (composeDocument(doc) === doc) return;
  for (let round = 0; round < 6; round++) {
    const before = measureVersion();
    pageNodeIds(doc, pageIds);
    await loadHyphens(doc.meta.lang);
    if (frame) {
      await within(frame.loaded);
      // Fonts load once something uses them.
      void frame.host.offsetHeight;
      await within(frame.doc.fonts?.ready ?? Promise.resolve());
    }
    if (measureVersion() === before) return;
  }
}
