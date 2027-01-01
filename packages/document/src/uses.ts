import type { RuneDocument } from "./schema/document.ts";
import type { StyleProps } from "./schema/style.ts";
import { STYLE_TARGETS } from "./schema/style.ts";

/** One place that shows or needs a file. Several references in one place count as one use. */
export type AssetUse = { key: string } & (
  | { at: "node"; nodeId: string; as: "content" | "film" | "icon" | "background" | "override" }
  /** The picture shown when a link is shared; no page means the whole project. */
  | { at: "share"; pageId: string | null }
  | { at: "font"; token: string }
  | { at: "layer"; compositionId: string; layerId: string }
  | { at: "scene"; sceneId: string }
  /** An adjusted picture is made from another. */
  | { at: "source"; assetId: string }
);

/** Answers with another id to point the reference there. */
type Visit = (use: AssetUse, assetId: string) => string | undefined;

type Holder = { assetId?: string | null | undefined };

/** Every reference to a file, wherever a document can hold one. The one list of those places. */
export function visitAssets(
  doc: Omit<RuneDocument, "createdAt" | "updatedAt">,
  visit: Visit,
): void {
  const at = (use: AssetUse, holder: Holder | undefined) => {
    if (!holder?.assetId) return;
    const next = visit(use, holder.assetId);
    if (next !== undefined && next !== holder.assetId) holder.assetId = next;
  };
  const paints = (use: AssetUse, style: StyleProps | undefined) => {
    at(use, style?.backgroundAsset);
    for (const layer of style?.backgroundLayers ?? []) if (layer.type === "image") at(use, layer);
  };
  for (const node of Object.values(doc.nodes)) {
    const use = (as: "content" | "film" | "icon" | "background" | "override"): AssetUse => ({
      key: `node:${node.id}:${as}`,
      at: "node",
      nodeId: node.id,
      as,
    });
    if ("assetId" in node.props) at(use("content"), node.props);
    if (node.type === "image") at(use("film"), node.props.film);
    if (node.type === "button") at(use("icon"), node.props.icon);
    if (node.type === "instance") {
      for (const o of Object.values(node.props.overrides ?? {})) {
        at(use("override"), o);
        for (const part of Object.values(o.parts ?? {})) at(use("override"), part);
      }
    }
    for (const target of STYLE_TARGETS) paints(use("background"), node.style[target]);
  }
  const share = (pageId: string | null, seo: { ogImage?: string | undefined } | undefined) => {
    if (!seo?.ogImage) return;
    const next = visit({ key: `share:${pageId ?? ""}`, at: "share", pageId }, seo.ogImage);
    if (next !== undefined && next !== seo.ogImage) seo.ogImage = next;
  };
  share(null, doc.meta.seo);
  for (const page of Object.values(doc.pages)) share(page.id, page.seo);
  for (const page of Object.values(doc.pages)) {
    for (const [nodeId, o] of Object.entries(page.parent?.overrides ?? {})) {
      at({ key: `node:${nodeId}:page:${page.id}`, at: "node", nodeId, as: "override" }, o);
    }
  }
  for (const [token, font] of Object.entries(doc.dna.font)) {
    at({ key: `font:${token}`, at: "font", token }, font);
  }
  for (const comp of Object.values(doc.compositions ?? {})) {
    for (const layer of Object.values(comp.layers)) {
      const where = { compositionId: comp.id, layerId: layer.id };
      const use: AssetUse = { key: `layer:${comp.id}:${layer.id}`, at: "layer", ...where };
      if ("assetId" in layer.props) at(use, layer.props);
      for (const effect of layer.effects) {
        if (effect.type !== "look") continue;
        const params: { lut?: string | undefined } = effect.params;
        const next = params.lut && visit(use, params.lut);
        if (next && next !== params.lut) params.lut = next;
      }
      if (layer.type === "particles" && layer.props.look.kind === "asset") {
        const { assetIds } = layer.props.look;
        for (const [i, id] of assetIds.entries()) {
          const next = visit(use, id);
          if (next !== undefined && next !== id) assetIds[i] = next;
        }
      }
    }
  }
  for (const scene of Object.values(doc.scenes ?? {})) {
    const use: AssetUse = { key: `scene:${scene.id}`, at: "scene", sceneId: scene.id };
    for (const material of Object.values(scene.materials)) {
      for (const texture of Object.values(material.maps ?? {})) {
        if (texture?.source.kind === "asset") at(use, texture.source);
      }
    }
    for (const o of Object.values(scene.objects)) {
      if (o.type === "vector" || o.type === "model" || o.type === "mesh") at(use, o);
    }
    if (scene.environment.source.kind === "asset") at(use, scene.environment.source);
  }
  for (const asset of Object.values(doc.assets)) {
    if (asset.kind !== "image" || !asset.edit) continue;
    const use: AssetUse = { key: `source:${asset.id}`, at: "source", assetId: asset.id };
    const next = visit(use, asset.edit.source);
    if (next !== undefined && next !== asset.edit.source) asset.edit.source = next;
    const { mask } = asset.edit.adjust;
    if (!mask) continue;
    const other = visit(use, mask.asset);
    if (other !== undefined && other !== mask.asset) mask.asset = other;
  }
}

/** Where a file is used, each place once. */
export function assetUses(doc: Parameters<typeof visitAssets>[0], assetId: string): AssetUse[] {
  const uses = new Map<string, AssetUse>();
  visitAssets(doc, (use, id) => {
    if (id === assetId) uses.set(use.key, use);
    return undefined;
  });
  return [...uses.values()];
}
