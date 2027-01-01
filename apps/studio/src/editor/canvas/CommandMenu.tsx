/** Every action by name, and changes in plain words. Type, arrow to it, Enter. */
import {
  CircleHelp,
  Columns3,
  Frame,
  Grid2x2,
  Keyboard,
  LibraryBig,
  type LucideIcon,
  Maximize,
  PanelLeft,
  PenTool,
  Play,
  Redo2,
  Search,
  TextCursorInput,
  Undo2,
  Wand2,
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
import { engineSettings } from "../../engine/settings.ts";
import { commandsNow } from "../../entries/commands.ts";
import { HelpHost, openHelp } from "../../help/HelpHost.tsx";
import type { EditorStore } from "../../store/editor-store.ts";
import { MenuItem } from "../../ui/primitives.tsx";
import { workspaceOf } from "../../workspaces/registry.ts";
import { getBridge } from "../bridge.ts";
import { run } from "../commands.ts";
import { tidyFrames } from "../frames/frame-commands.ts";
import { startDrawing } from "../insert.ts";
import { nodeActions } from "../node-actions.ts";
import { keysNow } from "../own-keys.ts";
import { previewStart } from "../prototype.ts";
import { viewArtboard } from "../selection.ts";
import { useEditorStore } from "../store-context.tsx";
import { typedEdit } from "../typed/typed-edit.ts";
import { actionsFor } from "./tool-actions.ts";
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
  const add = (group: string, label: string, icon: LucideIcon, run: () => void, keys?: string) => {
    const hint = keys && keysNow(keys);
    out.push({ id: `${group}-${label}`, label, icon, group, run, ...(hint && { hint }) });
  };
  add("Tool", "Pen", PenTool, () => startDrawing(store), "P");
  for (const t of TOOLS) {
    if (t.id === "section" && viewArtboard(s)) continue;
    add("Tool", t.label, t.icon, () => s.setTool(t.id), t.key);
  }
  const artboard = Boolean(s.doc.pages[s.activePageId]?.artboard);
  const designing = !engineSettings.getState().off.includes("generate");
  for (const a of actionsFor(workspaceOf(s.doc).id, { artboard, designing })) {
    // These two have a place of their own below and above.
    if (a.id === "pen" || a.id === "grid" || a.id === "preview") continue;
    add("Tool", a.label, a.icon, () => a.run(store));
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
  add("View", "Preview", Play, () => s.present(previewStart(s.doc, s.activePageId)));
  if (layout && layout.size > 1) {
    add("View", "Tidy up frames", Grid2x2, () => tidyFrames(store, layout));
  }
  add("Material", "Create by rule", Wand2, () => s.openPanel("create"));
  add("Material", "Find material", LibraryBig, () => s.openPanel("find"));
  add("Project", "Undo", Undo2, s.undo, "Ctrl+Z");
  add("Project", "Redo", Redo2, s.redo, "Ctrl+Shift+Z");
  add("Project", "Shortcuts", Keyboard, () => s.showShortcuts(true), "?");
  add("Project", "Help", CircleHelp, openHelp);
  for (const { command, disabled, run } of commandsNow(store)) {
    if (disabled) continue;
    const { id, label, icon, hint, group = "Project" } = command;
    out.push({ id: `entry-${id}`, label, icon, group, run, ...(hint && { hint }) });
  }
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
  return (
    <>
      {open ? <Commands store={store} /> : null}
      <HelpHost />
    </>
  );
}

const TYPED = "typed";

function Commands({ store }: { store: EditorStore }) {
  // Read once: the list must not change under the pointer.
  const [commands] = useState(() => commandList(store));
  const [typed, setTyped] = useState("");
  // Shown before it is done: nothing changes until it is chosen.
  const asked = typedEdit(store.getState(), typed);
  const change = asked && "ops" in asked ? asked : null;
  const problem = asked && "problem" in asked ? asked.problem : null;
  const close = () => toolState.setState({ commands: false });
  return (
    <ModalOverlay
      className="command-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => !open && close()}
    >
      <Modal className="pop command-menu">
        <Dialog aria-label="Commands">
          <Autocomplete
            inputValue={typed}
            onInputChange={setTyped}
            filter={(text, input) => text === change?.title || matchCommand(text, input)}
          >
            <SearchField aria-label="Search commands" autoFocus className="command-search">
              <Search size={16} strokeWidth={1.5} aria-hidden />
              <Input placeholder="Search, or type a change such as “headings 48”" />
            </SearchField>
            <Menu
              className="command-list"
              aria-label="Commands"
              onAction={(key) => {
                close();
                // After the dialog gave the focus back.
                setTimeout(() =>
                  key === TYPED && change
                    ? run(store, change.ops, change.title)
                    : commands.find((c) => c.id === key)?.run(),
                );
              }}
              renderEmptyState={() => (
                <p className="hint menu-empty">{problem ?? "No command by that name."}</p>
              )}
            >
              {change ? (
                <MenuItem key={TYPED} id={TYPED} icon={TextCursorInput} note={change.detail}>
                  {change.title}
                </MenuItem>
              ) : null}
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
