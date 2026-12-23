import { type Composition, commit, type Operation } from "@rune/document";
import type { EditorStore } from "../store/editor-store.ts";
import { withScenes } from "./scene/bind.ts";
import { createViewStore, type ViewStore } from "./view-store.ts";

/**
 * One open composition: the project store and what is being looked at. Every change to the project
 * goes through `run` (one step) or a drag from `begin`, which shows a draft and writes once.
 */
export interface Session {
  editor: EditorStore;
  view: ViewStore;
  comp(): Composition;
  /** Dispatches one undo step. Returns why it was refused, or null. */
  run(ops: Operation[], label: string, coalesceKey?: string): string | null;
  begin(label: string): Drag;
  /** Writes a drag that is still open, as when the page is closed. */
  settle(): void;
}

export interface Drag {
  /** The operations from where the drag started to where it is now. */
  update(ops: Operation[]): void;
  commit(): string | null;
  cancel(): void;
}

export function createSession(editor: EditorStore, compositionId: string): Session {
  const view = createViewStore(compositionId);
  let open: Drag | null = null;
  const comp = () => {
    const { doc } = editor.getState();
    return withScenes(doc, doc.compositions?.[compositionId] as Composition);
  };
  const run: Session["run"] = (ops, label, coalesceKey) => {
    if (ops.length === 0) return null;
    const result = editor.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    const refused = result.ok ? null : result.error.message;
    view.getState().set({ notice: refused });
    return refused;
  };
  return {
    editor,
    view,
    comp,
    run,
    begin(label) {
      open?.commit();
      let ops: Operation[] = [];
      let done = false;
      // Undo or redo under an open drag gives it up, so that one clean step remains.
      const off = editor.subscribe(({ history: now }, { history: was }) => {
        const undone = now.future.length > was.future.length;
        const redone = was.future.length > 0 && now.past.at(-1) === was.future.at(-1);
        if (undone || redone) drag.cancel();
      });
      const end = () => {
        done = true;
        off();
        if (open === drag) open = null;
        view.getState().set({ draft: null });
      };
      const drag: Drag = {
        update(next) {
          if (done) return;
          const shown = next.length ? commit(editor.getState().doc, next, { actor: "user" }) : null;
          // A step that would be refused keeps the last good one.
          if (shown && !shown.ok) return;
          ops = next;
          view.getState().set({ draft: shown?.doc ?? null });
        },
        commit() {
          if (done) return null;
          end();
          return run(ops, label);
        },
        cancel() {
          if (!done) end();
        },
      };
      open = drag;
      return drag;
    },
    settle() {
      open?.commit();
    },
  };
}
