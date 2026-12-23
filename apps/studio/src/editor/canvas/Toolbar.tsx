/**
 * The tool column. Each family has one slot that shows the tool used last; the corner mark opens
 * the rest. Double-click keeps a tool in hand after use.
 */
import { SHAPES, toPathNode } from "@rune/graphics";
import { Command, type LucideIcon, PenTool, Shapes } from "lucide-react";
import { lazy, memo, Suspense, useEffect, useState } from "react";
import {
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  Separator,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { Region } from "../../engine/Region.tsx";
import type { Tool } from "../../store/editor-store.ts";
import { MenuItem } from "../../ui/primitives.tsx";
import { placeArmedTool, placeArtwork, startDrawing } from "../insert.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { toolState, useToolState } from "./tool-state.ts";
import { FAMILIES, familyOf, type ToolFamily, type ToolInfo } from "./tools.ts";

const LibraryDialog = lazy(() => import("../vector/LibraryDialog.tsx"));

/** Library shapes that are tools of their own. */
const OWN = ["rectangle", "ellipse", "circle", "line", "polygon", "star"];
const LIBRARY = SHAPES.filter((s) => !OWN.includes(s.id));

function Tip({ label, shortcut }: { label: string; shortcut?: string | undefined }) {
  return (
    <Tooltip className="tooltip" placement="right" offset={8}>
      {label} {shortcut ? <span className="tooltip-key">{shortcut}</span> : null}
    </Tooltip>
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
        <Icon size={16} strokeWidth={1.5} aria-hidden />
      </RacButton>
      <Tip label={label} shortcut={shortcut} />
    </TooltipTrigger>
  );
}

function Slot({ family, tools }: { family: ToolFamily; tools: ToolInfo[] }) {
  const store = useEditorStore();
  const tool = useEditor((s) => s.tool);
  const locked = useEditor((s) => s.toolLocked);
  const shapeId = useEditor((s) => s.shapeId);
  const last = useToolState((s) => s.last[family.id]);
  const library = family.id === "shape" && (tool === "shape" || last === "shape");
  const info = tools.find((t) => t.id === tool) ?? tools.find((t) => t.id === last) ?? tools[0]!;
  const shape =
    library && !tools.some((t) => t.id === tool) && LIBRARY.find((s) => s.id === shapeId);
  const id: Tool = shape ? "shape" : info.id;
  const label = shape ? shape.name : info.label;
  const Icon = info.icon;
  const active = tool === id;
  const more = tools.length > 1 || family.id === "draw";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a shortcut; the tool works without it
    <div
      className="tool-slot"
      data-on={active ? "" : undefined}
      onDoubleClick={(e) => {
        const on = (e.target as Element).closest("[data-tool-id]");
        if (on) store.getState().setTool(id, id !== "select");
      }}
    >
      <ToggleButtonGroup
        aria-label={family.label}
        selectionMode="single"
        selectedKeys={[tool]}
        onSelectionChange={(keys) => {
          // Pressing the tool in hand again keeps it.
          if (keys.size > 0) store.getState().setTool(id);
        }}
      >
        <TooltipTrigger delay={300} closeDelay={0}>
          <ToggleButton
            id={id}
            className="tool"
            aria-label={label}
            data-tool-id={id}
            data-locked={active && locked ? "" : undefined}
          >
            {shape ? <ShapeMark id={shape.id} /> : <Icon size={16} strokeWidth={1.5} aria-hidden />}
          </ToggleButton>
          <Tip label={label} shortcut={shape ? undefined : info.key} />
        </TooltipTrigger>
      </ToggleButtonGroup>
      {more ? (
        <MenuTrigger>
          <RacButton
            className="tool-caret"
            aria-label={
              family.id === "shape" ? "More shapes" : `More ${family.label.toLowerCase()}`
            }
          />
          <Popover placement="right top" offset={6}>
            <RacMenu className="menu tool-menu" aria-label={family.label}>
              {family.id === "draw" ? (
                <MenuItem id="pen" icon={PenTool} hint="P" onAction={() => startDrawing(store)}>
                  Pen
                </MenuItem>
              ) : null}
              {tools.map((t) => (
                <MenuItem
                  key={t.id}
                  id={t.id}
                  icon={t.icon}
                  hint={t.key}
                  onAction={() => store.getState().setTool(t.id)}
                >
                  {t.label}
                </MenuItem>
              ))}
              {family.id === "shape" ? <Separator className="menu-line" /> : null}
              {family.id === "shape"
                ? LIBRARY.map((s) => (
                    <MenuItem
                      key={s.id}
                      id={`library-${s.id}`}
                      icon={MARKS.get(s.id)!}
                      onAction={() => store.getState().setShape(s.id)}
                    >
                      {s.id === "arrow" ? "Block arrow" : s.name}
                    </MenuItem>
                  ))
                : null}
            </RacMenu>
          </Popover>
        </MenuTrigger>
      ) : null}
    </div>
  );
}

