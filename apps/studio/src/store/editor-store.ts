import {
  type CommitResult,
  canRedo,
  canUndo,
  commit,
  createHistory,
  type HistoryState,
  type Operation,
  type RuneDocument,
  record,
  redo as redoHistory,
  undo as undoHistory,
} from "@rune/document";
import type { Problem } from "@rune/engine/errors";
import { createStore, type StoreApi } from "zustand/vanilla";
import { reportError } from "../engine/errors.ts";

export type Viewport = "desktop" | "tablet" | "mobile";
export type EditorMode = "guided" | "advanced";
export type SaveState = "saved" | "saving" | "error";
export type Tool =
  | "select"
  | "hand"
  | "text"
  | "frame"
  | "rectangle"
  | "ellipse"
  | "shape"
  | "line"
  | "image"
  | "button"
  | "divider";

/** Below this the side panels are drawers. Matches ui/styles.css. */
export const NARROW = "(max-width: 899px)";

export const VIEWPORT_WIDTH: Record<Viewport, number> = { desktop: 1440, tablet: 834, mobile: 390 };

export interface EditorState {
  doc: RuneDocument;
  history: HistoryState;
  /** Primary selected node (the last one picked); `null` when nothing is selected. */
  selection: string | null;
  /** Every selected node; contains `selection`. */
  selected: string[];
  /** Component being edited in isolation, or `null` for the page. */
  componentId: string | null;
  tool: Tool;
  /** Vector asset open in the vector editor, or `null`. */
  vectorAssetId: string | null;
  /** Open extension drawer (see `editor/extensions.ts`), or `null`. */
  panel: string | null;
  activePageId: string;
  /** Selected frames (pages). Never non-empty together with `selected`. */
  frames: string[];
  /** One page at a time (websites), or every frame on one canvas. */
  canvasView: "page" | "all";
  /** Side panels hidden on wide screens. */
  hidden: { left: boolean; right: boolean };
  /** The side panel opened as a drawer on narrow screens. */
  drawer: "left" | "right" | null;
  /** Show the links between frames and let them be drawn. */
  prototype: boolean;
  /** The page the preview window started on, or null when it is closed. */
  presenting: string | null;
  shortcutsOpen: boolean;
  /** Columns drawn over the current frame. A view setting, not part of the project. */
  layoutGrid: boolean;
  /** Alt is held: show distances from the selection. */
  measuring: boolean;
  /** Device preset the frame tool places on a click. */
  device: string;
  viewport: Viewport;
  mode: EditorMode;
  saveState: SaveState;
  /** Why the last save failed, while `saveState` is "error". */
  saveProblem: Problem | null;
  dispatch(ops: Operation[], meta: { label: string; coalesceKey?: string }): CommitResult;
  undo(): void;
  redo(): void;
  select(id: string | null): void;
  toggleSelect(id: string): void;
  selectMany(ids: readonly string[]): void;
  editComponent(id: string | null): void;
  setTool(tool: Tool): void;
  /** Which library shape the "shape" tool draws. */
  shapeId: string;
  setShape(id: string): void;
  editVector(assetId: string | null): void;
  openPanel(id: string | null): void;
  selectFrames(ids: readonly string[]): void;
  setCanvasView(view: "page" | "all"): void;
  setDevice(id: string): void;
  /** Shows or hides a side panel: a drawer on narrow screens, a column on wide ones. */
  togglePanel(side: "left" | "right" | "both"): void;
  closeDrawer(): void;
  setPrototype(on: boolean): void;
  showShortcuts(open: boolean): void;
  toggleLayoutGrid(): void;
  setMeasuring(on: boolean): void;
  present(pageId: string | null): void;
  setViewport(v: Viewport): void;
  setMode(m: EditorMode): void;
  setActivePage(id: string): void;
  /** Write any pending change now. Resolves when the save settled. */
  flush(): Promise<void>;
}

export interface EditorStoreOptions {
  doc: RuneDocument;
  save: (doc: RuneDocument) => Promise<void>;
  autosaveMs?: number;
  now?: () => number;
  mode?: EditorMode;
}

export type EditorStore = StoreApi<EditorState> & { dispose(): void };

