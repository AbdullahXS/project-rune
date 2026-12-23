/** A layer as it looks: its picture, its colour, or the way it arranges what is in it. */
import {
  type Asset,
  isTokenRef,
  type RuneDocument,
  type RuneNode,
  type VisualDNA,
} from "@rune/document";
import { Columns2, LayoutGrid, Rows2 } from "lucide-react";
import { createContext, useContext } from "react";
import { NODE_ICON } from "../node-meta.tsx";
import { usePanelView } from "../panels/view.ts";
import { useEditor } from "../store-context.tsx";

/** Addresses of stored pictures, worked out once for the whole tree. */
export const LayerPictures = createContext<ReadonlyMap<string, string>>(new Map());

const CONTAINERS = new Set(["section", "frame", "button"]);

/** The fill of a container as a CSS colour, or nothing when it has none of its own. */
export function layerColour(node: RuneNode, dna: VisualDNA): string | undefined {
  if (!CONTAINERS.has(node.type)) return;
  const value = node.style.base?.backgroundColor;
  if (isTokenRef(value)) return dna.color[value.token.replace(/^color\./, "")]?.value;
  return typeof value === "string" && value !== "transparent" ? value : undefined;
}

export const layerPicture = (node: RuneNode, assets: RuneDocument["assets"]): Asset | undefined =>
  node.type === "image" && node.props.assetId ? assets[node.props.assetId] : undefined;

export function LayerIcon({ node }: { node: RuneNode }) {
  const swatches = usePanelView((v) => v.swatches);
  const colour = useEditor((s) => (swatches ? layerColour(node, s.doc.dna) : undefined));
  const picture = useEditor((s) => (swatches ? layerPicture(node, s.doc.assets)?.id : undefined));
  const url = useContext(LayerPictures).get(picture ?? "");
  if (url) return <img className="layer-look" src={url} alt="" />;
  if (colour) return <span className="layer-look" style={{ background: colour }} aria-hidden />;
  const { display, flexDirection } = node.style.base ?? {};
  const Icon =
    node.type !== "frame"
      ? NODE_ICON[node.type]
      : display === "grid"
        ? LayoutGrid
        : display === "flex"
          ? flexDirection?.startsWith("column")
            ? Rows2
            : Columns2
          : NODE_ICON.frame;
  return <Icon size={14} strokeWidth={1.5} className="tree-icon" aria-hidden />;
}
