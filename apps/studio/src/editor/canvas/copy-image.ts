/** Copies the selection as a picture. Loaded when first used: it brings the export code. */
import { composeDocument, type ExportAsset, exportPageSvg } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { getPlatform } from "../../platform/index.ts";
import type { EditorStore } from "../../store/editor-store.ts";
import { VIEWPORT_WIDTH } from "../../store/editor-store.ts";
import { targetsOf } from "../commands.ts";
import { layoutPage, loadResources, measureBoxes, measureLines } from "../export/layout.ts";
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
    const blob = await getPlatform().blobs.get(asset.storage.sha256);
    if (blob) out.set(asset.id, { bytes: blob.bytes, fileName: asset.name });
  }
  return out;
}

async function svg(doc: RuneDocument, pageId: string, ids: readonly string[]): Promise<string> {
  const resources = await loadResources(doc, [pageId]);
  const layout = await layoutPage(doc, pageId, resources, VIEWPORT_WIDTH.desktop);
  try {
    const boxes = measureBoxes(layout.document);
    const crop = unionBox(ids.flatMap((id) => boxes[id] ?? []));
    if (!crop) throw new Error("The selection is not visible on this page.");
    const result = exportPageSvg(isolated(doc, ids), pageId, {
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

/** Puts the selection on the system clipboard. Throws with a message for the person. */
export async function copyAsImage(store: EditorStore, format: "png" | "svg"): Promise<void> {
  const { doc, activePageId, viewport } = store.getState();
  const ids = targetsOf(store);
  if (ids.length === 0) return;
  if (format === "svg") {
    await navigator.clipboard.writeText(await svg(doc, activePageId, ids));
    return;
  }
  // The promise goes straight in, so the browser still sees the key press behind it.
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": png(doc, activePageId, ids, VIEWPORT_WIDTH[viewport]) }),
  ]);
}
