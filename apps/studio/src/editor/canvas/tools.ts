/** The tools, their families and keys. The toolbar, shortcuts and command menu read this list. */
import {
  Circle,
  Frame,
  Hand,
  Hexagon,
  Image as ImageIcon,
  LayoutPanelTop,
  type LucideIcon,
  Minus,
  MousePointer2,
  MoveUpRight,
  Pencil,
  Pipette,
  RectangleHorizontal,
  Scaling,
  SeparatorHorizontal,
  Square,
  Star,
  Type,
  ZoomIn,
} from "lucide-react";
import type { Tool } from "../../store/editor-store.ts";
import type { FamilyId } from "../../workspaces/setup.ts";
import type { Hue } from "./tool-actions.ts";

export interface ToolInfo {
  id: Tool;
  label: string;
  key: string;
  icon: LucideIcon;
}
export interface ToolFamily {
  id: FamilyId;
  label: string;
  hue: Hue;
  tools: ToolInfo[];
}

export const FAMILIES: ToolFamily[] = [
  {
    id: "pointer",
    label: "Pointer tools",
    hue: "arrange",
    tools: [
      { id: "select", label: "Select", key: "V", icon: MousePointer2 },
      { id: "scale", label: "Scale", key: "K", icon: Scaling },
      { id: "hand", label: "Hand", key: "H", icon: Hand },
      { id: "zoom", label: "Zoom", key: "Z", icon: ZoomIn },
    ],
  },
  {
    id: "frame",
    label: "Frame tools",
    hue: "arrange",
    tools: [
      { id: "frame", label: "Frame", key: "F", icon: Frame },
      { id: "section", label: "Section", key: "Shift+S", icon: LayoutPanelTop },
    ],
  },
  {
    id: "shape",
    label: "Shape tools",
    hue: "draw",
    tools: [
      { id: "rectangle", label: "Rectangle", key: "R", icon: Square },
      { id: "ellipse", label: "Ellipse", key: "O", icon: Circle },
      { id: "line", label: "Line", key: "L", icon: Minus },
      { id: "arrow", label: "Arrow", key: "Shift+L", icon: MoveUpRight },
      { id: "polygon", label: "Polygon", key: "Y", icon: Hexagon },
      { id: "star", label: "Star", key: "S", icon: Star },
    ],
  },
  {
    id: "draw",
    label: "Drawing tools",
    hue: "draw",
    tools: [{ id: "pencil", label: "Pencil", key: "Shift+P", icon: Pencil }],
  },
  {
    id: "text",
    label: "Text tool",
    hue: "text",
    tools: [{ id: "text", label: "Text", key: "T", icon: Type }],
  },
  {
    id: "image",
    label: "Picture tool",
    hue: "media",
    tools: [{ id: "image", label: "Image", key: "I", icon: ImageIcon }],
  },
  {
    id: "parts",
    label: "Page parts",
    hue: "parts",
    tools: [
      { id: "button", label: "Button", key: "B", icon: RectangleHorizontal },
      { id: "divider", label: "Divider", key: "D", icon: SeparatorHorizontal },
    ],
  },
  {
    id: "eyedropper",
    label: "Colour tool",
    hue: "paint",
    tools: [{ id: "eyedropper", label: "Eyedropper", key: "E", icon: Pipette }],
  },
];

export const TOOLS: ToolInfo[] = FAMILIES.flatMap((f) => f.tools);
export const familyOf = (tool: Tool): ToolFamily | undefined =>
  FAMILIES.find((f) => f.tools.some((t) => t.id === tool)) ??
  (tool === "shape" ? FAMILIES.find((f) => f.id === "shape") : undefined);

/** Tools that do not put anything new on the page. */
export const isHelper = (tool: Tool): tool is "select" | "hand" | "scale" | "zoom" | "eyedropper" =>
  tool === "select" ||
  tool === "hand" ||
  tool === "scale" ||
  tool === "zoom" ||
  tool === "eyedropper";
