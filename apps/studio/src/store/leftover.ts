/**
 * Work that was not stored yet when the page closed. The browser may stop a page before its last
 * write is done; this storage writes at once, so the change is there when the project opens again.
 */
import { loadDocument, type RuneDocument } from "@rune/document";
import { createStore } from "zustand/vanilla";
import { type ProjectSummary, sameCopy } from "../platform/types.ts";
import { referencedHashes } from "../platform/web-blobs.ts";

const KEY = "rune.leftover.";
const key = (id: string) => `${KEY}${id}`;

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

/** What the browser refused to keep: it is here as long as the page lives. */
const held = new Map<string, Leftover>();
/** The projects of which work is kept nowhere else than in this page. */
export const unkept = createStore<readonly { id: string; name: string }[]>(() => []);
const askBeforeClosing = (e: BeforeUnloadEvent) => e.preventDefault();

function holdHere(id: string, left: Leftover | null) {
  if (left) held.set(id, left);
  else if (!held.delete(id)) return;
  unkept.setState(
    [...held.values()].map(({ doc }) => ({ id: doc.id, name: doc.meta.name })),
    true,
  );
  if (held.size > 0) window.addEventListener("beforeunload", askBeforeClosing);
  else window.removeEventListener("beforeunload", askBeforeClosing);
}

/** For an editor that is gone. False when the browser refused: then this page holds it. */
export function keepUnsaved(doc: RuneDocument, known: Known = {}, now = new Date()): boolean {
  const kept = putAside(doc, known, now);
  holdHere(doc.id, kept ? null : { at: now.toISOString(), ...known, doc });
  return kept;
}

export function dropLeftover(id: string): void {
  holdHere(id, null);
  try {
    localStorage.removeItem(key(id));
  } catch {
    // Without this storage there is nothing to drop.
  }
}

export function readLeftover(id: string): Leftover | null {
  const here = held.get(id);
  if (here) return here;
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

/** The files that work beside the stored projects needs: what is above, and the clipboard. */
export function namedOnDevice(): Map<string, string> {
  const out = new Map<string, string>();
  const name = (value: unknown, who: string) => {
    const found = new Set<string>();
    referencedHashes(value, found);
    for (const sha of found) out.set(sha, who);
  };
  for (const { doc } of held.values()) name(doc, "changes not saved yet");
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const stored = localStorage.key(i) ?? "";
      const aside = stored.startsWith(KEY);
      if (stored !== "rune.clipboard" && !aside) continue;
      name(localStorage.getItem(stored), aside ? "changes not saved yet" : "the clipboard");
    }
  } catch {
    // No such storage: nothing is held there.
  }
  return out;
}
