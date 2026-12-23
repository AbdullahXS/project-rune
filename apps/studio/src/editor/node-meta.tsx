import type { NodeType, RuneNode } from "@rune/document";
import {
  Component as ComponentIcon,
  Heading as HeadingIcon,
  Image as ImageIcon,
  LayoutPanelTop,
  Link as LinkIcon,
  type LucideIcon,
  Minus,
  MousePointerClick,
  Shapes,
  Square,
  Star,
  Type,
} from "lucide-react";
import type { EditorMode } from "../store/editor-store.ts";

export const NODE_ICON: Record<NodeType, LucideIcon> = {
  root: Square,
  section: LayoutPanelTop,
  frame: Square,
  text: Type,
  heading: HeadingIcon,
  image: ImageIcon,
  button: MousePointerClick,
  link: LinkIcon,
  vector: Shapes,
  icon: Star,
  divider: Minus,
  instance: ComponentIcon,
};

const FRIENDLY: Record<NodeType, string> = {
  root: "Page",
  section: "Section",
  frame: "Group",
  text: "Text",
  heading: "Heading",
  image: "Picture",
  button: "Button",
  link: "Link",
  vector: "Shape",
  icon: "Icon",
  divider: "Divider",
  instance: "Component",
};

export const typeLabel = (type: NodeType, mode: EditorMode) =>
  mode === "guided" ? FRIENDLY[type] : type;

/** Editable text prop key for node types that carry content. */
export function contentKey(node: RuneNode): "text" | "label" | null {
  switch (node.type) {
    case "text":
    case "heading":
    case "link":
      return "text";
    case "button":
      return "label";
    default:
      return null;
  }
}

export function contentOf(node: RuneNode): string {
  switch (node.type) {
    case "text":
    case "heading":
    case "link":
      return node.props.text;
    case "button":
      return node.props.label;
    default:
      return "";
  }
}

export function nodeLabel(node: RuneNode, mode: EditorMode): string {
  if (node.name) return node.name;
  const preview = contentOf(node).trim();
  if (preview) return preview.length > 40 ? `${preview.slice(0, 40)}…` : preview;
  return typeLabel(node.type, mode);
}
