/** Every action by name. Type, arrow to it, Enter. */
import {
  Columns3,
  Frame,
  Grid2x2,
  Keyboard,
  type LucideIcon,
  Maximize,
  PanelLeft,
  PenTool,
  Play,
  Redo2,
  Search,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useState } from "react";
import {
  Autocomplete,
  Dialog,
  Input,
  Menu,
  Modal,
  ModalOverlay,
  SearchField,
} from "react-aria-components";
import type { EditorStore } from "../../store/editor-store.ts";
import { MenuItem } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { tidyFrames } from "../frames/frame-commands.ts";
import { startDrawing } from "../insert.ts";
import { nodeActions } from "../node-actions.ts";
import { viewArtboard } from "../selection.ts";
import { useEditorStore } from "../store-context.tsx";
import { toolState, useToolState } from "./tool-state.ts";
import { TOOLS } from "./tools.ts";
import { getView } from "./view.ts";

interface Command {
  id: string;
  label: string;
  icon: LucideIcon;
  hint?: string;
  group: string;
  run(): void;
}

/** What can be done right now: the selection first, then tools, view and project. */
export function commandList(store: EditorStore): Command[] {
  const s = store.getState();
  const graphic = s.doc.meta.kind === "graphic";
  const view = getView(store);
  const layout = getBridge(store)?.frames();
  const out: Command[] = nodeActions(store).map(({ id, label, icon, hint, under, run }) => ({
    id: `do-${id}`,
    label:
      under === "Copy as"
        ? `Copy as ${label}`
        : under === "Select same"
          ? `Select same ${label.toLowerCase()}`
          : label,
    icon,
    group: "Selection",
    run,
    ...(hint && { hint }),
  }));
  const add = (group: string, label: string, icon: LucideIcon, run: () => void, hint?: string) =>
    out.push({ id: `${group}-${label}`, label, icon, group, run, ...(hint && { hint }) });
  add("Tool", "Pen", PenTool, () => startDrawing(store), "P");
  for (const t of TOOLS) {
    if (graphic && (t.id === "button" || t.id === "divider")) continue;
    if (t.id === "section" && viewArtboard(s)) continue;
    add("Tool", t.label, t.icon, () => s.setTool(t.id), t.key);
  }
  if (view) {
    add("View", "Zoom in", ZoomIn, view.zoomIn, "Ctrl+=");
    add("View", "Zoom out", ZoomOut, view.zoomOut, "Ctrl+-");
    add("View", "Zoom to 100%", Search, view.actual, "Ctrl+1");
    add("View", "Zoom to fit", Maximize, view.fit, "Ctrl+0");
    if (s.selection) add("View", "Zoom to selection", Maximize, view.selection);
  }
  add("View", "Layout grid", Columns3, s.toggleLayoutGrid, "Shift+G");
  add("View", "Side panels", PanelLeft, () => s.togglePanel("both"), "Ctrl+\\");
  add("View", "Preview", Play, () => s.present(s.activePageId));
  if (layout && layout.size > 1) {
    add("View", "Tidy up frames", Grid2x2, () => tidyFrames(store, layout));
  }
  add("Project", "Undo", Undo2, s.undo, "Ctrl+Z");
  add("Project", "Redo", Redo2, s.redo, "Ctrl+Shift+Z");
  add("Project", "Shortcuts", Keyboard, () => s.showShortcuts(true), "?");
  for (const id of s.doc.pageOrder) {
    const page = s.doc.pages[id];
    if (page && id !== s.activePageId) {
      out.push({
        id: `page-${id}`,
        label: `Go to ${page.name}`,
        icon: Frame,
        group: "Pages",
        run: () => s.setActivePage(id),
      });
    }
  }
  return out;
}

/** Every word typed must start a word of the name, or be inside it. */
export function matchCommand(name: string, query: string): boolean {
  const text = name.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

export function CommandMenu() {
  const store = useEditorStore();
  const open = useToolState((s) => s.commands);
  if (!open) return null;
  return <Commands store={store} />;
}

function Commands({ store }: { store: EditorStore }) {
  // Read once: the list must not change under the pointer.
  const [commands] = useState(() => commandList(store));
  const close = () => toolState.setState({ commands: false });
  return (
    <ModalOverlay
      className="command-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => !open && close()}
    >
      <Modal className="command-menu">
        <Dialog aria-label="Commands">
          <Autocomplete filter={(text, input) => matchCommand(text, input)}>
            <SearchField aria-label="Search commands" autoFocus className="command-search">
              <Search size={16} strokeWidth={1.5} aria-hidden />
              <Input placeholder="Search commands" />
            </SearchField>
            <Menu
              className="command-list"
              aria-label="Commands"
              onAction={(key) => {
                close();
                // After the dialog gave the focus back.
                setTimeout(() => commands.find((c) => c.id === key)?.run());
              }}
              renderEmptyState={() => <p className="hint menu-empty">No command by that name.</p>}
            >
              {commands.map((c) => (
                <MenuItem key={c.id} id={c.id} icon={c.icon} {...(c.hint ? { hint: c.hint } : {})}>
                  {c.label}
                </MenuItem>
              ))}
            </Menu>
          </Autocomplete>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
