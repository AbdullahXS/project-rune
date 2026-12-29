/** The files to publish: the website export of the editor, as it is. */
import { pageFileNames } from "@rune/compiler";
import type { RuneDocument } from "@rune/document";
import { buildExport } from "../editor/export/formats.ts";
import { defaultSettings } from "../editor/export/settings.ts";

/**
 * What the server is told about who made a website. 1: pictures are cut to what is shown and hold
 * no camera notes. The server takes versions without it for older ones.
 */
export const EXPORTER = 1;

export async function buildSite(
  doc: RuneDocument,
  activePageId: string,
  signal?: AbortSignal,
): Promise<{ archive: Blob; home: string; warnings: string[] }> {
  const settings = { ...defaultSettings(doc, activePageId), format: "website" as const };
  const made = await buildExport(doc, settings, { selection: [], ...(signal && { signal }) });
  // The server refuses a site without a first page; a prototype may name none "home".
  const [first] = pageFileNames(doc).values();
  const home = made.files.includes("index.html") ? "index.html" : (first ?? "index.html");
  const problems = made.problems.map((p) => `${p.file}: ${p.message}`);
  // A published page may load nothing from elsewhere, unlike a downloaded one.
  // Published, a form does send.
  const kept = made.warnings.filter(
    (w) => !w.includes("only sends on a published page") && !w.startsWith("Social images"),
  );
  const warnings = kept.map((w) =>
    w.includes("from Google Fonts")
      ? "Fonts could not be downloaded, so the published pages use other fonts."
      : w,
  );
  return { archive: made.blob, home, warnings: [...warnings, ...problems] };
}
