/** The monitor of the open editor, shared by the top bar badge (which owns it) and the panel. */

import { useEffect } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { EditorStore } from "../../store/editor-store.ts";
import type { Monitor } from "./monitor.ts";

const current = createStore<{ monitor: Monitor | null }>(() => ({ monitor: null }));

export const useMonitor = () => useStore(current, (s) => s.monitor);

/** Loads the checks after the editor is up and keeps them running while the caller is mounted. */
export function useMonitorOwner(editor: EditorStore): Monitor | null {
  useEffect(() => {
    let cancelled = false;
    let monitor: Monitor | null = null;
    void import("./monitor.ts").then(({ createMonitor }) => {
      if (cancelled) return;
      monitor = createMonitor(editor);
      current.setState({ monitor });
    });
    return () => {
      cancelled = true;
      monitor?.dispose();
      current.setState({ monitor: null });
    };
  }, [editor]);
  return useMonitor();
}
