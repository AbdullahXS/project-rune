import { useEffect, useSyncExternalStore } from "react";
import { reportError } from "../engine/errors.ts";
import { type Template, templates } from "./templates.ts";

let known: readonly Template[] | null = null;
const listeners = new Set<() => void>();
const subscribe = (changed: () => void) => {
  listeners.add(changed);
  return () => listeners.delete(changed);
};

/** Reads the templates again and shows them everywhere. */
export async function refreshTemplates(): Promise<void> {
  known = await templates().catch((error) => {
    reportError(error, "templates");
    return known ?? [];
  });
  for (const changed of listeners) changed();
}

/** Own templates, newest first; null until they are read. */
export function useTemplates(): readonly Template[] | null {
  // Another window may have added one, so each opening reads again.
  useEffect(() => void refreshTemplates(), []);
  return useSyncExternalStore(subscribe, () => known);
}
