import { pageNodeIds } from "@rune/compiler";
import type { Asset, RuneDocument } from "@rune/document";
import { layoutPage, loadResources, measureLines } from "../editor/export/layout.ts";
import { outgoing, outgoingFile } from "../editor/export/outgoing.ts";
import { getPlatform } from "../platform/index.ts";
import type { Measured } from "./page-layers.ts";

const byId = (assets: readonly Asset[]) => Object.fromEntries(assets.map((a) => [a.id, a]));

/** Pictures elsewhere in the project need not be cut for this page. */
function croppedOnlyOn(doc: RuneDocument, pageId: string): RuneDocument {
  const here = new Set(pageNodeIds(doc, [pageId]));
  const nodes = { ...doc.nodes };
  for (const node of Object.values(doc.nodes)) {
    if (node.type !== "image" || here.has(node.id)) continue;
    const { crop: _, straighten: __, ...props } = node.props;
    nodes[node.id] = { ...node, props };
  }
  return { ...doc, nodes };
}

/** How the picture is mirrored and turned inside its frame, read from what the page really does. */
function turnOf(transform: string): { turn: 0 | 90 | 180 | 270; mirrored: boolean } {
  const m = /^matrix\(([^)]*)\)$/.exec(transform)?.[1]?.split(",").map(Number) ?? [1, 0, 0, 1];
  const [a = 1, b = 0, c = 0, d = 1] = m;
  const degrees = (Math.round(Math.atan2(-c, d) / (Math.PI / 2)) * 90 + 360) % 360;
  return { turn: degrees as 0 | 90 | 180 | 270, mirrored: a * d - b * c < 0 };
}

/**
 * Keeps the cut pictures that are used as files of the project. What was cut off is in none of them,
 * so it cannot come back in the film or in anything made from it.
 */
async function keep(source: RuneDocument, cut: RuneDocument, elements: Measured[]) {
  const added: Asset[] = [];
  const instead = new Map<string, string>();
  for (const e of elements) {
    const id = e.asset?.id;
    if (!e.asset || !id || source.assets[id]) continue;
    if (!instead.has(id)) {
      const asset = cut.assets[id];
      const bytes = asset?.kind === "image" ? await outgoingFile(cut, asset) : null;
      if (asset?.kind !== "image" || !bytes) throw new Error("A cropped picture could not be cut.");
      const { sha256 } = asset.storage;
      // The same part of the same picture may be in the project from an earlier time.
      const known = Object.values(source.assets).find(
        (a) => a.kind === "image" && a.storage.sha256 === sha256,
      );
      if (known) instead.set(id, known.id);
      else {
        await getPlatform().blobs.put(bytes, asset.storage.mime);
        added.push({ ...asset, storage: { ...asset.storage, key: `local/${sha256}` } });
        instead.set(id, id);
      }
    }
    e.asset.id = instead.get(id) as string;
  }
  return added;
}

/**
 * Lays a page out off screen and reads what is where, in paint order. `doc` is the project with the
 * cut pictures the elements use; `added` are those it did not have yet.
 */
export async function measurePage(source: RuneDocument, pageId: string) {
  const warnings: string[] = [];
  const doc = await outgoing(croppedOnlyOn(source, pageId), warnings);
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
      // The part a flipped or turned picture lies in: its turn goes to the picture itself.
      const placing = el.classList.contains("rp-t");
      measured.notes = [
        ...(set(style.transform) && !placing ? ["rotation, scaling and skew"] : []),
        ...(set(style.filter) || set(style.backdropFilter) ? ["filters and blur"] : []),
        ...(set(style.mixBlendMode, "normal") ? ["blend modes"] : []),
        ...(set(style.textDecorationLine) ? ["underlines and strikes"] : []),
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
        const inner = el.parentElement?.classList.contains("rp-t") ? el.parentElement : null;
        const frame = inner?.closest<HTMLElement>("[data-rune-id]");
        if (inner && frame) {
          const shown = frame.getBoundingClientRect();
          measured.asset.placed = {
            ...turnOf(view.getComputedStyle(inner).transform),
            frame: { x: shown.left, y: shown.top, width: shown.width, height: shown.height },
          };
          const corners = view.getComputedStyle(frame);
          measured.radii = [Number.parseFloat(corners.borderTopLeftRadius) || 0];
          const owner = doc.nodes[frame.getAttribute("data-rune-id") ?? ""];
          if (owner?.name) measured.name = owner.name;
        }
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
    const added = await keep(source, doc, elements);
    return {
      width: layout.width,
      height: layout.height,
      elements,
      added,
      doc: { ...source, assets: { ...source.assets, ...byId(added) } } as RuneDocument,
      warnings: [...warnings, ...resources.warnings],
    };
  } finally {
    layout.dispose();
  }
}
