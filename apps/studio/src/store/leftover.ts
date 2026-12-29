/**
 * Work that was not stored yet when the page closed. The browser may stop a page before its last
 * write is done; this storage writes at once, so the change is there when the project opens again.
 */
import { loadDocument, type RuneDocument } from "@rune/document";
import { type ProjectSummary, sameCopy } from "../platform/types.ts";

const key = (id: string) => `rune.leftover.${id}`;

export interface Leftover {
  /** When it was put aside, as an ISO time. */
  at: string;
  doc: RuneDocument;
  /** Which copy of the project it changed (`ProjectSummary.copy`). */
  copy?: string;
  /** The editor it comes from, and when the project was stored that this editor knew. */
  by?: string;
  seenAt?: string;
}

export type Known = Pick<Leftover, "copy" | "by" | "seenAt">;

/** Whether it may take the place of what is stored: nobody else has written since. */
export const fitsOver = (left: Leftover, stored: ProjectSummary | undefined): boolean =>
  sameCopy(stored, left.copy) &&
  left.at >= (stored?.updatedAt ?? "") &&
  (left.by === undefined ||
    !stored ||
    stored.by === left.by ||
    (left.by !== "" && stored.updatedAt === left.seenAt));

/** False when it does not fit or the browser refuses. */
export function putAside(doc: RuneDocument, known: Known = {}, now = new Date()): boolean {
  try {
    localStorage.setItem(key(doc.id), JSON.stringify({ at: now.toISOString(), ...known, doc }));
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
    const { at, copy, by, seenAt } = raw;
    return {
      at,
      doc: loaded.doc,
      ...(copy && { copy }),
      ...(by !== undefined && { by }),
      ...(seenAt && { seenAt }),
    };
  } catch {
    return null;
  }
}
