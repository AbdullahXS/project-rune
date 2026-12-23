/** Which design dialog is open. Opened from menus, closed by itself. */
import { createStore } from "zustand";

export type DesignDialog =
  { kind: "versions"; pageId: string } | { kind: "size"; pageId: string } | { kind: "new" } | null;

export const designDialog = createStore<{ open: DesignDialog }>(() => ({ open: null }));
export const openDesignDialog = (open: DesignDialog) => designDialog.setState({ open });
