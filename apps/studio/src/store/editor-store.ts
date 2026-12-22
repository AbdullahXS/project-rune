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
import { createStore, type StoreApi } from "zustand/vanilla";

export type Viewport = "desktop" | "tablet" | "mobile";
export type EditorMode = "guided" | "advanced";
export type SaveState = "saved" | "saving" | "error";

export const VIEWPORT_WIDTH: Record<Viewport, number> = { desktop: 1440, tablet: 834, mobile: 390 };

export interface EditorState {
  doc: RuneDocument;
  history: HistoryState;
  selection: string | null;
  activePageId: string;
  viewport: Viewport;
  mode: EditorMode;
  saveState: SaveState;
  dispatch(ops: Operation[], meta: { label: string; coalesceKey?: string }): CommitResult;
  undo(): void;
  redo(): void;
  select(id: string | null): void;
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
            console.error("Autosave failed", error);
            dirty = true;
            set({ saveState: "error" });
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
    const reconcile = (doc: RuneDocument) => {
      const { selection, activePageId } = get();
      return {
        selection: selection && doc.nodes[selection] ? selection : null,
        activePageId: doc.pages[activePageId] ? activePageId : (doc.pageOrder[0] ?? activePageId),
      };
    };

    return {
      doc: options.doc,
      history: createHistory(),
      selection: null,
      activePageId: options.doc.pageOrder[0] ?? "",
      viewport: "desktop",
      mode: options.mode ?? "guided",
      saveState: "saved",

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
      select: (id) => set({ selection: id && get().doc.nodes[id] ? id : null }),
      setViewport: (viewport) => set({ viewport }),
      setMode: (mode) => set({ mode }),
      setActivePage: (id) => {
        if (get().doc.pages[id]) set({ activePageId: id, selection: null });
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
