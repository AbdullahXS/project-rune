/** The tool column: pointer tools, things to draw, and the shape, pen and icon libraries. */
import { SHAPES } from "@rune/graphics";
import {
  ChevronRight,
  Circle,
  Frame,
  Hand,
  Image as ImageIcon,
  type LucideIcon,
  Minus,
  MousePointer2,
  PenTool,
  RectangleHorizontal,
  SeparatorHorizontal,
  Shapes,
  Square,
  Star,
  Type,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";
import {
  Button as RacButton,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { Region } from "../../engine/Region.tsx";
import type { Tool } from "../../store/editor-store.ts";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { placeArmedTool, placeArtwork, startDrawing } from "../insert.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";

const LibraryDialog = lazy(() => import("../vector/LibraryDialog.tsx"));

interface ToolInfo {
  id: Tool;
  label: string;
  hot: string;
  icon: LucideIcon;
}

const POINTER: ToolInfo[] = [
  { id: "select", label: "Select", hot: "V", icon: MousePointer2 },
  { id: "hand", label: "Hand", hot: "H", icon: Hand },
  { id: "frame", label: "Frame", hot: "F", icon: Frame },
  { id: "text", label: "Text", hot: "T", icon: Type },
];
const SHAPE_TOOLS: ToolInfo[] = [
  { id: "rectangle", label: "Rectangle", hot: "R", icon: Square },
  { id: "ellipse", label: "Ellipse", hot: "O", icon: Circle },
  { id: "line", label: "Line", hot: "L", icon: Minus },
];
const CONTENT: ToolInfo[] = [
  { id: "image", label: "Image", hot: "I", icon: ImageIcon },
  { id: "button", label: "Button", hot: "B", icon: RectangleHorizontal },
  { id: "divider", label: "Divider", hot: "D", icon: SeparatorHorizontal },
];

function Tip({ label, shortcut }: { label: string; shortcut?: string }) {
  return (
    <Tooltip className="tooltip" placement="right" offset={6}>
      {label} {shortcut ? <span className="tooltip-key">{shortcut}</span> : null}
    </Tooltip>
  );
}

function ToolToggle({ id, label, shortcut, icon: Icon }: ToolInfo & { shortcut: string }) {
  return (
    <TooltipTrigger delay={300} closeDelay={0}>
      <ToggleButton id={id} className="tool" aria-label={label}>
        <Icon size={16} aria-hidden />
      </ToggleButton>
      <Tip label={label} shortcut={shortcut} />
    </TooltipTrigger>
  );
}

function Action({
  label,
  shortcut,
  icon: Icon,
  onPress,
}: {
  label: string;
  shortcut?: string;
  icon: LucideIcon;
  onPress: () => void;
}) {
  return (
    <TooltipTrigger delay={300} closeDelay={0}>
      <RacButton className="tool" aria-label={label} onPress={onPress}>
        <Icon size={16} aria-hidden />
      </RacButton>
      <Tip label={label} {...(shortcut ? { shortcut } : {})} />
    </TooltipTrigger>
  );
}

export function Toolbar() {
  const store = useEditorStore();
  const tool = useEditor((s) => s.tool);
  const shapeId = useEditor((s) => s.shapeId);
  // Buttons and dividers are parts of pages and screens, not of printed or social graphics.
  const graphic = useEditor((s) => s.doc.meta.kind === "graphic");
  const [library, setLibrary] = useState(false);
  const content = graphic ? CONTENT.slice(0, 1) : CONTENT;

  const shape = SHAPES.find((s) => s.id === shapeId);
  // The shape slot shows whichever shape was used last.
  const current: ToolInfo =
    tool === "shape" && shape
      ? { id: "shape", label: shape.name, hot: "", icon: Star }
      : (SHAPE_TOOLS.find((t) => t.id === tool) ?? SHAPE_TOOLS[0]!);
  const all = [...POINTER, current, ...content];

  const group = (label: string, tools: ToolInfo[]) => (
    <ToggleButtonGroup
      aria-label={label}
      orientation="vertical"
      selectionMode="single"
      selectedKeys={[tool]}
      onSelectionChange={(keys) => {
        const next = [...keys][0];
        if (next !== undefined) store.getState().setTool(next as Tool);
      }}
      className="tool-group"
    >
      {tools.map((t) => (
        <ToolToggle key={t.id} {...t} shortcut={t.hot} />
      ))}
    </ToggleButtonGroup>
  );

  return (
    // Enter on the armed tool places it, so inserting never needs a pointer.
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates from the toolbar buttons
    <div
      className="toolbar-wrap"
      onKeyDownCapture={(e) => {
        const onArmed = (e.target as Element).getAttribute("aria-label");
        if (e.key !== "Enter" || onArmed !== all.find((t) => t.id === tool)?.label) return;
        if (placeArmedTool(store)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div className="toolbar" role="toolbar" aria-label="Tools" aria-orientation="vertical">
        {group("Pointer tools", POINTER)}
        {group("Shape tool", [current])}
        <Menu
          trigger={
            <RacButton className="tool tool-more" aria-label="More shapes">
              <ChevronRight size={12} aria-hidden />
            </RacButton>
          }
        >
          {SHAPE_TOOLS.map((t) => (
            <MenuItem
              key={t.id}
              id={t.id}
              icon={t.icon}
              hint={t.hot}
              onAction={() => store.getState().setTool(t.id)}
            >
              {t.label}
            </MenuItem>
          ))}
          {SHAPES.filter((s) => !["rectangle", "ellipse", "circle", "line"].includes(s.id)).map(
            (s) => (
              <MenuItem key={s.id} id={s.id} onAction={() => store.getState().setShape(s.id)}>
                {s.name}
              </MenuItem>
            ),
          )}
        </Menu>
        <Action label="Pen" shortcut="P" icon={PenTool} onPress={() => startDrawing(store)} />
        <Action label="Shapes and icons" icon={Shapes} onPress={() => setLibrary(true)} />
        {group("Content tools", content)}
      </div>
      {library ? (
        <Region name="Shapes and icons">
          <Suspense fallback={null}>
            <LibraryDialog
              onClose={() => setLibrary(false)}
              onPick={(asset) => {
                placeArtwork(store, asset);
                setLibrary(false);
              }}
            />
          </Suspense>
        </Region>
      ) : null}
    </div>
  );
}
