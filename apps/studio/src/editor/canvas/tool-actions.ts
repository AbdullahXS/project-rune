/** Buttons of the tool column that do something at once instead of arming a tool. */
import {
  Clapperboard,
  Columns3,
  Grid3x3,
  ImagePlus,
  LayoutList,
  type LucideIcon,
  Palette,
  PenTool,
  Play,
  Presentation,
  Proportions,
  RectangleVertical,
  ScanLine,
  Shapes,
  Sticker,
} from "lucide-react";
import type { EditorStore } from "../../store/editor-store.ts";
import { workspaceOf } from "../../workspaces/registry.ts";
import type { ActionId } from "../../workspaces/setup.ts";
import { setupOf } from "../../workspaces/setup.ts";
import { type WorkspaceView, workspaceView } from "../../workspaces/view-state.ts";
import { openDesignDialog } from "../generate/state.ts";
import { startDrawing } from "../insert.ts";
import { addPage, pageLikeThis } from "../pages/page-commands.ts";
import { previewStart } from "../prototype.ts";

export type Hue = "arrange" | "text" | "paint" | "draw" | "media" | "motion" | "parts";

export interface ToolAction {
  id: ActionId;
  /** As it is called in this workspace. */
  label: string;
  /** In the column, where the whole label has no room. */
  short?: string;
  icon: LucideIcon;
  hue: Hue;
  hint?: string;
  /** Only makes sense while an artboard is shown. */
  artboard?: boolean;
  /** Set on buttons that stay down while something is shown. */
  on?: (view: WorkspaceView, layoutGrid: boolean) => boolean;
  run(store: EditorStore): void;
}

const dialog = (name: WorkspaceView["dialog"]) => () => workspaceView.setState({ dialog: name });
const insert = (tab: WorkspaceView["insert"]) => () => workspaceView.setState({ insert: tab });

export function openFilm(store: EditorStore): void {
  const [first] = Object.keys(store.getState().doc.compositions ?? {});
  if (first) {
    store.getState().openComposition(first);
    return;
  }
  void import("../../features/projects/films.ts").then(({ firstFilm }) => {
    const { doc, dispatch } = store.getState();
    const { composition, ops } = firstFilm(doc, workspaceOf(doc).id);
    if (dispatch(ops, { label: "Add film" }).ok) {
      store.getState().openComposition(composition.id);
    }
  });
}

const ACTIONS: ToolAction[] = [
  { id: "pen", label: "Pen", icon: PenTool, hue: "draw", hint: "P", run: startDrawing },
  {
    id: "library",
    label: "Shapes and icons",
    short: "Shapes",
    icon: Shapes,
    hue: "draw",
    run: dialog("library"),
  },
  { id: "sections", label: "Sections", icon: LayoutList, hue: "parts", run: insert("sections") },
  { id: "ui-kit", label: "UI kit", icon: Proportions, hue: "parts", run: insert("ui") },
  { id: "graphics", label: "Graphics", icon: Sticker, hue: "parts", run: insert("graphic") },
  {
    id: "swatches",
    label: "Colours and type",
    short: "Colours",
    icon: Palette,
    hue: "paint",
    on: (v) => v.swatches,
    run: (store) => {
      const { hidden, drawer, togglePanel } = store.getState();
      const open = !workspaceView.getState().swatches;
      workspaceView.setState({ swatches: open });
      // It opens over the panel of layers, which has to be there.
      const narrow = !window.matchMedia?.("(min-width: 900px)").matches;
      if (open && (narrow ? drawer !== "left" : hidden.left)) togglePanel("left");
    },
  },
  {
    id: "grid",
    label: "Layout grid",
    icon: Columns3,
    hue: "arrange",
    hint: "Shift+G",
    on: (_, grid) => grid,
    run: (store) => store.getState().toggleLayoutGrid(),
  },
  {
    id: "safe",
    label: "Safe areas",
    icon: ScanLine,
    hue: "arrange",
    artboard: true,
    on: (v) => v.safe,
    run: () => workspaceView.setState((v) => ({ safe: !v.safe })),
  },
  {
    id: "tile",
    label: "Repeat preview",
    icon: Grid3x3,
    hue: "arrange",
    artboard: true,
    run: dialog("tile"),
  },
  {
    id: "new-page",
    label: "New page",
    icon: RectangleVertical,
    hue: "arrange",
    run: (store) => addPage(store, pageLikeThis(store)),
  },
  {
    id: "other-size",
    label: "Other size",
    icon: Proportions,
    hue: "arrange",
    artboard: true,
    run: (store) => openDesignDialog({ kind: "size", pageId: store.getState().activePageId }),
  },
  {
    id: "preview",
    label: "Preview",
    icon: Play,
    hue: "motion",
    run: (store) => {
      const { doc, activePageId, present } = store.getState();
      present(previewStart(doc, activePageId));
    },
  },
  {
    id: "speaker",
    label: "Speaker view",
    icon: Presentation,
    hue: "motion",
    artboard: true,
    run: dialog("speaker"),
  },
  { id: "photo", label: "Choose photo", icon: ImagePlus, hue: "media", run: dialog("photo") },
  { id: "film", label: "Film", icon: Clapperboard, hue: "motion", run: openFilm },
];

/** The actions that can be used on this page, named for the workspace. */
export function actionsFor(
  workspace: string,
  { artboard, designing }: { artboard: boolean; designing: boolean },
): ToolAction[] {
  return ACTIONS.filter(
    (a) => (artboard ? a.id !== "sections" : !a.artboard) && (a.id !== "other-size" || designing),
  ).map((a) =>
    a.id === "new-page" ? { ...a, label: `New ${setupOf(workspace).page.one.toLowerCase()}` } : a,
  );
}
