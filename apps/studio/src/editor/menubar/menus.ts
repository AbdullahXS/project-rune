/** What the menu bar offers right now. Read afresh each time a menu opens. */
import { localBase, localChosen } from "../../api/local.ts";
import { offersServer, reachesOthers } from "../../api/server.ts";
import { engineSettings } from "../../engine/settings.ts";
import { commandsNow } from "../../entries/commands.ts";
import { openHelp } from "../../help/HelpHost.tsx";
import { isPhone } from "../../platform/device.ts";
import { insertForm } from "../../publish/insert-form.ts";
import { ITEM_NAMES, ITEMS, type Item } from "../../second-window/saved.ts";
import { closed, second, toggleItem } from "../../second-window/window.ts";
import {
  type EditorStore,
  selectCanRedo,
  selectCanUndo,
  type Tool,
} from "../../store/editor-store.ts";
import { panelMoves } from "../../workspaces/ArrangeMenu.tsx";
import { arrangementOf, resetArrangement } from "../../workspaces/arrangement.ts";
import { workspaceOf } from "../../workspaces/registry.ts";
import { workspaceView } from "../../workspaces/view-state.ts";
import { getBridge } from "../bridge.ts";
import { actionsFor } from "../canvas/tool-actions.ts";
import { toolState } from "../canvas/tool-state.ts";
import { TOOLS } from "../canvas/tools.ts";
import { getView } from "../canvas/view.ts";
import { tidyFrames } from "../frames/frame-commands.ts";
import { startDrawing } from "../insert.ts";
import { type NodeAction, nodeActions } from "../node-actions.ts";
import { keysNow } from "../own-keys.ts";
import { duplicatePage } from "../pages/page-commands.ts";
import { viewArtboard } from "../selection.ts";
import { handleEditorKey } from "../shortcuts.ts";

export interface Command {
  id: string;
  label: string;
  /** The keys, as written in the shortcuts list. */
  hint?: string;
  disabled?: boolean;
  /** Set on what can be switched on and off. */
  checked?: boolean;
  run(): void;
}
export interface Submenu {
  id: string;
  label: string;
  items: Command[];
}
export type Entry = Command | Submenu;
/** Entries that stand together, with a hairline between sections. */
export type Section = Entry[];
export type MenuId = "rune" | "file" | "edit" | "view" | "insert" | "arrange" | "window" | "help";

export const MENUS: { id: MenuId; label: string }[] = [
  { id: "rune", label: "Rune" },
  { id: "file", label: "File" },
  { id: "edit", label: "Edit" },
  { id: "view", label: "View" },
  { id: "insert", label: "Insert" },
  { id: "arrange", label: "Arrange" },
  { id: "window", label: "Window" },
  { id: "help", label: "Help" },
];

/** What belongs to the window around the editor rather than to the project. */
export interface MenuHost {
  panels: { id: string; title: string; film?: boolean }[];
  dark: boolean;
  signedIn: boolean;
  toggleTheme(): void;
  back(): void;
  exportProject(): void;
  exportRune(): void;
  publish(): void;
  about(): void;
  settings(): void;
  errorLog(): void;
  account(): void;
}

export const isSubmenu = (entry: Entry): entry is Submenu => "items" in entry;

/** Nothing where there is neither a server nor a workspace on this computer. */
function accountLabel(signedIn: boolean): string | null {
  if (signedIn) return localChosen() ? "Your workspace…" : "Account settings";
  if (offersServer()) return "Sign in…";
  return localBase() === null ? null : "Workspace on this computer…";
}

/** Below this the side panels are drawers. */
const narrow = () => globalThis.matchMedia?.("(max-width: 899px)").matches ?? false;

/** What the tracks added stands together, at the end, or above what closes the project. */
export function menuSections(id: MenuId, store: EditorStore, host: MenuHost): Section[] {
  const sections = ownSections(id, store, host);
  const added = commandsNow(store, (c) => c.menu === id).map(({ command, ...rest }) => ({
    id: command.id,
    label: command.label,
    ...(command.hint && { hint: command.hint }),
    ...rest,
  }));
  if (added.length === 0) return sections;
  return sections.toSpliced(id === "file" ? sections.length - 1 : sections.length, 0, added);
}

