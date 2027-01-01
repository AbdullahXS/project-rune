import {
  type CommitResult,
  canRedo,
  canUndo,
  commit,
  createHistory,
  type HistoryEntry,
  type HistoryState,
  historyAfter,
  inLanguage,
  type Operation,
  type Role,
  type RuneDocument,
  record,
  redo as redoHistory,
  speakIn,
  undo as undoHistory,
  validateDocument,
} from "@rune/document";
import type { Problem } from "@rune/engine/errors";
import { createStore, type StoreApi } from "zustand/vanilla";
import { countLines } from "../editor/inspector/line-count.ts";
import { reportError } from "../engine/errors.ts";
import { currentGesture } from "./gesture.ts";
import { dropLeftover, type Known, putAside } from "./leftover.ts";

export type Viewport = "desktop" | "tablet" | "mobile";
export type EditorMode = "guided" | "advanced";
export type SaveState = "saved" | "saving" | "error";
export type Tool =
  | "select"
  | "hand"
  | "scale"
  | "zoom"
  | "eyedropper"
  | "text"
  | "frame"
  | "rectangle"
  | "ellipse"
  | "shape"
  | "line"
  | "arrow"
  | "polygon"
  | "star"
  | "pencil"
  | "section"
  | "image"
  | "button"
  | "divider";

/** Below this the side panels are drawers. Matches ui/styles.css. */
export const NARROW = "(max-width: 899px)";

export const VIEWPORT_WIDTH: Record<Viewport, number> = { desktop: 1440, tablet: 834, mobile: 390 };

/** How wide a page is shown for a screen: the usual width, or one where its own changes apply. */
export function viewportWidth(
  { settings }: Pick<RuneDocument, "settings">,
  viewport: Viewport,
): number {
  const { tablet, mobile } = settings.breakpoints;
  if (viewport === "mobile") return Math.min(VIEWPORT_WIDTH.mobile, mobile);
  if (viewport === "tablet") return Math.max(mobile + 1, Math.min(VIEWPORT_WIDTH.tablet, tablet));
  return VIEWPORT_WIDTH.desktop;
}

export interface EditorState {
  doc: RuneDocument;
  history: HistoryState;
  /** Primary selected node (the last one picked); `null` when nothing is selected. */
  selection: string | null;
  /** Every selected node; contains `selection`. */
  selected: string[];
  /** Component being edited in isolation, or `null` for the page. */
  componentId: string | null;
  /** Composition open in the composition workspace, or `null` for the canvas. */
  compositionId: string | null;
  tool: Tool;
  /** The tool stays armed after it was used (double-click on it). */
  toolLocked: boolean;
  /** Vector asset open in the vector editor, or `null`. */
  vectorAssetId: string | null;
  /** Picture open in the photo editor, or `null`. */
  photoAssetId: string | null;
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
  /** Of this person in the organisation of the project. Absent: the project is their own. */
  role: Role | undefined;
  /** Why the last change was refused by a rule on an element. */
  refusal: string | null;
  clearRefusal(): void;
  /** The language the design is shown in and written in; null for its own. A view setting. */
  lang: string | null;
  setLang(lang: string | null): void;
  /** Alt is held: show distances from the selection. */
  measuring: boolean;
  /** Device preset the frame tool places on a click. */
  device: string;
  viewport: Viewport;
  mode: EditorMode;
  saveState: SaveState;
  /** Why the last save failed, while `saveState` is "error". */
  saveProblem: Problem | null;
  dispatch(
    ops: Operation[],
    /** `actor: "ai"` for a proposal the person accepted: locked elements then refuse it. */
    meta: {
      label: string;
      coalesceKey?: string;
      actor?: "ai";
      /** The words are the design's own, whichever language is shown. */
      own?: boolean;
    },
  ): CommitResult;
  undo(): void;
  redo(): void;
  select(id: string | null): void;
  toggleSelect(id: string): void;
  selectMany(ids: readonly string[]): void;
  editComponent(id: string | null): void;
  setTool(tool: Tool, locked?: boolean): void;
  openComposition(id: string | null): void;
  /** Which library shape the "shape" tool draws. */
  shapeId: string;
  setShape(id: string): void;
  editVector(assetId: string | null): void;
  editPhoto(assetId: string | null): void;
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
  /**
   * Changes of others come in: `make` gets what is open and returns what takes its place, or null.
   * Steps that touch what they changed can no longer be undone. False when nothing was stored.
   */
  takeIn(
    make: (mine: RuneDocument) => RuneDocument | null,
    store: (doc: RuneDocument) => Promise<boolean>,
  ): Promise<boolean>;
  /** Write any pending change now. Resolves when the save settled. */
  flush(): Promise<void>;
}

