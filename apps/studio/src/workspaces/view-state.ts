/** What is open in the editor because of its workspace. View state: nothing here is saved. */
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { InsertTab } from "./setup.ts";

export type WorkspaceDialog = "photo" | "tile" | "speaker" | "library" | null;

export interface WorkspaceView {
  dialog: WorkspaceDialog;
  /** The Insert picker, and the tab it was asked to show. */
  insert: InsertTab | true | null;
  /** The design system drawer: colours, type and brand kits. */
  swatches: boolean;
  safe: boolean;
}

const closed: WorkspaceView = { dialog: null, insert: null, swatches: false, safe: false };
export const workspaceView = createStore<WorkspaceView>(() => closed);
export const resetWorkspaceView = () => workspaceView.setState(closed);
export const useWorkspaceView = <T>(pick: (view: WorkspaceView) => T): T =>
  useStore(workspaceView, pick);
