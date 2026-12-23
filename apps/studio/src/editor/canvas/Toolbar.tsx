import {
  Circle,
  Frame,
  Hand,
  Image as ImageIcon,
  type LucideIcon,
  Minus,
  MousePointer2,
  RectangleHorizontal,
  SeparatorHorizontal,
  Square,
  Type,
} from "lucide-react";
import { ToggleButton, ToggleButtonGroup, Tooltip, TooltipTrigger } from "react-aria-components";
import type { Tool } from "../../store/editor-store.ts";
import { placeArmedTool } from "../insert.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";

export const TOOLS: { id: Tool; label: string; key: string; icon: LucideIcon }[] = [
  { id: "select", label: "Select", key: "V", icon: MousePointer2 },
  { id: "hand", label: "Hand", key: "H", icon: Hand },
  { id: "text", label: "Text", key: "T", icon: Type },
  { id: "frame", label: "Frame", key: "F", icon: Frame },
  { id: "rectangle", label: "Rectangle", key: "R", icon: Square },
  { id: "ellipse", label: "Ellipse", key: "O", icon: Circle },
  { id: "line", label: "Line", key: "L", icon: Minus },
  { id: "image", label: "Image", key: "I", icon: ImageIcon },
  { id: "button", label: "Button", key: "B", icon: RectangleHorizontal },
  { id: "divider", label: "Divider", key: "D", icon: SeparatorHorizontal },
];

export function Toolbar() {
  const store = useEditorStore();
  const tool = useEditor((s) => s.tool);
  return (
    // Enter on the armed tool places it, so inserting never needs a pointer.
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates from the toolbar buttons
    <div
      className="toolbar-wrap"
      onKeyDownCapture={(e) => {
        const onArmed = (e.target as Element).getAttribute("aria-label");
        if (e.key !== "Enter" || onArmed !== TOOLS.find((t) => t.id === tool)?.label) return;
        if (placeArmedTool(store)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <ToggleButtonGroup
        aria-label="Tools"
        orientation="vertical"
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[tool]}
        onSelectionChange={(keys) => {
          const next = [...keys][0];
          if (next !== undefined) store.getState().setTool(next as Tool);
        }}
        className="toolbar"
      >
        {TOOLS.map(({ id, label, key, icon: Icon }) => (
          <TooltipTrigger key={id} delay={300} closeDelay={0}>
            <ToggleButton id={id} className="tool" aria-label={label}>
              <Icon size={16} strokeWidth={1.75} aria-hidden />
            </ToggleButton>
            <Tooltip className="tooltip" placement="right" offset={6}>
              {label} <span className="tooltip-key">{key}</span>
            </Tooltip>
          </TooltipTrigger>
        ))}
      </ToggleButtonGroup>
    </div>
  );
}
