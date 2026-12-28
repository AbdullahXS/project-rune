/** The drawing tools, down the left edge. */
import {
  Circle,
  Combine,
  Hand,
  Hexagon,
  type LucideIcon,
  MousePointer2,
  MoveUpRight,
  Pencil,
  PenTool,
  Scissors,
  Slash,
  Spline,
  Square,
  Star,
  Tangent,
} from "lucide-react";
import { ToggleButton, ToggleButtonGroup, Tooltip, TooltipTrigger } from "react-aria-components";

export type ShapeTool = "rect" | "ellipse" | "polygon" | "star" | "line" | "arrow";
export type VectorTool =
  "select" | "points" | "pen" | "pencil" | "cut" | "width" | "build" | "hand" | ShapeTool;

export const TOOLS: { id: VectorTool; label: string; icon: LucideIcon; key: string }[] = [
  { id: "select", label: "Select", icon: MousePointer2, key: "v" },
  { id: "points", label: "Edit points", icon: Spline, key: "a" },
  { id: "pen", label: "Pen", icon: PenTool, key: "p" },
  { id: "pencil", label: "Pencil", icon: Pencil, key: "b" },
  { id: "cut", label: "Cut", icon: Scissors, key: "c" },
  { id: "width", label: "Width", icon: Tangent, key: "e" },
  { id: "build", label: "Shape builder", icon: Combine, key: "m" },
  { id: "rect", label: "Rectangle", icon: Square, key: "r" },
  { id: "ellipse", label: "Ellipse", icon: Circle, key: "o" },
  { id: "polygon", label: "Polygon", icon: Hexagon, key: "y" },
  { id: "star", label: "Star", icon: Star, key: "t" },
  { id: "line", label: "Line", icon: Slash, key: "l" },
  { id: "arrow", label: "Arrow", icon: MoveUpRight, key: "w" },
  { id: "hand", label: "Pan", icon: Hand, key: "h" },
];
const SHAPES = new Set<VectorTool>(["rect", "ellipse", "polygon", "star", "line", "arrow"]);
export const isShapeTool = (tool: VectorTool): tool is ShapeTool => SHAPES.has(tool);

const nameOf = (t: (typeof TOOLS)[number]) => `${t.label} (${t.key.toUpperCase()})`;

export function ToolRail({
  tool,
  onChange,
}: {
  tool: VectorTool;
  onChange: (t: VectorTool) => void;
}) {
  return (
    <ToggleButtonGroup
      aria-label="Drawing tool"
      orientation="vertical"
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[tool]}
      onSelectionChange={(keys) => {
        const next = [...keys][0];
        if (next !== undefined) onChange(String(next) as VectorTool);
      }}
      className="ve-rail"
    >
      {TOOLS.map((t) => (
        <TooltipTrigger key={t.id} delay={200} closeDelay={0}>
          <ToggleButton
            id={t.id}
            aria-label={nameOf(t)}
            className="ve-tool"
            data-gap={t.id === "rect" || t.id === "hand" || undefined}
          >
            <t.icon size={16} strokeWidth={1.5} aria-hidden />
          </ToggleButton>
          <Tooltip className="tooltip" placement="right" offset={8}>
            {t.label}
            <span className="tooltip-key">{t.key.toUpperCase()}</span>
          </Tooltip>
        </TooltipTrigger>
      ))}
    </ToggleButtonGroup>
  );
}
