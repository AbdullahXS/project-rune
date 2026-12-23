/** The drawing tools, down the left edge as in other design tools. */
import {
  Circle,
  Hand,
  type LucideIcon,
  MousePointer2,
  PenTool,
  Slash,
  Spline,
  Square,
} from "lucide-react";
import { ToggleButton, ToggleButtonGroup, Tooltip, TooltipTrigger } from "react-aria-components";

export type VectorTool = "select" | "points" | "pen" | "rect" | "ellipse" | "line" | "hand";

export const TOOLS: { id: VectorTool; label: string; icon: LucideIcon; key: string }[] = [
  { id: "select", label: "Select", icon: MousePointer2, key: "v" },
  { id: "points", label: "Edit points", icon: Spline, key: "a" },
  { id: "pen", label: "Pen", icon: PenTool, key: "p" },
  { id: "rect", label: "Rectangle", icon: Square, key: "r" },
  { id: "ellipse", label: "Ellipse", icon: Circle, key: "o" },
  { id: "line", label: "Line", icon: Slash, key: "l" },
  { id: "hand", label: "Pan", icon: Hand, key: "h" },
];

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
          <ToggleButton id={t.id} aria-label={nameOf(t)} className="ve-tool">
            <t.icon size={17} strokeWidth={1.75} aria-hidden />
          </ToggleButton>
          <Tooltip className="tooltip" placement="right" offset={8}>
            {t.label}
            <kbd className="ve-kbd">{t.key.toUpperCase()}</kbd>
          </Tooltip>
        </TooltipTrigger>
      ))}
    </ToggleButtonGroup>
  );
}
