/** Opening a studio panel on something already in the project. Small, for direct import. */
import type { Asset, RuneDocument } from "@rune/document";
import type { EditorStore } from "../store/editor-store.ts";

export type StudioPanel = "chart" | "packaging" | "sprites";

let editing: { panel: StudioPanel; assetId: string; nodeId: string | null } | null = null;

export function openStudio(
  store: EditorStore,
  panel: StudioPanel,
  assetId: string | null = null,
  nodeId: string | null = null,
) {
  editing = assetId ? { panel, assetId, nodeId } : null;
  store.getState().openPanel(panel);
}

/** What was asked for, read once. */
export function takeAsked(panel: StudioPanel) {
  const asked = editing?.panel === panel ? editing : null;
  editing = null;
  return asked;
}

export const isDieline = (asset: Asset | undefined) =>
  asset?.kind === "vector" && Boolean(asset.recipe?.generator.startsWith("dieline-"));

/** Elements that show an asset, on pages and in components. */
export const nodesShowing = (doc: RuneDocument, assetId: string) =>
  Object.values(doc.nodes).filter(
    (n) => (n.type === "vector" || n.type === "icon") && n.props.assetId === assetId,
  );
