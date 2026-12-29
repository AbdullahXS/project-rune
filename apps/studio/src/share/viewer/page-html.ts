/** One page of a frozen project as a static document that cannot run anything. For the team. */
import { compilePageCss, googleFontsHref, renderPage, toHtml, usedAxes } from "@rune/compiler";
import { isMediaAsset, loadDocument, outputPages, type RuneDocument } from "@rune/document";
import { frameHtml, type Opened, REVIEW_WIDTH } from "./pages.ts";
import { CannotShow } from "./use-design.ts";

export const pageSize = (doc: RuneDocument, pageId: string) =>
  doc.pages[pageId]?.artboard ?? { width: REVIEW_WIDTH, height: 800 };

export function reviewHtml(
  doc: RuneDocument,
  pageId: string,
  assetUrl: (assetId: string) => string | undefined,
): string {
  const page = renderPage(doc, pageId, {
    mode: "canvas",
    runeIds: true,
    placeholders: true,
    assetUrl,
  });
  return frameHtml({
    fonts: googleFontsHref(doc.dna, usedAxes(doc)),
    css: compilePageCss(doc, pageId, { mode: "canvas", assetUrl }),
    root: page.className,
    dir: page.dir,
    lang: doc.meta.lang,
    html: toHtml(page.children),
  });
}

/** A stored version of a project, checked, with its files. */
export async function openDocument(
  raw: unknown,
  fetchAsset: (sha256: string) => Promise<Blob | ArrayBuffer | null>,
): Promise<Opened> {
  const loaded = loadDocument(raw);
  if (!loaded.ok) throw new CannotShow("This design couldn't be read.");
  const { doc } = loaded;
  const urls = new Map<string, string>();
  for (const asset of Object.values(doc.assets)) {
    // Pages never show footage or sound.
    if (asset.kind === "vector" || isMediaAsset(asset)) continue;
    const blob = await fetchAsset(asset.storage.sha256).catch(() => null);
    if (!blob) continue;
    urls.set(asset.id, URL.createObjectURL(new Blob([blob], { type: asset.storage.mime })));
  }
  return {
    design: {
      pages: outputPages(doc).map((id) => ({
        id,
        name: doc.pages[id]?.name ?? "",
        ...pageSize(doc, id),
        fixed: Boolean(doc.pages[id]?.artboard),
      })),
      html: (id) => reviewHtml(doc, id, (assetId) => urls.get(assetId)),
    },
    close: () => {
      for (const url of urls.values()) URL.revokeObjectURL(url);
    },
  };
}
