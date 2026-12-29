/**
 * The tool column: the tools of the workspace first, everything else under "All tools". Each family has one slot that shows the tool used last; the corner mark opens
 * the rest. Double-click keeps a tool in hand after use.
 */
import { SHAPES, toPathNode } from "@rune/graphics";
import {
  ChevronRight,
  Command,
  Ellipsis,
  type LucideIcon,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
} from "lucide-react";
import { lazy, memo, Suspense, useEffect, useState } from "react";
import {
  Header,
  MenuSection,
  MenuTrigger,
  Popover,
  Button as RacButton,
  Menu as RacMenu,
  Separator,
  SharedElement,
  SharedElementTransition,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { Region } from "../../engine/Region.tsx";
import { useEngineSettings } from "../../engine/settings.ts";
import type { Tool } from "../../store/editor-store.ts";
import { usePhone } from "../../touch/media.ts";
import { writtenKeys } from "../../ui/keys.ts";
import { MenuItem } from "../../ui/primitives.tsx";
import { setNames, useNames } from "../../workspaces/arrangement.ts";
import { workspaceOf } from "../../workspaces/registry.ts";
import { type ColumnItem, setupOf } from "../../workspaces/setup.ts";
import { useWorkspaceView, workspaceView } from "../../workspaces/view-state.ts";
import "../../workspaces/marks.css";
import { placeArmedTool, placeArtwork, startDrawing } from "../insert.ts";
import { keysNow, useOwnKeys } from "../own-keys.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { actionsFor, type Hue, type ToolAction } from "./tool-actions.ts";
import { toolState, useToolState } from "./tool-state.ts";
import "./tool-column.css";
import { FAMILIES, familyOf, type ToolFamily, type ToolInfo } from "./tools.ts";

const LibraryDialog = lazy(() => import("../vector/LibraryDialog.tsx"));

/** Library shapes that are tools of their own. */
const OWN = ["rectangle", "ellipse", "circle", "line", "polygon", "star"];
const LIBRARY = SHAPES.filter((s) => !OWN.includes(s.id));

function Tip({ label, shortcut }: { label: string; shortcut?: string | undefined }) {
  useOwnKeys();
  const keys = shortcut && writtenKeys(keysNow(shortcut));
  return (
    <Tooltip className="tooltip" placement="right" offset={8}>
      {label} {keys ? <span className="tooltip-key">{keys}</span> : null}
    </Tooltip>
  );
}

function Action({
  label,
  short,
  shortcut,
  icon: Icon,
  hue,
  on,
  onPress,
}: {
  label: string;
  short?: string | undefined;
  shortcut?: string | undefined;
  icon: LucideIcon;
  hue?: Hue;
  /** Left out for buttons that are never down. */
  on?: boolean | undefined;
  onPress: () => void;
}) {
  const face = (
    <>
      <Icon size={20} strokeWidth={1.5} aria-hidden />
      <span className="tool-name">{short ?? label}</span>
    </>
  );
  return (
    <TooltipTrigger delay={300} closeDelay={0}>
      {on === undefined ? (
        <RacButton className="tool hued" data-hue={hue} aria-label={label} onPress={onPress}>
          {face}
        </RacButton>
      ) : (
        <ToggleButton
          className="tool tool-switch hued"
          data-hue={hue}
          aria-label={label}
          isSelected={on}
          onChange={onPress}
        >
          {face}
        </ToggleButton>
      )}
      <Tip label={label} shortcut={shortcut} />
    </TooltipTrigger>
  );
}

function ActionSlot({ action }: { action: ToolAction }) {
  const store = useEditorStore();
  const grid = useEditor((s) => s.layoutGrid);
  const on = useWorkspaceView((v) => action.on?.(v, grid));
  return (
    <Action
      label={action.label}
      short={action.short}
      shortcut={action.hint}
      icon={action.icon}
      hue={action.hue}
      on={on}
      onPress={() => action.run(store)}
    />
  );
}

/** What the workspace leaves out of the column, by family. */
function AllTools({ slots, actions }: { slots: SlotInfo[]; actions: ToolAction[] }) {
  useOwnKeys();
  const store = useEditorStore();
  return (
    <MenuTrigger>
      <RacButton className="tool" aria-label="All tools">
        <Ellipsis size={20} strokeWidth={1.5} aria-hidden />
        <span className="tool-name">All tools</span>
      </RacButton>
      <Popover className="tool-popover" placement={useSide()} offset={10}>
        <RacMenu className="menu tool-menu all-tools" aria-label="All tools">
          {slots.map(({ family, tools }) => (
            <MenuSection key={family.id} className="hued" data-hue={family.hue}>
              <Header>{family.label}</Header>
              {tools.map((t) => (
                <MenuItem
                  key={t.id}
                  id={t.id}
                  icon={t.icon}
                  hint={keysNow(t.key)}
                  onAction={() => store.getState().setTool(t.id)}
                >
                  {t.label}
                </MenuItem>
              ))}
            </MenuSection>
          ))}
          <MenuSection>
            <Header>More</Header>
            {actions.map((a) => (
              <MenuItem
                key={a.id}
                id={`action-${a.id}`}
                icon={a.icon}
                {...(a.hint && { hint: a.hint })}
                onAction={() => a.run(store)}
              >
                {a.label}
              </MenuItem>
            ))}
          </MenuSection>
        </RacMenu>
      </Popover>
    </MenuTrigger>
  );
}

interface SlotInfo {
  family: ToolFamily;
  tools: ToolInfo[];
}

/** The tools lie below the canvas on a phone, beside it elsewhere. */
const useSide = () => (usePhone() ? "top" : "right top");

function Slot({ family, tools }: SlotInfo) {
  useOwnKeys();
  const store = useEditorStore();
  const side = useSide();
  const [open, setOpen] = useState(false);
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
      // The corner is small for a finger: the whole tool opens its family when it is held.
      onContextMenu={(e) => {
        if (!more || (e.nativeEvent as PointerEvent).pointerType !== "touch") return;
        e.preventDefault();
        setOpen(true);
      }}
    >
      <SharedElement name="tool" className="tool-marker" isVisible={active} />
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
            className="tool hued"
            data-hue={family.hue}
            aria-label={label}
            data-tool-id={id}
            data-locked={active && locked ? "" : undefined}
          >
            {shape ? (
              <ShapeMark id={shape.id} size={20} />
            ) : (
              <Icon size={20} strokeWidth={1.5} aria-hidden />
            )}
            <span className="tool-name">{label}</span>
          </ToggleButton>
          <Tip label={label} shortcut={shape ? undefined : info.key} />
        </TooltipTrigger>
      </ToggleButtonGroup>
      {more ? (
        <MenuTrigger isOpen={open} onOpenChange={setOpen}>
          <RacButton
            className="tool-caret"
            aria-label={
              family.id === "shape" ? "More shapes" : `More ${family.label.toLowerCase()}`
            }
          >
            <ChevronRight className="caret-row" aria-hidden />
            <svg className="caret-corner" viewBox="0 0 7 7" fill="currentColor" aria-hidden>
              <path d="M7 1v5a1 1 0 0 1-1 1H1z" />
            </svg>
          </RacButton>
          <Popover className="tool-popover" placement={side} offset={10}>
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
                  hint={keysNow(t.key)}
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
  const workspace = useEditor((s) => workspaceOf(s.doc).id);
  const sections = useEditor((s) => !s.doc.pages[s.activePageId]?.artboard && !s.componentId);
  const artboard = useEditor((s) => Boolean(s.doc.pages[s.activePageId]?.artboard));
  const designing = !useEngineSettings().off.includes("generate");
  const library = useWorkspaceView((v) => v.dialog === "library");
  const closeLibrary = () => workspaceView.setState({ dialog: null });
  const phone = usePhone();
  const names = useNames() && !phone;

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

  const slots: SlotInfo[] = FAMILIES.map((family) => ({
    family,
    tools: family.tools.filter((t) => t.id !== "section" || sections),
  }));
  const actions = actionsFor(workspace, { artboard, designing });
  const groups = setupOf(workspace).tools;
  const listed = new Set<ColumnItem>(groups.flat());
  // The tool in hand always has a place, wherever it was taken from.
  const inHand = familyOf(tool);
  const visitor = inHand && !listed.has(inHand.id) ? inHand.id : null;
  const item = (id: ColumnItem) => {
    const found = slots.find((s) => s.family.id === id);
    if (found) return <Slot key={id} {...found} />;
    const action = actions.find((a) => a.id === id);
    return action ? <ActionSlot key={id} action={action} /> : null;
  };

  return (
    // Enter on the armed tool places it, so inserting never needs a pointer.
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates from the toolbar buttons
    <div
      className="toolbar-wrap"
      data-names={names ? "" : undefined}
      onKeyDownCapture={(e) => {
        const on = (e.target as Element).getAttribute("data-tool-id");
        if (e.key !== "Enter" || on !== tool) return;
        if (placeArmedTool(store)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      <div
        className="toolbar"
        role="toolbar"
        aria-label="Tools"
        aria-orientation={phone ? "horizontal" : "vertical"}
      >
        <SharedElementTransition>
          {groups.map((group) => (
            <div key={group.join()} className="tool-set">
              {group.map(item)}
            </div>
          ))}
          {visitor ? <div className="tool-set">{item(visitor)}</div> : null}
        </SharedElementTransition>
        <span className="toolbar-gap" />
        <div className="tool-set tool-rest">
          <AllTools
            slots={slots.filter((s) => !listed.has(s.family.id))}
            actions={actions.filter((a) => !listed.has(a.id))}
          />
          <Action
            label="Commands"
            shortcut="Ctrl+K"
            icon={Command}
            onPress={() => toolState.setState({ commands: true })}
          />
          {phone ? null : (
            <Action
              label={names ? "Hide names" : "Show names"}
              icon={names ? PanelLeftClose : PanelLeftOpen}
              onPress={() => setNames(!names)}
            />
          )}
        </div>
      </div>
      {library ? (
        <Region name="Shapes and icons">
          <Suspense fallback={null}>
            <LibraryDialog
              onClose={closeLibrary}
              onPick={(asset) => {
                placeArtwork(store, asset);
                closeLibrary();
              }}
            />
          </Suspense>
        </Region>
      ) : null}
    </div>
  );
});