export function createEditorStore(options: EditorStoreOptions): EditorStore {
  const delay = options.autosaveMs ?? 400;
  const now = options.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let inflight: Promise<void> = Promise.resolve();

  const store = createStore<EditorState>((set, get) => {
    const writeNow = (): Promise<void> => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (!dirty) return inflight;
      dirty = false;
      set({ saveState: "saving" });
      const doc = get().doc;
      inflight = inflight
        .then(() => options.save(doc))
        .then(
          () => {
            if (!dirty) set({ saveState: "saved" });
          },
          (error: unknown) => {
            const problem = reportError(error, "Autosave");
            dirty = true;
            set({ saveProblem: problem, saveState: "error" });
          },
        );
      return inflight;
    };
    const schedule = () => {
      dirty = true;
      set({ saveState: "saving" });
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => void writeNow(), delay);
    };
    const pick = (ids: readonly string[]) => ({
      frames: [] as string[],
      selected: [...ids],
      selection: ids.at(-1) ?? null,
    });
    const reconcile = (doc: RuneDocument) => {
      const { selected, componentId, activePageId, vectorAssetId, frames } = get();
      const kept = selected.filter((id) => doc.nodes[id]);
      return {
        ...(kept.length === selected.length ? {} : pick(kept)),
        componentId: componentId && doc.components?.[componentId] ? componentId : null,
        vectorAssetId: vectorAssetId && doc.assets[vectorAssetId] ? vectorAssetId : null,
        frames: frames.filter((id) => doc.pages[id]),
        activePageId: doc.pages[activePageId] ? activePageId : (doc.pageOrder[0] ?? activePageId),
      };
    };

    return {
      doc: options.doc,
      history: createHistory(),
      selection: null,
      selected: [],
      componentId: null,
      tool: "select",
      vectorAssetId: null,
      panel: null,
      activePageId: options.doc.pageOrder[0] ?? "",
      frames: [],
      canvasView: options.doc.meta.kind === "website" ? "page" : "all",
      device: "phone",
      prototype: false,
      presenting: null,
      shortcutsOpen: false,
      layoutGrid: false,
      measuring: false,
      shapeId: "arrow",
      setShape: (shapeId) => set({ shapeId, tool: "shape" }),
      hidden: { left: false, right: false },
      drawer: null,
      viewport: "desktop",
      mode: options.mode ?? "guided",
      saveState: "saved",
      saveProblem: null,

      dispatch(ops, meta) {
        const result = commit(get().doc, ops, { actor: "user" });
        if (!result.ok) return result;
        if (result.patches.length === 0) return result;
        const history = record(get().history, {
          label: meta.label,
          actor: "user",
          patches: result.patches,
          inversePatches: result.inversePatches,
          at: now(),
          ...(meta.coalesceKey !== undefined && { coalesceKey: meta.coalesceKey }),
        });
        set({ doc: result.doc, history, ...reconcile(result.doc) });
        schedule();
        return result;
      },
      undo() {
        const r = undoHistory(get().history, get().doc);
        if (!r) return;
        set({ doc: r.doc, history: r.history, ...reconcile(r.doc) });
        schedule();
      },
      redo() {
        const r = redoHistory(get().history, get().doc);
        if (!r) return;
        set({ doc: r.doc, history: r.history, ...reconcile(r.doc) });
        schedule();
      },
      select: (id) => set(pick(id && get().doc.nodes[id] ? [id] : [])),
      toggleSelect: (id) => {
        const { selected, doc } = get();
        if (!doc.nodes[id]) return;
        set(pick(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]));
      },
      selectMany: (ids) => set(pick(ids.filter((id) => get().doc.nodes[id]))),
      editComponent: (id) =>
        set({
          componentId: id && get().doc.components?.[id] ? id : null,
          vectorAssetId: null,
          ...pick([]),
        }),
      setTool: (tool) => set({ tool }),
      editVector: (id) =>
        set({ vectorAssetId: id && get().doc.assets[id]?.kind === "vector" ? id : null }),
      openPanel: (panel) => set({ panel }),
      selectFrames: (ids) => {
        const frames = ids.filter((id) => get().doc.pages[id]);
        const last = frames.at(-1);
        set({
          ...pick([]),
          frames,
          componentId: null,
          vectorAssetId: null,
          ...(last && { activePageId: last }),
        });
      },
      setCanvasView: (canvasView) => set({ canvasView }),
      setDevice: (device) => set({ device }),
      togglePanel: (side) => {
        const { hidden, drawer } = get();
        if (globalThis.matchMedia?.(NARROW).matches) {
          const next = side === "both" ? "left" : side;
          return set({ drawer: drawer === next ? null : next });
        }
        if (side !== "both") return set({ hidden: { ...hidden, [side]: !hidden[side] } });
        const hide = !(hidden.left && hidden.right);
        set({ hidden: { left: hide, right: hide } });
      },
      closeDrawer: () => set({ drawer: null }),
      setPrototype: (prototype) => set({ prototype }),
      present: (presenting) => set({ presenting }),
      showShortcuts: (shortcutsOpen) => set({ shortcutsOpen }),
      toggleLayoutGrid: () => set((s) => ({ layoutGrid: !s.layoutGrid })),
      setMeasuring: (measuring) => set({ measuring }),
      setViewport: (viewport) => set({ viewport }),
      setMode: (mode) => set({ mode }),
      setActivePage: (id) => {
        if (get().doc.pages[id])
          set({ activePageId: id, componentId: null, vectorAssetId: null, ...pick([]) });
      },
      flush: writeNow,
    };
  });

  return Object.assign(store, {
    dispose() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  });
}

export const selectCanUndo = (s: EditorState) => canUndo(s.history);
export const selectCanRedo = (s: EditorState) => canRedo(s.history);

/** Flush pending autosave when the tab is hidden or closed. Returns an unbind function. */
export function bindPageLifecycle(store: EditorStore): () => void {
  const onHide = () => {
    if (document.visibilityState === "hidden") void store.getState().flush();
  };
  const onPageHide = () => void store.getState().flush();
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onPageHide);
  return () => {
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onPageHide);
  };
}