function ownSections(id: MenuId, store: EditorStore, host: MenuHost): Section[] {
  const s = store.getState();
  const composing = Boolean(s.compositionId);
  // The film and the shape editor have commands of their own; the page is out of reach meanwhile.
  const onPage = !composing && !s.vectorAssetId;
  const workspace = workspaceOf(s.doc).id;
  const off = !onPage;

  const found = new Map<string, NodeAction>(onPage ? nodeActions(store).map((a) => [a.id, a]) : []);
  /** A command on the selection: grey when it does not apply. */
  const node = (key: string, label: string, hint?: string): Command => {
    const a = found.get(key);
    return {
      id: key,
      label: a?.label ?? label,
      ...((a?.hint ?? hint) && { hint: a?.hint ?? hint }),
      disabled: !a,
      run: () => a?.run(),
    };
  };
  /** Only listed while it applies. */
  const maybe = (...keys: string[]): Command[] =>
    keys.flatMap((key) => (found.has(key) ? [node(key, "")] : []));
  const under = (which: NodeAction["under"], key: string, label: string): Submenu => ({
    id: key,
    label,
    items: [...found.values()].filter((a) => a.under === which).map((a) => node(a.id, a.label)),
  });

  const { off: switchedOff } = engineSettings.getState();
  const actions = new Map(
    actionsFor(workspace, {
      artboard: Boolean(s.doc.pages[s.activePageId]?.artboard),
      designing: !switchedOff.includes("generate"),
    }).map((a) => [a.id as string, a]),
  );
  const action = (key: string, disabled = off): Command[] => {
    const a = actions.get(key);
    if (!a) return [];
    const checked = a.on?.(workspaceView.getState(), s.layoutGrid);
    return [
      {
        id: key,
        label: a.label,
        ...(a.hint && { hint: keysNow(a.hint) }),
        ...(checked !== undefined && { checked: checked && !disabled }),
        disabled,
        run: () => a.run(store),
      },
    ];
  };
  const tool = (key: Tool): Command[] =>
    TOOLS.filter((t) => t.id === key).map((t) => ({
      id: `tool-${t.id}`,
      label: t.label,
      hint: keysNow(t.key),
      disabled: off || (t.id === "section" && Boolean(viewArtboard(s))),
      run: () => s.setTool(t.id),
    }));
  const panel = (key: string): Command[] =>
    host.panels
      .filter((p) => p.id === key)
      .map((p) => ({
        id: `panel-${p.id}`,
        label: p.title,
        disabled: composing && !p.film,
        run: () => s.openPanel(p.id),
      }));

  switch (id) {
    case "rune": {
      const account = accountLabel(host.signedIn);
      return [
        [{ id: "about", label: "About Rune", run: host.about }],
        [
          { id: "settings", label: "Settings…", run: host.settings },
          {
            id: "theme",
            label: host.dark ? "Light theme" : "Dark theme",
            run: host.toggleTheme,
          },
        ],
        ...(account ? [[{ id: "account", label: account, run: host.account }]] : []),
      ];
    }
    case "file": {
      const pages: Command[] = s.doc.pageOrder.flatMap((key) => {
        const page = s.doc.pages[key];
        if (!page) return [];
        const checked = key === s.activePageId && !composing;
        return [{ id: `page-${key}`, label: page.name, checked, run: () => s.setActivePage(key) }];
      });
      return [
        [
          ...action("new-page"),
          {
            id: "duplicate-page",
            label: "Duplicate page",
            disabled: off || Boolean(s.componentId),
            run: () => duplicatePage(store, s.activePageId),
          },
          { id: "go", label: "Go to", items: pages },
        ],
        maybe("size", "versions"),
        [
          { id: "save", label: "Save now", hint: "Ctrl+S", run: () => void s.flush() },
          { id: "export", label: "Export…", disabled: composing, run: host.exportProject },
          {
            id: "export-rune",
            label: "Export .rune",
            hint: "Ctrl+Shift+S",
            run: host.exportRune,
          },
          ...(reachesOthers()
            ? [{ id: "publish", label: "Publish…", disabled: composing, run: host.publish }]
            : []),
        ],
        [{ id: "back", label: "Close project", run: host.back }],
      ];
    }
    case "edit":
      return [
        [
          {
            id: "undo",
            label: "Undo",
            hint: "Ctrl+Z",
            disabled: !selectCanUndo(s),
            run: s.undo,
          },
          {
            id: "redo",
            label: "Redo",
            hint: "Ctrl+Shift+Z",
            disabled: !selectCanRedo(s),
            run: s.redo,
          },
        ],
        [
          node("cut", "Cut", "Ctrl+X"),
          node("copy", "Copy", "Ctrl+C"),
          node("paste", "Paste", "Ctrl+V"),
          node("paste-place", "Paste in place", "Ctrl+Shift+V"),
          node("paste-over", "Paste over"),
          under("Copy as", "copy-as", "Copy as"),
        ],
        [
          node("copy-style", "Copy style", "Ctrl+Alt+C"),
          node("paste-style", "Paste style", "Ctrl+Alt+V"),
        ],
        [
          ...maybe("edit-text", "bend-text", "outline-text", "edit-shape", "edit-photo"),
          node("duplicate", "Duplicate", "Ctrl+D"),
          node("repeat", "Repeat…"),
          node("delete", "Delete", "Del"),
        ],
        [
          {
            id: "select-all",
            label: "Select all",
            hint: "Ctrl+A",
            disabled: off,
            run: () => {
              handleEditorKey(store, new KeyboardEvent("keydown", { key: "a", ctrlKey: true }));
            },
          },
          under("Select same", "same", "Select same"),
        ],
      ];
    case "view": {
      const view = onPage ? getView(store) : undefined;
      const zoom = (key: string, label: string, run?: () => void, hint?: string): Command => ({
        id: key,
        label,
        ...(hint && { hint }),
        disabled: !run,
        run: () => run?.(),
      });
      // Screen sizes belong to responsive pages.
      const sizes =
        !composing && !s.componentId && !s.doc.pages[s.activePageId]?.artboard
          ? (["desktop", "tablet", "mobile"] as const)
          : [];
      return [
        [
          zoom("zoom-in", "Zoom in", view?.zoomIn, "Ctrl+="),
          zoom("zoom-out", "Zoom out", view?.zoomOut, "Ctrl+-"),
          zoom("zoom-actual", "Zoom to 100%", view?.actual, "Ctrl+1"),
          zoom("zoom-fit", "Zoom to fit", view?.fit, "Ctrl+0"),
          zoom("zoom-selection", "Zoom to selection", s.selection ? view?.selection : undefined),
        ],
        sizes.map((v) => ({
          id: v,
          label: `${v[0]?.toUpperCase()}${v.slice(1)}`,
          checked: s.viewport === v,
          run: () => s.setViewport(v),
        })),
        composing
          ? []
          : (["guided", "advanced"] as const).map((m) => ({
              id: m,
              label: m === "guided" ? "Guided" : "Advanced",
              checked: s.mode === m,
              run: () => s.setMode(m),
            })),
        [...action("grid"), ...action("safe"), ...action("swatches")],
        [...action("preview"), ...action("speaker"), ...action("tile")],
      ];
    }
    case "insert": {
      const library = off || Boolean(s.componentId);
      return [
        [
          {
            id: "library-all",
            label: "Browse…",
            disabled: library,
            run: () => workspaceView.setState({ insert: true }),
          },
          ...action("sections", library),
          ...action("ui-kit", library),
          ...action("graphics", library),
        ],
        [
          ...tool("frame"),
          ...tool("section"),
          ...tool("text"),
          ...tool("image"),
          ...tool("button"),
          ...tool("divider"),
          // It sends only from a page that a server publishes.
          ...(s.doc.meta.kind === "website" && reachesOthers()
            ? [
                {
                  id: "contact-form",
                  label: "Contact form",
                  disabled: off,
                  run: () => void insertForm(store),
                },
              ]
            : []),
        ],
        [
          {
            id: "shapes",
            label: "Shape",
            items: (["rectangle", "ellipse", "line", "arrow", "polygon", "star"] as const).flatMap(
              tool,
            ),
          },
          {
            id: "pen",
            label: "Pen",
            hint: "P",
            disabled: off,
            run: () => startDrawing(store),
          },
          ...tool("pencil"),
          ...action("library"),
        ],
        [...action("photo"), ...action("film", composing)],
        [...panel("create"), ...panel("find")].map((c) => ({ ...c, label: `${c.label}…` })),
      ];
    }
    case "arrange": {
      const layout = onPage ? getBridge(store)?.frames() : undefined;
      return [
        [
          node("group", "Group", "Ctrl+G"),
          node("ungroup", "Ungroup", "Ctrl+Shift+G"),
          node("auto-layout", "Auto layout", "Shift+A"),
        ],
        [
          node("front", "Bring to front", "]"),
          node("forward", "Bring forward", "Ctrl+]"),
          node("backward", "Send backward", "Ctrl+["),
          node("back", "Send to back", "["),
        ],
        [
          under("Align", "align", "Align"),
          node("flip-x", "Flip horizontally", "Shift+H"),
          node("flip-y", "Flip vertically", "Shift+V"),
        ],
        [node("hidden", "Hide", "Ctrl+Shift+H"), node("locked", "Lock", "Ctrl+Shift+L")],
        found.has("edit-component")
          ? maybe("edit-component", "detach")
          : [node("component", "Create component")],
        layout && layout.size > 1
          ? [{ id: "tidy", label: "Tidy up frames", run: () => tidyFrames(store, layout) }]
          : [],
      ];
    }
    case "window": {
      const { win, items } = second.getState();
      const away = (item: Item) => Boolean(win) && items.includes(item);
      const shown = (side: "left" | "right") =>
        !away(side === "left" ? "layers" : "inspector") &&
        (narrow() ? s.drawer === side : !s.hidden[side]);
      const { side } = arrangementOf(workspace);
      return [
        [
          {
            id: "sidebar",
            label: "Sidebar",
            checked: shown("left"),
            disabled: away("layers"),
            run: () => s.togglePanel("left"),
          },
          {
            id: "inspector",
            label: "Inspector",
            checked: shown("right"),
            disabled: away("inspector"),
            run: () => s.togglePanel("right"),
          },
          {
            id: "both",
            label: "Both panels",
            hint: "Ctrl+\\",
            checked: shown("left") && shown("right"),
            run: () => s.togglePanel("both"),
          },
        ],
        host.panels
          .filter((p) => p.id !== "create" && p.id !== "find")
          .map((p) => ({
            id: `panel-${p.id}`,
            label: p.title,
            checked: s.panel === p.id && (!composing || Boolean(p.film)),
            disabled: composing && !p.film,
            run: () => s.openPanel(s.panel === p.id ? null : p.id),
          })),
        // Phones and tablets have one window.
        ...(isPhone()
          ? []
          : [
              [
                {
                  id: "second-window",
                  label: "Second window",
                  items: [
                    ...ITEMS.filter((item) => item !== "timeline" || composing).map((item) => ({
                      id: `second-${item}`,
                      label: ITEM_NAMES[item],
                      checked: away(item),
                      run: () => toggleItem(item),
                    })),
                    { id: "second-back", label: "Bring back", disabled: !win, run: closed },
                  ],
                },
              ],
            ]),
        [
          ...panelMoves(store).map(({ id: key, label, run }) => ({ id: key, label, run })),
          {
            id: "reset-panels",
            label: "Reset panels",
            disabled:
              side.left === "left" &&
              side.right === "right" &&
              !s.hidden.left &&
              !s.hidden.right &&
              Object.keys(arrangementOf(workspace).width).length === 0,
            run: () => resetArrangement(workspace),
          },
        ],
      ];
    }
    case "help":
      return [
        [
          { id: "help", label: "Rune help", run: openHelp },
          {
            id: "commands",
            label: "Search commands",
            hint: "Ctrl+K",
            disabled: off,
            run: () => toolState.setState({ commands: true }),
          },
          {
            id: "shortcuts",
            label: "Shortcuts",
            hint: "?",
            disabled: composing,
            run: () => s.showShortcuts(true),
          },
        ],
        [{ id: "log", label: "Error log", run: host.errorLog }],
      ];
  }
}
