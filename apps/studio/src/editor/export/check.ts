/** What a format cannot keep, said before the export and not after it. */
import { compose, referencedAssets } from "@rune/compiler";
import {
  assetFiles,
  instanceComponents,
  isMediaAsset,
  outputPages,
  parentChain,
  type RuneDocument,
  type RuneNode,
  type StyleSet,
} from "@rune/document";
import { isWideAsset } from "../../raw/wide.ts";
import { pageOf } from "../quality/model.ts";
import { type ExportFormat, type ExportSettings, isRaster, usesPages } from "./formats.ts";
import { outputSize } from "./raster.ts";

export interface Loss {
  id:
    | "overset"
    | "motion"
    | "states"
    | "links"
    | "interactions"
    | "blur"
    | "size"
    | "colour"
    | "flat";
  label: string;
  /** The elements it concerns, on pages or inside the components those pages use. */
  nodeIds: string[];
  /** Formats that keep it. */
  keptBy: ExportFormat[];
  /** The same export without the part that cannot be done. */
  fix?: { label: string; settings: Partial<ExportSettings> };
}

export interface MissingFile {
  assetId: string;
  name: string;
}

/** Elements that are really drawn: nothing inside a hidden one, components once. */
function drawnNodes(doc: RuneDocument, roots: readonly string[]): RuneNode[] {
  const seen = new Map<string, RuneNode>();
  const visit = (id: string) => {
    const node = doc.nodes[id];
    if (!node || node.hidden || node.style.base.display === "none" || seen.has(id)) return;
    seen.set(id, node);
    for (const child of node.children) visit(child);
    if (node.type === "instance") {
      for (const componentId of instanceComponents(node)) {
        const component = doc.components?.[componentId];
        if (component) visit(component.rootId);
      }
    }
  };
  for (const id of roots) visit(id);
  return [...seen.values()];
}

function rootsOf(doc: RuneDocument, settings: ExportSettings, selection: readonly string[]) {
  if (settings.selectionOnly && isRaster(settings.format)) return [...selection];
  // What a parent page lends is drawn as well.
  return settings.pageIds
    .flatMap((id) => [id, ...parentChain(doc, id)])
    .flatMap((id) => doc.pages[id]?.rootId ?? []);
}

const leads = (href: string | undefined) => Boolean(href && href !== "#");
const hasLink = (node: RuneNode) =>
  ("href" in node.props && leads(node.props.href)) ||
  ("runs" in node.props && (node.props.runs ?? []).some((run) => leads(run.href)));

const changesOnTouch = (style: StyleSet) =>
  [style.hover, style.focus, style.pressed].some((s) => s && Object.keys(s).length > 0);

