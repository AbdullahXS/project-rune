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

/** Both only set values, and at the same places in the same order: then the later one says it all. */
const samePlaces = (a: readonly Patch[], b: readonly Patch[]): boolean =>
  a.length === b.length &&
  a.every((one, i) => {
    const two = b[i] as Patch;
    return (
      one.op === "replace" &&
      two.op === "replace" &&
      one.path.length === two.path.length &&
      one.path.every((part, k) => part === two.path[k])
    );
  });

/** `first`, then `second`, without what `second` sets anew. A long drag stays as short as a jump. */
function join(first: readonly Patch[], second: readonly Patch[]): Patch[] {
  const from = first.length - second.length;
  const again = from >= 0 && samePlaces(first.slice(from), second);
  return [...(again ? first.slice(0, from) : first), ...second];
}

/** The same for going back: what `earlier` sets anew at its start is left out of `later`. */
function joinBack(later: readonly Patch[], earlier: readonly Patch[]): Patch[] {
  return samePlaces(later, earlier.slice(0, later.length)) ? [...earlier] : [...later, ...earlier];
}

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
      patches: join(last.patches, entry.patches),
      inversePatches: joinBack(entry.inversePatches, last.inversePatches),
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
