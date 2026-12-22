import { applyPatches, type Patch } from "immer";
import type { Actor } from "./ops/core.ts";
import type { RuneDocument } from "./schema/document.ts";

export interface HistoryEntry {
  label: string;
  actor: Actor;
  patches: Patch[];
  inversePatches: Patch[];
  at: number;
  /** Consecutive entries with the same key inside the coalesce window merge into one undo step. */
  coalesceKey?: string;
}

export interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
  limit: number;
}

export const createHistory = (limit = 200): HistoryState => ({ past: [], future: [], limit });

export const canUndo = (h: HistoryState) => h.past.length > 0;
export const canRedo = (h: HistoryState) => h.future.length > 0;

/** Record a committed transaction. Clears the redo stack. */
export function record(h: HistoryState, entry: HistoryEntry, coalesceWindowMs = 800): HistoryState {
  if (entry.patches.length === 0) return h;
  const last = h.past.at(-1);
  if (
    last &&
    entry.coalesceKey !== undefined &&
    last.coalesceKey === entry.coalesceKey &&
    entry.at - last.at <= coalesceWindowMs
  ) {
    const merged: HistoryEntry = {
      ...last,
      patches: [...last.patches, ...entry.patches],
      inversePatches: [...entry.inversePatches, ...last.inversePatches],
      at: entry.at,
    };
    return { ...h, past: [...h.past.slice(0, -1), merged], future: [] };
  }
  const past = [...h.past, entry];
  if (past.length > h.limit) past.splice(0, past.length - h.limit);
  return { ...h, past, future: [] };
}

export function undo(
  h: HistoryState,
  doc: RuneDocument,
): { history: HistoryState; doc: RuneDocument; entry: HistoryEntry } | null {
  const entry = h.past.at(-1);
  if (!entry) return null;
  return {
    doc: applyPatches(doc, entry.inversePatches),
    history: { ...h, past: h.past.slice(0, -1), future: [...h.future, entry] },
    entry,
  };
}

export function redo(
  h: HistoryState,
  doc: RuneDocument,
): { history: HistoryState; doc: RuneDocument; entry: HistoryEntry } | null {
  const entry = h.future.at(-1);
  if (!entry) return null;
  return {
    doc: applyPatches(doc, entry.patches),
    history: { ...h, past: [...h.past, entry], future: h.future.slice(0, -1) },
    entry,
  };
}