/** `settings.pageIds` must already be the pages that will be exported. */
export function exportLosses(
  doc: RuneDocument,
  settings: ExportSettings,
  selection: readonly string[] = [],
): Loss[] {
  const { format } = settings;
  const raster = isRaster(format);
  if (format === "tokens" || format === "rune") return [];
  const page = new Set(usesPages(format) ? settings.pageIds : outputPages(doc));
  const overset = [...compose(doc).overset].filter((id) => page.has(pageOf(doc, id) ?? ""));
  const unfit: Loss[] =
    overset.length > 0
      ? [{ id: "overset", label: "Text that does not fit its boxes", nodeIds: overset, keptBy: [] }]
      : [];
  // Paper keeps the letters and shapes of a frame; a responsive page has no drawing of its own.
  if (format === "print" && settings.pageIds.some((id) => !doc.pages[id]?.artboard)) {
    return [...unfit, { id: "flat", label: "Web pages become pictures", nodeIds: [], keptBy: [] }];
  }
  if (!raster && format !== "svg" && format !== "pdf") return unfit;
  const nodes = drawnNodes(doc, rootsOf(doc, settings, selection));
  const losses: Loss[] = [...unfit];
  const add = (
    id: Loss["id"],
    label: string,
    keptBy: ExportFormat[],
    test: (n: RuneNode) => unknown,
  ) => {
    const nodeIds = nodes.filter(test).map((n) => n.id);
    if (nodeIds.length) losses.push({ id, label, nodeIds, keptBy });
  };
  add(
    "motion",
    "Motion",
    ["website"],
    (n) => n.motion?.entrance ?? n.motion?.scroll ?? n.motion?.loop,
  );
  add(
    "states",
    "Hover effects",
    ["website"],
    (n) => n.motion?.hover !== undefined || changesOnTouch(n.style),
  );
  add("interactions", "Interactions", ["website"], (n) => n.interactions ?? n.bind);
  // What stops being separate, editable things.
  const words = ["text", "heading", "button", "link"];
  const isWords = (n: RuneNode) => words.includes(n.type);
  if (format === "pdf") {
    add("flat", "Pages become pictures, words stay searchable", ["print", "svg"], isWords);
  }
  if (format !== "pdf") add("links", "Links", ["pdf", "website"], hasLink);
  if (["pdf", "print", "bmp", "gif", "pptx"].includes(format)) {
    add("colour", "Wide colours of photos", ["png", "jpeg", "webp", "website"], (n) =>
      isWideAsset(doc.assets, "assetId" in n.props ? n.props.assetId : undefined),
    );
  }
  if (format === "svg") {
    add("blur", "Background blur", ["png", "pdf"], (n) => n.style.base.backdropBlur);
  }

  // Frames have a known size. Web pages are only as long as their content turns out to be.
  if (raster && !settings.selectionOnly && !settings.width && !settings.height) {
    const frames = settings.pageIds.flatMap((id) => doc.pages[id]?.artboard ?? []);
    const fits = (scale: number) =>
      frames.every((frame) => {
        try {
          return Boolean(outputSize(frame, { scale }));
        } catch {
          return false;
        }
      });
    const large = settings.scales.filter((scale) => !fits(scale));
    if (large.length > 0) {
      const rest = settings.scales.filter((scale) => !large.includes(scale));
      const names = large.map((scale) => `${scale}x`).join(", ");
      losses.unshift({
        id: "size",
        label: `Too large to draw at ${names}`,
        nodeIds: [],
        keptBy: ["pdf"],
        ...(rest.length > 0 && { fix: { label: `Without ${names}`, settings: { scales: rest } } }),
      });
    }
  }
  return losses;
}

/** The picture shown when a link is shared belongs to a website, not to a picture of a page. */
const withoutSharing = (doc: RuneDocument): RuneDocument => ({
  ...doc,
  meta: { ...doc.meta, seo: undefined },
  pages: Object.fromEntries(
    Object.entries(doc.pages).map(([id, page]) => [id, { ...page, seo: undefined }]),
  ),
});

/** Files the export needs that are not on this device: it would leave them out. */
export async function missingFiles(
  doc: RuneDocument,
  settings: ExportSettings,
  has: (sha256: string) => Promise<boolean>,
  selection: readonly string[] = [],
): Promise<MissingFile[]> {
  const { format } = settings;
  if (format === "tokens") return [];
  const pages = isRaster(format) || format === "svg" || format === "pdf";
  const roots = pages
    ? rootsOf(doc, settings, selection)
    : outputPages(doc).flatMap((id) => doc.pages[id]?.rootId ?? []);
  const used =
    format === "rune"
      ? new Set(Object.keys(doc.assets))
      : referencedAssets(
          pages ? withoutSharing(doc) : doc,
          drawnNodes(doc, roots).map((n) => n.id),
        );
  const out: MissingFile[] = [];
  for (const assetId of used) {
    const asset = doc.assets[assetId];
    if (!asset || asset.kind === "vector" || (format !== "rune" && isMediaAsset(asset))) continue;
    // A project file also carries what an edited picture was made from.
    const files = format === "rune" ? assetFiles(asset) : [asset.storage];
    for (const { sha256 } of files) {
      if (await has(sha256)) continue;
      out.push({ assetId, name: asset.name });
      break;
    }
  }
  return out;
}
