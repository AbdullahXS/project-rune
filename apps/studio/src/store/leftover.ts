/**
 * Work that was not stored yet when the page closed. The browser may stop a page before its last
 * write is done; this storage writes at once, so the change is there when the project opens again.
 */
import { loadDocument, type RuneDocument } from "@rune/document";

const key = (id: string) => `rune.leftover.${id}`;

export interface Leftover {
  /** When it was put aside, as an ISO time. */
  at: string;
  doc: RuneDocument;
  /** Which copy of the project it changed (`ProjectSummary.copy`). */
  copy?: string;
}

/** False when it does not fit or the browser refuses. */
export function putAside(doc: RuneDocument, copy?: string, now = new Date()): boolean {
  try {
    localStorage.setItem(key(doc.id), JSON.stringify({ at: now.toISOString(), copy, doc }));
    return true;
  } catch {
    return false;
  }
}

export function dropLeftover(id: string): void {
  try {
    localStorage.removeItem(key(id));
  } catch {
    // Without this storage there is nothing to drop.
  }
}

export function readLeftover(id: string): Leftover | null {
  try {
    const raw = JSON.parse(localStorage.getItem(key(id)) ?? "null") as Partial<Leftover> | null;
    if (typeof raw?.at !== "string") return null;
    const loaded = loadDocument(raw.doc);
    if (!loaded.ok || loaded.doc.id !== id) return null;
    return { at: raw.at, doc: loaded.doc, ...(raw.copy && { copy: raw.copy }) };
  } catch {
    return null;
  }
}
