/** Where a file is used, in the words of the screen, and the change that shows another one there. */
import {
  type Asset,
  type AssetUse,
  assetUses,
  type Operation,
  type RuneDocument,
} from "@rune/document";
import type { EditorMode } from "../../store/editor-store.ts";
import { nodeLabel } from "../node-meta.tsx";
import { componentOf, pageOf } from "../quality/model.ts";

export interface Place {
  key: string;
  use: AssetUse;
  /** The file used there: the one asked about, or an adjusted copy of it. */
  assetId: string;
  adjusted: boolean;
  name: string;
  where: string;
  /** The page to draw it on, when it is on one. */
  pageId: string | null;
}

function describe(
  doc: RuneDocument,
  use: AssetUse,
  mode: EditorMode,
): Pick<Place, "name" | "where" | "pageId"> {
  const page = (id: string | null) => (id ? (doc.pages[id]?.name ?? "") : "");
  switch (use.at) {
    case "node": {
      const pageId = pageOf(doc, use.nodeId);
      const component = pageId ? null : componentOf(doc, use.nodeId);
      const where = component ? doc.components?.[component]?.name : page(pageId);
      const node = doc.nodes[use.nodeId];
      const name = node ? (node.name ?? nodeLabel(node, mode)) : "";
      return { name, where: where ?? "", pageId };
    }
    case "share":
      return { name: "Link preview", where: page(use.pageId) || "Whole project", pageId: null };
    case "font":
      return {
        name: doc.dna.font[use.token]?.family ?? use.token,
        where: "Design system",
        pageId: null,
      };
    case "layer": {
      const comp = doc.compositions?.[use.compositionId];
      return {
        name: comp?.layers[use.layerId]?.name ?? "",
        where: comp?.name ?? "",
        pageId: null,
      };
    }
    case "scene":
      return { name: doc.scenes?.[use.sceneId]?.name ?? "", where: "3D scene", pageId: null };
    case "source":
      return { name: doc.assets[use.assetId]?.name ?? "", where: "", pageId: null };
  }
}

/** Every place, adjusted copies of the picture included: people know both as one picture. */
export function placesOf(doc: RuneDocument, assetId: string, mode: EditorMode = "guided"): Place[] {
  const copies = Object.values(doc.assets).filter(
    (a) => a.kind === "image" && a.edit?.source === assetId,
  );
  return [assetId, ...copies.map((a) => a.id)].flatMap((id) =>
    assetUses(doc, id)
      .filter((use) => use.at !== "source")
      .map((use) => ({
        key: `${id} ${use.key}`,
        use,
        assetId: id,
        adjusted: id !== assetId,
        ...describe(doc, use, mode),
      })),
  );
}

/** `next` is added to the project first when it is not in it yet. */
export function swapOps(doc: RuneDocument, places: readonly Place[], next: Asset): Operation[] {
  const ops: Operation[] = doc.assets[next.id]
    ? []
    : [{ type: "asset.add", params: { asset: next } }];
  const all = new Map<string, Place[]>();
  for (const place of places) all.set(place.assetId, [...(all.get(place.assetId) ?? []), place]);
  for (const [assetId, chosen] of all) {
    const uses = chosen.map((p) => p.use.key);
    ops.push({ type: "asset.swap", params: { assetId, withId: next.id, uses } });
    // An adjusted copy that nothing shows any more is not listed anywhere, so it goes too.
    if (chosen[0]?.adjusted && uses.length === assetUses(doc, assetId).length) {
      ops.push({ type: "asset.remove", params: { assetId } });
    }
  }
  return ops;
}
