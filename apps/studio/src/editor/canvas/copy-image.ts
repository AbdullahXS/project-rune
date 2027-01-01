/** Copies the selection as a picture. Loaded when first used: it brings the export code. */
import { composeDocument, type ExportAsset, exportPageSvg } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import type { EditorStore } from "../../store/editor-store.ts";
import { VIEWPORT_WIDTH, viewportWidth } from "../../store/editor-store.ts";
import { targetsOf } from "../commands.ts";
import {
  layoutPage,
  loadResources,
  measureBoxes,
  measureLines,
  sizesIn,
  withSizes,
} from "../export/layout.ts";
import { outgoing, outgoingFile } from "../export/outgoing.ts";
import { renderPageImage, unionBox } from "../export/raster.ts";
import { ancestors } from "../selection.ts";

/** The document with only `ids` (and what holds them) left to draw. */
export function isolated(source: RuneDocument, ids: readonly string[]): RuneDocument {
  // What a parent page adds is hidden like everything else around the selection.
  const doc = composeDocument(source);
  const holders = new Set(ids.flatMap((id) => ancestors(doc, id)));
  const nodes = { ...doc.nodes };
  for (const id of holders) {
    const node = nodes[id]!;
    const {
      backgroundColor: _color,
      backgroundGradient: _gradient,
      backgroundAsset: _asset,
      backgroundLayers: _layers,
      borderWidth: _border,
      boxShadow: _shadow,
      overflow: _overflow,
      ...base
    } = node.style.base;
    nodes[id] = { ...node, style: { ...node.style, base } } as typeof node;
    for (const child of node.children) {
      if (!holders.has(child) && !ids.includes(child)) {
        nodes[child] = { ...nodes[child]!, hidden: true };
      }
    }
  }
  return { ...doc, nodes };
}

async function png(doc: RuneDocument, pageId: string, ids: readonly string[], width: number) {
  const image = await renderPageImage(doc, pageId, {
    format: "png",
    scale: 2,
    selection: ids,
    viewportWidth: width,
  });
  return image.blob;
}

async function pictures(doc: RuneDocument): Promise<Map<string, ExportAsset>> {
  const out = new Map<string, ExportAsset>();
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind === "vector") continue;
    const bytes = await outgoingFile(doc, asset);
    if (bytes) out.set(asset.id, { bytes, fileName: asset.name });
  }
  return out;
}

async function svg(source: RuneDocument, pageId: string, ids: readonly string[]): Promise<string> {
  // The text goes to other programs and people, like an exported file.
  const doc = await outgoing(source, []);
  const resources = await loadResources(doc, [pageId]);
  const layout = await layoutPage(doc, pageId, resources, VIEWPORT_WIDTH.desktop);
  try {
    const boxes = measureBoxes(layout.document);
    const crop = unionBox(ids.flatMap((id) => boxes[id] ?? []));
    if (!crop) throw new Error("The selection is not visible on this page.");
    const sized = withSizes(doc, pageId, sizesIn(layout.document));
    const result = exportPageSvg(isolated(sized, ids), pageId, {
      assets: await pictures(doc),
      boxes,
      lines: measureLines(layout.document),
    });
    if (!result.ok) throw new Error(result.reason);
    const n = (v: number) => String(Math.round(v * 100) / 100);
    return result.svg.replace(/^<svg [^>]*>/, (open) =>
      open
        .replace(/ width="[^"]*"/, ` width="${n(crop.width)}"`)
        .replace(/ height="[^"]*"/, ` height="${n(crop.height)}"`)
        .replace(
          / viewBox="[^"]*"/,
          ` viewBox="${n(crop.x)} ${n(crop.y)} ${n(crop.width)} ${n(crop.height)}"`,
        ),
    );
  } finally {
    layout.dispose();
  }
}

/**
 * The promise goes straight in, so the browser still sees the key press behind it: Safari and
 * Firefox refuse what comes later.
 */
async function put(type: string, made: Promise<Blob>): Promise<void> {
  try {
    await navigator.clipboard.write([new ClipboardItem({ [type]: made })]);
  } catch {
    // Why the picture could not be made says more than that nothing was copied.
    await made;
    throw new Error("The browser did not allow copying.");
  }
}

/** Puts the selection on the system clipboard. Throws with a message for the person. */
export async function copyAsImage(store: EditorStore, format: "png" | "svg"): Promise<void> {
  const { doc, activePageId, viewport } = store.getState();
  const ids = targetsOf(store);
  if (ids.length === 0) return;
  if (format === "svg") {
    const type = "text/plain";
    return put(
      type,
      svg(doc, activePageId, ids).then((text) => new Blob([text], { type })),
    );
  }
  return put("image/png", png(doc, activePageId, ids, viewportWidth(doc, viewport)));
}
