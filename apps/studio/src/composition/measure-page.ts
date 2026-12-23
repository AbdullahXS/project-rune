import { pageNodeIds } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { layoutPage, loadResources, measureLines } from "../editor/export/layout.ts";
import type { Measured } from "./page-layers.ts";

/** Lays a page out off screen and reads what is where, in paint order. */
export async function measurePage(doc: RuneDocument, pageId: string) {
  const resources = await loadResources(doc, [pageId]);
  const page = doc.pages[pageId];
  if (!page) throw new Error("This page no longer exists.");
  const layout = await layoutPage(doc, pageId, resources, page.artboard?.width ?? 1440);
  try {
    const inner = layout.document;
    const view = inner.defaultView as Window;
    const byUrl = new Map([...resources.assetUrls].map(([id, url]) => [url, id]));
    const lines = measureLines(inner);
    const ids = new Set(pageNodeIds(doc, [pageId]));
    const elements: Measured[] = [];
    const opacities = new Map<Element, number>();
    for (const el of [inner.body, ...inner.body.querySelectorAll<HTMLElement>("*")]) {
      if (el.closest("svg") && el.tagName.toLowerCase() !== "svg") continue;
      const style = view.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const parent = el.parentElement ? (opacities.get(el.parentElement) ?? 1) : 1;
      const opacity = parent * Number.parseFloat(style.opacity || "1");
      opacities.set(el, opacity);
      const rect = el.getBoundingClientRect();
      const own = el.getAttribute("data-rune-id") ?? "";
      const part = el.getAttribute("data-rune-part");
      const host = part ? el.closest("[data-rune-id]")?.getAttribute("data-rune-id") : "";
      const key = own || (part && host ? `${host}/${part}` : "");
      const node = ids.has(own) || doc.nodes[own] ? doc.nodes[own] : undefined;
      const measured: Measured = {
        name: node?.name ?? (node ? node.type : el.tagName.toLowerCase()),
        box: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
        opacity,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        backgroundSize: style.backgroundSize,
        backgroundPosition: style.backgroundPosition,
        backgroundRepeat: style.backgroundRepeat,
        borders: (["Top", "Right", "Bottom", "Left"] as const).map((side) => ({
          width: Number.parseFloat(style[`border${side}Width`]) || 0,
          color: style[`border${side}Color`],
          style: style[`border${side}Style`],
        })),
        radii: (["TopLeft", "TopRight", "BottomRight", "BottomLeft"] as const).map(
          (corner) => Number.parseFloat(style[`border${corner}Radius`]) || 0,
        ),
        shadow: style.boxShadow,
        textShadow: style.textShadow,
      };
      const url = /url\("([^"]*)"\)/.exec(style.backgroundImage)?.[1];
      const behind = url ? byUrl.get(url) : undefined;
      if (behind) measured.backgroundAsset = behind;
      const set = (value: string | undefined, not = "none") => Boolean(value) && value !== not;
      const edited =
        node?.type === "image" && (node.props.crop || node.props.flip || node.props.turn);
      measured.notes = [
        ...(set(style.transform) ? ["rotation, scaling and skew"] : []),
        ...(set(style.filter) || set(style.backdropFilter) ? ["filters and blur"] : []),
        ...(set(style.mixBlendMode, "normal") ? ["blend modes"] : []),
        ...(set(style.textDecorationLine) ? ["underlines and strikes"] : []),
        ...(edited ? ["picture crop, flip and turn"] : []),
      ];
      measured.name = `${measured.name[0]?.toUpperCase()}${measured.name.slice(1)}`;
      const src = el.tagName === "IMG" ? el.getAttribute("src") : null;
      const assetId = src
        ? byUrl.get(src)
        : node && (node.type === "vector" || node.type === "icon")
          ? (node.props.assetId ?? undefined)
          : undefined;
      const asset = assetId ? doc.assets[assetId] : undefined;
      if (asset?.kind === "image" || asset?.kind === "vector") {
        const fit = style.objectFit;
        measured.asset = {
          id: asset.id,
          kind: asset.kind,
          fit:
            asset.kind === "vector" || fit === "contain"
              ? "contain"
              : fit === "cover"
                ? "cover"
                : "fill",
        };
      }
      const found = key ? lines[key] : undefined;
      if (found?.length && [...el.childNodes].some((n) => n.nodeType === 3)) {
        const size = Number.parseFloat(style.fontSize);
        const left = rect.left + (Number.parseFloat(style.paddingLeft) || 0);
        const right = rect.right - (Number.parseFloat(style.paddingRight) || 0);
        const align = style.textAlign;
        measured.text = {
          lines: found.map((l) => ({ x: l.x, baseline: l.baseline ?? l.y + size, text: l.text })),
          family: style.fontFamily,
          size,
          weight: Number(style.fontWeight) || 400,
          italic: style.fontStyle === "italic",
          lineHeight: Number.parseFloat(style.lineHeight) || size * 1.25,
          tracking: Number.parseFloat(style.letterSpacing) || 0,
          color: style.color,
          align:
            align === "center" ? "center" : align === "right" || align === "end" ? "right" : "left",
          uppercase: style.textTransform === "uppercase",
          left,
          right,
        };
      }
      elements.push(measured);
    }
    return { width: layout.width, height: layout.height, elements, warnings: resources.warnings };
  } finally {
    layout.dispose();
  }
}
