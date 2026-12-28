/** A page as mail: rows and columns read from where things lie, so that tables can hold them. */
import type { RuneDocument } from "@rune/document";
import { type EmailBlock, type EmailRun, type EmailType, writeEmail } from "@rune/print";
import { boxOf, colourIn, hasOwnText, isShown, pictureOf, styleOf } from "./dom.ts";
import { type Box, layoutPage, type PageLayout, type Resources } from "./layout.ts";

const WIDTH = 600;

const hex = (value: string) => {
  const c = colourIn(value);
  return c && c.alpha > 0.5 ? `#${c.hex}` : undefined;
};

/** Elements that share a height stand side by side; the others follow one another. */
export function rowsOf<T extends { box: Box }>(items: readonly T[]): T[][] {
  const rows: { bottom: number; items: T[] }[] = [];
  for (const item of [...items].sort((a, b) => a.box.y - b.box.y)) {
    const row = rows.at(-1);
    if (row && item.box.y < row.bottom - Math.min(item.box.height, 8)) {
      row.items.push(item);
      row.bottom = Math.max(row.bottom, item.box.y + item.box.height);
    } else rows.push({ bottom: item.box.y + item.box.height, items: [item] });
  }
  return rows.map((r) => r.items.sort((a, b) => a.box.x - b.box.x));
}

