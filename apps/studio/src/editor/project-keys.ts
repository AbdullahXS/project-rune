/** Ctrl+S, Ctrl+Shift+S and Ctrl+F, wherever the person is in the editor. */
import { createStore } from "zustand/vanilla";
import { exportProject } from "../features/project-files.ts";
import type { EditorStore } from "../store/editor-store.ts";

/** What went wrong with the last copy, in words. The toolbar shows it. */
export const copyProblem = createStore<{ text: string | null }>(() => ({ text: null }));

/** Saves a `.rune` copy as a file. */
export async function saveCopy(store: EditorStore): Promise<void> {
  copyProblem.setState({ text: null });
  try {
    await store.getState().flush();
    const { missing } = await exportProject(store.getState().doc);
    if (missing > 0) {
      copyProblem.setState({
        text: `Exported, but ${missing} image or font file(s) are not stored on this device.`,
      });
    }
  } catch (error) {
    copyProblem.setState({ text: error instanceof Error ? error.message : "Export failed." });
  }
}

/** A field that is being typed in hands over its value when it is left. */
function settleField(target: EventTarget | null) {
  const field = target as HTMLElement | null;
  if (field?.tagName !== "INPUT" && field?.tagName !== "TEXTAREA") return;
  field.blur();
  field.focus();
}

/** True when the key was one of these. */
export function handleProjectKey(store: EditorStore, e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const key = e.key.toLowerCase();
  if (key === "f" && !e.shiftKey) {
    // The photo editor covers the panels.
    if (store.getState().photoAssetId) return false;
    store.getState().openPanel("replace");
  } else if (key === "s") {
    if (!e.repeat) {
      settleField(e.target);
      if (e.shiftKey) void saveCopy(store);
      else void store.getState().flush();
    }
  } else return false;
  // The browser would save or search the page of the app itself.
  e.preventDefault();
  return true;
}