/** A library shape as its own icon. */
function ShapeMark({ id, size = 16 }: { id: string; size?: number }) {
  const asset = LIBRARY.find((s) => s.id === id)?.create();
  if (!asset) return null;
  // Library shapes are drawn on a 100 px grid.
  const width = (Math.max(asset.viewBox[2], asset.viewBox[3]) / size) * 1.25;
  return (
    <svg
      width={size}
      height={size}
      viewBox={asset.viewBox.join(" ")}
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinejoin="round"
      strokeLinecap="round"
      overflow="visible"
      aria-hidden
    >
      {Object.values(asset.nodes).map((n) => {
        const path = n.type === "group" ? null : toPathNode(n);
        return path ? <path key={n.id} d={path.d} /> : null;
      })}
    </svg>
  );
}
/** The same as menu icons, made once. */
const MARKS = new Map(
  LIBRARY.map((s) => [
    s.id,
    (({ size }: { size?: number }) => (
      <ShapeMark id={s.id} size={size ?? 15} />
    )) as unknown as LucideIcon,
  ]),
);

/** Follows the tool in hand only, so an edit of the page never draws it again. */
export const Toolbar = memo(function Toolbar() {
  const store = useEditorStore();
  const tool = useEditor((s) => s.tool);
  // Buttons, dividers and sections are parts of pages and screens, not of printed graphics.
  const graphic = useEditor((s) => s.doc.meta.kind === "graphic");
  const sections = useEditor((s) => !s.doc.pages[s.activePageId]?.artboard && !s.componentId);
  const [library, setLibrary] = useState(false);

  // The slot keeps what was used last, however it was chosen.
  useEffect(() => {
    const family = familyOf(tool);
    if (!family) return;
    // Hand and zoom are for a moment: the first slot always leads back to Select.
    if (family.id === "pointer" && tool !== "scale") return;
    toolState.setState((s) => ({ last: { ...s.last, [family.id]: tool } }));
  }, [tool]);
  useEffect(() => {
    if (tool === "select") toolState.setState((s) => ({ last: { ...s.last, pointer: "select" } }));
  }, [tool]);

  const slots = FAMILIES.filter((f) => !(graphic && f.id === "parts")).map((family) => ({
    family,
    tools: family.tools.filter((t) => t.id !== "section" || sections),
  }));
  const slot = (id: string) => {
    const found = slots.find((s) => s.family.id === id);
    return found ? <Slot {...found} /> : null;
  };

  return (
    // Enter on the armed tool places it, so inserting never needs a pointer.
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates from the toolbar buttons
    <div
      className="toolbar-wrap"
      onKeyDownCapture={(e) => {
        const on = (e.target as Element).getAttribute("data-tool-id");
        if (e.key !== "Enter" || on !== tool) return;
        if (placeArmedTool(store)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div className="toolbar" role="toolbar" aria-label="Tools" aria-orientation="vertical">
        {slot("pointer")}
        <hr />
        {slot("frame")}
        {slot("shape")}
        {slot("draw")}
        {slot("text")}
        {slot("image")}
        {slot("parts")}
        <hr />
        <Action label="Shapes and icons" icon={Shapes} onPress={() => setLibrary(true)} />
        {slot("eyedropper")}
        <span className="toolbar-gap" />
        <Action
          label="Commands"
          shortcut="Ctrl+K"
          icon={Command}
          onPress={() => toolState.setState({ commands: true })}
        />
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
});