export interface EditorStoreOptions {
  doc: RuneDocument;
  save: (doc: RuneDocument) => Promise<void>;
  autosaveMs?: number;
  now?: () => number;
  role?: Role | undefined;
  mode?: EditorMode;
}

export type EditorStore = StoreApi<EditorState> & { dispose(): void };

/** The design as it is shown: in the chosen language. */
export const shownDoc = ({ doc, lang }: Pick<EditorState, "doc" | "lang">): RuneDocument =>
  inLanguage(doc, lang);

/** After a save that failed. Another program may hold the file for a moment, or the disk is full. */
const FIRST_WAIT = 5_000;
const LONGEST_PAUSE = 60_000;

export function createEditorStore(options: EditorStoreOptions): EditorStore {
  const delay = options.autosaveMs ?? 400;
  const now = options.now ?? Date.now;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let disposed = false;
  let wait = FIRST_WAIT;
  let inflight: Promise<void> = Promise.resolve();
  /** Others have worked in this document: an undo may meet something of theirs that needs it. */
  let shared = false;

  const store = createStore<EditorState>((set, get) => {
    /** `again`: by itself after one that failed, of which nothing is said. */
    const writeNow = (again = false): Promise<void> => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      if (!dirty) return inflight;
      dirty = false;
      if (!again) set({ saveState: "saving" });
      const doc = get().doc;
      inflight = inflight
        .then(() => options.save(doc))
        .then(
          () => {
            wait = FIRST_WAIT;
            if (!dirty) set({ saveState: "saved" });
          },
          (error: unknown) => {
            const problem = reportError(error, "Autosave");
            // A change made meanwhile is stored soon anyway.
            if (!dirty && !disposed) {
              timer = setTimeout(() => void writeNow(true), wait);
              wait = Math.min(wait * 2, LONGEST_PAUSE);
            }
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
      const { compositionId, photoAssetId } = get();
      const kept = selected.filter((id) => doc.nodes[id]);
      return {
        ...(kept.length === selected.length ? {} : pick(kept)),
        componentId: componentId && doc.components?.[componentId] ? componentId : null,
        vectorAssetId: vectorAssetId && doc.assets[vectorAssetId] ? vectorAssetId : null,
        photoAssetId: photoAssetId && doc.assets[photoAssetId] ? photoAssetId : null,
        compositionId: compositionId && doc.compositions?.[compositionId] ? compositionId : null,
        frames: frames.filter((id) => doc.pages[id]),
        lang: doc.languages?.list.some((l) => l.lang === get().lang) ? get().lang : null,
        activePageId: doc.pages[activePageId] ? activePageId : (doc.pageOrder[0] ?? activePageId),
      };
    };

    return {
      doc: options.doc,
      history: createHistory(),
      selection: null,
      selected: [],
      componentId: null,
      compositionId: null,
      tool: "select",
      toolLocked: false,
      vectorAssetId: null,
      photoAssetId: null,
      panel: null,
      activePageId: options.doc.pageOrder[0] ?? "",
      frames: [],
      lang: null,
      setLang: (lang) => set({ lang: lang === get().doc.meta.lang ? null : lang }),
      canvasView: options.doc.meta.kind === "website" ? "page" : "all",
      device: "phone",
      prototype: false,
      presenting: null,
      shortcutsOpen: false,
      layoutGrid: false,
      role: options.role,
      refusal: null,
      clearRefusal: () => set({ refusal: null }),
      measuring: false,
      shapeId: "arrow",
      setShape: (shapeId) => set({ shapeId, tool: "shape", toolLocked: false }),
      hidden: { left: false, right: false },
      drawer: null,
      viewport: "desktop",
      mode: options.mode ?? "guided",
      saveState: "saved",
      saveProblem: null,

      dispatch(ops, meta) {
        const gesture = meta.coalesceKey === undefined ? null : currentGesture();
        // Escape took this drag back; what is left of it changes nothing.
        const actor = meta.actor ?? "user";
        const { doc, role, lang } = get();
        const said = lang && !meta.own ? speakIn(doc, lang, ops) : ops;
        const result = commit(doc, gesture?.cancelled ? [] : said, { actor, countLines, role });
        if (!result.ok) {
          if (result.error.code === "RULE") set({ refusal: result.error.message });
          return result;
        }
        if (get().refusal) set({ refusal: null });
        if (result.patches.length === 0) return result;
        const key = gesture ? `${meta.coalesceKey}#${gesture.id}` : meta.coalesceKey;
        const entry: HistoryEntry = {
          label: meta.label,
          actor,
          patches: result.patches,
          inversePatches: result.inversePatches,
          at: now(),
          ...(key !== undefined && { coalesceKey: key }),
        };
        const history = record(
          get().history,
          entry,
          gesture ? Number.POSITIVE_INFINITY : undefined,
        );
        set({ doc: result.doc, history, ...reconcile(result.doc) });
        schedule();
        if (gesture) {
          gesture.undo = () => {
            const { history: h, doc } = get();
            const last = h.past.at(-1);
            const back = last?.coalesceKey === key ? undoHistory(h, doc) : null;
            if (!back) return;
            const next = { ...back.history, future: [] };
            set({ doc: back.doc, history: next, ...reconcile(back.doc) });
            schedule();
          };
        }
        return result;
      },
      undo() {
        const r = undoHistory(get().history, get().doc);
        if (!r) return;
        if (shared && !validateDocument(r.doc).ok) return set({ refusal: IN_USE });
        set({ doc: r.doc, history: r.history, ...reconcile(r.doc) });
        schedule();
      },
      redo() {
        const r = redoHistory(get().history, get().doc);
        if (!r) return;
        if (shared && !validateDocument(r.doc).ok) return set({ refusal: IN_USE });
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
          compositionId: null,
          vectorAssetId: null,
          ...pick([]),
        }),
      setTool: (tool, toolLocked = false) => set({ tool, toolLocked }),
      openComposition: (id) =>
        set({
          compositionId: id && get().doc.compositions?.[id] ? id : null,
          componentId: null,
          vectorAssetId: null,
          drawer: null,
          ...pick([]),
        }),
      editVector: (id) =>
        // On a small screen the panel it was opened from would lie over the drawing.
        set({
          vectorAssetId: id && get().doc.assets[id]?.kind === "vector" ? id : null,
          ...(id && { drawer: null }),
        }),
      editPhoto: (id) => {
        const asset = id ? get().doc.assets[id] : undefined;
        const still = asset?.kind === "image" && asset.storage.mime !== "image/gif";
        set({ photoAssetId: still ? id : null });
      },
      openPanel: (panel) => set({ panel }),
      selectFrames: (ids) => {
        const frames = ids.filter((id) => get().doc.pages[id]);
        const last = frames.at(-1);
        set({
          ...pick([]),
          frames,
          componentId: null,
          compositionId: null,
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
          set({
            activePageId: id,
            componentId: null,
            compositionId: null,
            vectorAssetId: null,
            ...pick([]),
          });
      },
      async takeIn(make, store) {
        await writeNow();
        // From here to `set` nothing waits, so no change can fall in between.
        const mine = get().doc;
        const doc = make(mine);
        if (!doc) return false;
        shared = true;
        set({ doc, history: historyAfter(get().history, mine, doc), ...reconcile(doc) });
        let stored = false;
        inflight = inflight.then(async () => {
          try {
            stored = await store(doc);
          } catch (error) {
            dirty = true;
            set({ saveProblem: reportError(error, "Autosave"), saveState: "error" });
          }
        });
        await inflight;
        return stored;
      },
      flush: () => writeNow(),
    };
  });

  return Object.assign(store, {
    dispose() {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    },
  });
}

const IN_USE = "Somebody else uses this by now, so the step stays as it is.";

export const selectCanUndo = (s: EditorState) => canUndo(s.history);
export const selectCanRedo = (s: EditorState) => canRedo(s.history);

/** Lets the app's window ask whether it may close. Returns an unbind function. */
export type BeforeClose = (ready: () => Promise<boolean>) => () => void;

/** The window may not hang on a write that never ends. */
const LONGEST_WAIT = 5000;

/**
 * Stores pending changes when the tab is hidden or closed. What cannot be stored in time is put
 * aside for the next opening, and only when that fails too does the browser ask before closing.
 * `copy`: which copy of the project the editor opened.
 */
export function bindPageLifecycle(
  store: EditorStore,
  beforeClose?: BeforeClose,
  known?: () => Known,
): () => void {
  let aside = false;
  const keep = (): boolean => {
    const { saveState, doc } = store.getState();
    if (saveState === "saved") return true;
    const kept = putAside(doc, known?.());
    aside ||= kept;
    return kept;
  };
  const onHide = () => {
    if (document.visibilityState === "hidden") void store.getState().flush();
  };
  const onPageHide = () => {
    keep();
    void store.getState().flush();
  };
  const onLeave = (e: BeforeUnloadEvent) => {
    if (!keep()) e.preventDefault();
  };
  // The page lived on and the change is stored properly.
  const unsubscribe = store.subscribe((s) => {
    if (!aside || s.saveState !== "saved") return;
    aside = false;
    dropLeftover(s.doc.id);
  });
  const release = beforeClose?.(async () => {
    const waited = new Promise<void>((done) => setTimeout(done, LONGEST_WAIT));
    await Promise.race([store.getState().flush(), waited]);
    return keep();
  });
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("beforeunload", onLeave);
  return () => {
    unsubscribe();
    release?.();
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", onPageHide);
    window.removeEventListener("beforeunload", onLeave);
  };
}
