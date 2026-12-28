/** The drawing tools: their names, keys and place in the column. */
import {
  Circle,
  DraftingCompass,
  Hand,
  LandPlot,
  type LucideIcon,
  MessageSquareText,
  MousePointer2,
  MoveDiagonal,
  PaintBucket,
  Ruler,
  Scissors,
  Slash,
  Spline,
  Square,
  SquareRoundCorner,
  SquareSplitHorizontal,
  Squircle,
  TriangleRight,
  Type,
  Waypoints,
} from "lucide-react";

export type ToolId =
  | "select"
  | "hand"
  | "line"
  | "polyline"
  | "rect"
  | "circle"
  | "arc"
  | "trim"
  | "extend"
  | "fillet"
  | "chamfer"
  | "offset"
  | "dimension"
  | "angle"
  | "leader"
  | "reading"
  | "text"
  | "hatch";

export interface ToolInfo {
  id: ToolId;
  label: string;
  key: string;
  icon: LucideIcon;
  hue: "arrange" | "draw" | "parts" | "text" | "paint";
}

export const TOOL_GROUPS: { label: string; tools: ToolInfo[] }[] = [
  {
    label: "View",
    tools: [
      { id: "select", label: "Select", key: "V", icon: MousePointer2, hue: "arrange" },
      { id: "hand", label: "Pan", key: "H", icon: Hand, hue: "arrange" },
    ],
  },
  {
    label: "Draw",
    tools: [
      { id: "line", label: "Line", key: "L", icon: Slash, hue: "draw" },
      { id: "polyline", label: "Outline", key: "P", icon: Waypoints, hue: "draw" },
      { id: "rect", label: "Rectangle", key: "R", icon: Square, hue: "draw" },
      { id: "circle", label: "Circle", key: "C", icon: Circle, hue: "draw" },
      { id: "arc", label: "Arc", key: "A", icon: Spline, hue: "draw" },
    ],
  },
  {
    label: "Change",
    tools: [
      { id: "trim", label: "Trim", key: "T", icon: Scissors, hue: "parts" },
      { id: "extend", label: "Extend", key: "E", icon: MoveDiagonal, hue: "parts" },
      { id: "offset", label: "Offset", key: "O", icon: Squircle, hue: "parts" },
      { id: "fillet", label: "Round", key: "F", icon: SquareRoundCorner, hue: "parts" },
      { id: "chamfer", label: "Bevel", key: "B", icon: SquareSplitHorizontal, hue: "parts" },
    ],
  },
  {
    label: "Describe",
    tools: [
      { id: "dimension", label: "Dimension", key: "D", icon: Ruler, hue: "text" },
      { id: "angle", label: "Angle", key: "G", icon: TriangleRight, hue: "text" },
      { id: "leader", label: "Leader", key: "N", icon: MessageSquareText, hue: "text" },
      { id: "reading", label: "Area", key: "U", icon: LandPlot, hue: "text" },
      { id: "text", label: "Text", key: "X", icon: Type, hue: "text" },
      { id: "hatch", label: "Hatch", key: "J", icon: PaintBucket, hue: "paint" },
    ],
  },
];
export const TOOLS = TOOL_GROUPS.flatMap((g) => g.tools);
export const DraftingIcon = DraftingCompass;