export async function emailOf(
  doc: RuneDocument,
  layout: PageLayout,
  options: { title: string; signal?: AbortSignal | undefined },
): Promise<{ html: string; files: Map<string, Uint8Array>; notes: string[] }> {
  const files = new Map<string, Uint8Array>();
  const notes = new Set<string>();
  const k = Math.min(1, WIDTH / layout.width);
  const px = (v: string) => Math.round((Number.parseFloat(v) || 0) * k);

  const typeOf = (el: Element): EmailType => {
    const s = styleOf(el);
    const size = px(s.fontSize);
    const rtl = s.direction === "rtl";
    // Mail programs know sides better than `start` and `end`.
    const align =
      s.textAlign === "start" || s.textAlign === "end"
        ? (s.textAlign === "end") === rtl
          ? "left"
          : "right"
        : s.textAlign;
    return {
      ...(rtl && { rtl }),
      // Mail programs rarely have web fonts: the family is kept first, with safe ones behind it.
      family: `${s.fontFamily.replace(/"/g, "'")}, Arial, sans-serif`,
      size,
      weight: Number(s.fontWeight) || 400,
      lineHeight: px(s.lineHeight) || Math.round(size * 1.4),
      colour: hex(s.color) ?? "#000000",
      align: align === "center" || align === "right" || align === "justify" ? align : "left",
    };
  };

  const runsOf = (el: Element): EmailRun[] => {
    const runs: EmailRun[] = [];
    const base = styleOf(el);
    const visit = (node: Node) => {
      if (node.nodeType === 3) {
        const s = styleOf(node.parentElement!);
        const raw = node.textContent ?? "";
        const text = s.whiteSpace.startsWith("pre") ? raw : raw.replace(/\s+/g, " ");
        if (!text) return;
        const link = node.parentElement!.closest("a")?.getAttribute("href");
        runs.push({
          text: s.textTransform === "uppercase" ? text.toUpperCase() : text,
          bold: Number(s.fontWeight) >= 600 && Number(base.fontWeight) < 600,
          italic: s.fontStyle === "italic",
          underline: s.textDecorationLine.includes("underline"),
          colour: s.color === base.color ? undefined : hex(s.color),
          href: link ?? undefined,
        });
        return;
      }
      const element = node as Element;
      if (element.localName === "br") runs.push({ text: "\n" });
      else if (element === el || !element.hasAttribute("data-rune-id")) {
        for (const child of element.childNodes) visit(child);
      }
    };
    visit(el);
    return runs;
  };

  const picture = async (el: Element): Promise<EmailBlock | null> => {
    const shot = await pictureOf(layout, el, { density: 2, signal: options.signal });
    if (!shot) return null;
    const name = `images/picture-${files.size + 1}.png`;
    files.set(name, shot.png);
    const href = el.closest("a")?.getAttribute("href");
    return {
      kind: "image",
      src: name,
      width: Math.round(shot.box.width * k),
      height: Math.round(shot.box.height * k),
      alt: el.getAttribute("alt") ?? el.getAttribute("aria-label") ?? "",
      ...(href && { href }),
    };
  };

  const block = async (el: Element): Promise<EmailBlock | null> => {
    options.signal?.throwIfAborted();
    if (!isShown(el) || el.localName === "script" || el.localName === "style") return null;
    const s = styleOf(el);
    const box = boxOf(el);
    const width = Math.round(box.width * k);
    if (el.localName === "hr") {
      return {
        kind: "rule",
        width,
        colour: hex(s.borderTopColor) ?? "#cccccc",
        thickness: Math.max(1, px(s.borderTopWidth)),
      };
    }
    if (
      ["img", "svg", "video", "canvas"].includes(el.localName) ||
      el.matches("span:has(> .rp-v), .rp-t")
    ) {
      return picture(el);
    }
    if (s.backgroundImage !== "none")
      notes.add("Gradients and background pictures become one colour or are left out.");
    if (s.boxShadow !== "none") notes.add("Shadows are left out: most mail programs ignore them.");
    const padding: [number, number, number, number] = [
      px(s.paddingTop),
      px(s.paddingRight),
      px(s.paddingBottom),
      px(s.paddingLeft),
    ];
    const background = hex(s.backgroundColor);
    const look = {
      background,
      padding,
      radius: px(s.borderTopLeftRadius),
      border:
        s.borderTopStyle !== "none" && px(s.borderTopWidth) && hex(s.borderTopColor)
          ? `${px(s.borderTopWidth)}px ${s.borderTopStyle} ${hex(s.borderTopColor)}`
          : undefined,
    };
    const href = el.localName === "a" ? el.getAttribute("href") : null;
    if (href && background && hasOwnText(el)) {
      return {
        kind: "button",
        width,
        label: el.textContent?.trim() ?? "",
        href,
        type: { ...typeOf(el), align: "center" },
        box: look,
      };
    }
    if (hasOwnText(el)) {
      const tag = /^h[1-3]$/.test(el.localName) ? (el.localName as "h1" | "h2" | "h3") : "p";
      const text: EmailBlock = { kind: "text", tag, width, type: typeOf(el), runs: runsOf(el) };
      if (!background && !look.border) return text;
      return { kind: "box", width, box: look, direction: "column", gap: 0, children: [text] };
    }
    const children = await group([...el.children]);
    if (!children.length && !background) return null;
    return {
      kind: "box",
      width,
      box: look,
      direction: "column",
      gap: px(s.rowGap),
      children,
    };
  };

  const group = async (elements: Element[]): Promise<EmailBlock[]> => {
    const items = elements.filter(isShown).map((el) => ({ el, box: boxOf(el) }));
    const out: EmailBlock[] = [];
    for (const row of rowsOf(items)) {
      const blocks: EmailBlock[] = [];
      for (const { el } of row) {
        const made = await block(el);
        if (made) blocks.push(made);
      }
      if (blocks.length === 1) out.push(blocks[0]!);
      else if (blocks.length > 1) {
        const gap = Math.max(
          0,
          Math.round((row[1]!.box.x - row[0]!.box.x - row[0]!.box.width) * k),
        );
        out.push({
          kind: "box",
          width: blocks.reduce((n, b) => n + b.width, 0),
          box: {},
          direction: "row",
          gap,
          children: blocks,
        });
      }
    }
    return out;
  };

  const body = layout.document.body;
  const blocks = await group([...body.children]);
  const html = writeEmail({
    title: options.title,
    preview: doc.meta.seo?.description,
    width: Math.round(layout.width * k),
    background: "#f2f2f2",
    body: hex(styleOf(body).backgroundColor) ?? "#ffffff",
    lang: doc.meta.lang,
    blocks,
  });
  return { html, files, notes: [...notes] };
}

export async function exportEmail(
  doc: RuneDocument,
  pageId: string,
  options: { resources: Resources; title: string; signal?: AbortSignal | undefined },
) {
  // A web page is laid out at the width mail programs show.
  const layout = await layoutPage(doc, pageId, options.resources, WIDTH);
  try {
    return await emailOf(doc, layout, options);
  } finally {
    layout.dispose();
  }
}
