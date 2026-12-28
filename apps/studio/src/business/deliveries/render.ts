/**
 * Turns a cloud project into delivery files in this browser, with the same export code as the
 * Studio. Loaded only when files are actually made.
 */
import { loadDocument, outputPages, type RuneDocument } from "@rune/document";
import { api } from "../../api/client.ts";
import { errorMessage } from "../../api/messages.ts";
import {
  buildExport,
  type ExportFormat,
  isRaster,
  usesPages,
} from "../../editor/export/formats.ts";
import { getPlatform } from "../../platform/index.ts";
import { createAssetLedger, createAssetSync } from "../../sync/assets.ts";

export { loadDocument };

/** The current cloud copy and its files. Nothing is added to the person's project list. */
export async function loadProject(remoteId: string): Promise<RuneDocument> {
  const remote = await api.projects.get(remoteId);
  if (!remote.ok) throw new Error(errorMessage(remote.error));
  return withFiles(remoteId, remote.data.document);
}

/** A stored version of a project, with the files it uses. */
export async function withFiles(remoteId: string, document: unknown): Promise<RuneDocument> {
  const loaded = loadDocument(document);
  if (!loaded.ok) throw new Error(loaded.message);
  const assets = createAssetSync(api, getPlatform(), createAssetLedger(window.localStorage));
  const pulled = await assets.pull(remoteId, loaded.doc);
  if (!pulled.ok) throw new Error(errorMessage(pulled.error));
  if (pulled.missing > 0)
    throw new Error("Some files of this project aren't in the cloud. Open and sync it first.");
  return loaded.doc;
}

export interface Rendered {
  name: string;
  file: File;
  width: number | null;
  height: number | null;
}

export interface Plan {
  format: ExportFormat;
  pageIds: string[];
  scales: number[];
}

/** One entry per file the plan makes. */
export const jobsOf = (plan: Plan) =>
  usesPages(plan.format)
    ? plan.pageIds.flatMap((pageId) =>
        (isRaster(plan.format) ? plan.scales : [1]).map((scale) => ({ pageId, scale })),
      )
    : [{ pageId: "", scale: 1 }];

export async function renderFile(
  doc: RuneDocument,
  plan: Plan,
  job: { pageId: string; scale: number },
): Promise<Rendered> {
  const paged = usesPages(plan.format);
  const out = await buildExport(
    doc,
    {
      format: plan.format,
      pageIds: paged ? [job.pageId] : outputPages(doc),
      scales: [job.scale],
      viewportWidth: 1440,
      pattern: "{page}@{scale}x",
      selectionOnly: false,
    },
    { selection: [] },
  );
  const page = paged ? doc.pages[job.pageId] : undefined;
  const base = page?.name ?? (plan.format === "website" ? "website" : "source");
  const name = job.scale > 1 ? `${base} ${job.scale}x` : base;
  const extension = out.fileName.split(".").at(-1) ?? "bin";
  return {
    name,
    file: new File([out.blob], `${name}.${extension}`, { type: out.blob.type }),
    // The server reads raster sizes itself; vectors carry the frame's size.
    width: plan.format === "svg" ? (page?.artboard?.width ?? null) : null,
    height: plan.format === "svg" ? (page?.artboard?.height ?? null) : null,
  };
}
