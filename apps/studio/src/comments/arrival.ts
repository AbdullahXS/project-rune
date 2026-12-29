/** Whoever follows a link lands at the place it is about, once the editor is there. */
import type { EditorStore } from "../store/editor-store.ts";
import { goTo, type Place } from "./place.ts";
import { showThread } from "./talk.ts";

export interface Arrival extends Place {
  /** On this device. */
  projectId: string;
  threadId: string | null;
}

let waiting: Arrival | null = null;

export function arriveAt(arrival: Arrival): void {
  waiting = arrival;
}

export function arrive(store: EditorStore): void {
  const to = waiting;
  waiting = null;
  if (!to || to.projectId !== store.getState().doc.id) return;
  goTo(store, to);
  if (to.threadId) showThread(store, to.threadId);
}
