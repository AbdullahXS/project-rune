/** Shortcuts that a person chose in place of the usual ones. Kept on this device. */
import { createStore, useStore } from "zustand";
import type { Tool } from "../store/editor-store.ts";
import { TOOLS } from "./canvas/tools.ts";

/** What can have other keys: tools and commands. Undo, copying, saving and zooming stay. */
export type KeyCommand =
  | `tool-${Tool}`
  | "duplicate"
  | "group"
  | "ungroup"
  | "autoLayout"
  | "flipX"
  | "flipY"
  | "z-front"
  | "z-back"
  | "z-forward"
  | "z-backward"
  | "toggleHidden"
  | "toggleLocked"
  | "copyStyle"
  | "pasteStyle"
  | "pasteInPlace"
  | "layoutGrid";

export interface KeyInfo {
  id: KeyCommand;
  label: string;
  /** Its usual keys, as they are written. */
  usual: string;
}

export const TOOL_KEYS: readonly KeyInfo[] = TOOLS.map((t) => ({
  id: `tool-${t.id}`,
  label: t.label,
  usual: t.key,
}));
export const EDIT_KEYS: readonly KeyInfo[] = [
  { id: "duplicate", label: "Duplicate, again", usual: "Ctrl+D" },
  { id: "group", label: "Group", usual: "Ctrl+G" },
  { id: "ungroup", label: "Ungroup", usual: "Ctrl+Shift+G" },
  { id: "autoLayout", label: "Auto layout", usual: "Shift+A" },
  { id: "flipX", label: "Flip horizontally", usual: "Shift+H" },
  { id: "flipY", label: "Flip vertically", usual: "Shift+V" },
  { id: "z-front", label: "To front", usual: "]" },
  { id: "z-back", label: "To back", usual: "[" },
  { id: "z-forward", label: "Forward", usual: "Ctrl+]" },
  { id: "z-backward", label: "Backward", usual: "Ctrl+[" },
  { id: "toggleHidden", label: "Hide", usual: "Ctrl+Shift+H" },
  { id: "toggleLocked", label: "Lock", usual: "Ctrl+Shift+L" },
  { id: "pasteInPlace", label: "Paste in place", usual: "Ctrl+Shift+V" },
  { id: "copyStyle", label: "Copy style", usual: "Ctrl+Alt+C" },
  { id: "pasteStyle", label: "Paste style", usual: "Ctrl+Alt+V" },
  { id: "layoutGrid", label: "Layout grid", usual: "Shift+G" },
];
const ALL: readonly KeyInfo[] = [...TOOL_KEYS, ...EDIT_KEYS];
const BY_ID = new Map<string, KeyInfo>(ALL.map((k) => [k.id, k]));
const BY_USUAL = new Map(ALL.map((k) => [k.usual, k]));

/** Keys with one meaning everywhere, and what it is. */
const FIXED: Record<string, string> = {
  "Ctrl+S": "Save",
  "Ctrl+Shift+S": "Save a .rune copy",
  "Ctrl+F": "Find and replace",
  "Ctrl+K": "Commands",
  "Ctrl+/": "Commands",
  "Ctrl+Z": "Undo",
  "Ctrl+Shift+Z": "Redo",
  "Ctrl+Y": "Redo",
  "Ctrl+C": "Copy",
  "Ctrl+X": "Cut",
  "Ctrl+V": "Paste",
  "Ctrl+A": "Select all",
  "Ctrl+0": "Zoom to fit",
  "Ctrl+1": "Zoom to 100%",
  "Ctrl+=": "Zoom in",
  "Ctrl+-": "Zoom out",
  "Ctrl+\\": "Side panels",
  "Shift+1": "All frames",
  "Shift+2": "Selected frame",
  N: "Next frame",
  "Shift+N": "Previous frame",
  P: "Pen",
  "?": "Shortcuts",
  "Shift+?": "Shortcuts",
};
/** The browser or the system takes these before the page hears of them. */
const TAKEN = /^(Ctrl\+(Shift\+)?[NTWQRJ]|Ctrl\+[LPOUH]|Ctrl\+Shift\+[ICMBP]|F\d+|Alt\+.*)$/;

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"> & {
  code?: string;
};

/** The keys of a press as they are written, or null while only Shift and the like are held. */
export function comboOf(e: KeyLike): string | null {
  // With Shift a digit types another sign, and with Alt a letter does on a Mac.
  const digit = e.shiftKey ? /^Digit(\d)$/.exec(e.code ?? "")?.[1] : undefined;
  const letter = e.altKey ? /^Key(.)$/.exec(e.code ?? "")?.[1] : undefined;
  const typed = e.key.length === 1 ? e.key.toUpperCase() : /^F\d+$/.test(e.key) ? e.key : null;
  const key = digit ?? letter ?? typed;
  if (!key || key === " ") return null;
  const command = e.ctrlKey || e.metaKey ? "Ctrl+" : "";
  return `${command}${e.altKey ? "Alt+" : ""}${e.shiftKey ? "Shift+" : ""}${key}`;
}

export type OwnKeys = Readonly<Partial<Record<KeyCommand, string>>>;
const STORED = "rune.keys";
const COMBO = /^(Ctrl\+)?(Alt\+)?(Shift\+)?[^\s+a-z]$/;

/** Stored text is untrusted: unknown commands, taken keys and doubles are left out. */
export function readKeys(text: string | null): OwnKeys {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? "{}");
  } catch {}
  if (typeof raw !== "object" || raw === null) return {};
  const out: Partial<Record<KeyCommand, string>> = {};
  const seen = new Set<string>();
  for (const [id, keys] of Object.entries(raw)) {
    const info = BY_ID.get(id);
    if (!info || typeof keys !== "string" || keys === info.usual) continue;
    if (keys !== "" && (!COMBO.test(keys) || refusedKeys(keys) || seen.has(keys))) continue;
    seen.add(keys);
    out[info.id] = keys;
  }
  return out;
}

const stored = () => {
  try {
    return localStorage.getItem(STORED);
  } catch {
    return null;
  }
};
export const ownKeys = createStore<{ keys: OwnKeys }>(() => ({ keys: readKeys(stored()) }));
ownKeys.subscribe(({ keys }) => {
  try {
    localStorage.setItem(STORED, JSON.stringify(keys));
  } catch {
    // The choice still holds until the window closes.
  }
});
export const useOwnKeys = (): OwnKeys => useStore(ownKeys, (s) => s.keys);

/** The keys of a command now; empty when it has none. */
export const keysOf = (id: KeyCommand, own: OwnKeys = ownKeys.getState().keys): string =>
  own[id] ?? BY_ID.get(id)?.usual ?? "";

/** For places that name the usual keys: what they are now. */
export function keysNow(usual: string): string {
  const info = BY_USUAL.get(usual);
  return info ? keysOf(info.id) : usual;
}

/** Why these keys cannot be chosen, or null. */
export function refusedKeys(keys: string): string | null {
  const fixed = FIXED[keys];
  if (fixed) return `These are the keys for “${fixed}”.`;
  return TAKEN.test(keys) ? "The browser uses these keys itself." : null;
}

/** The command that has these keys now, other than `except`. */
export const commandWith = (keys: string, except?: KeyCommand): KeyInfo | undefined =>
  keys ? ALL.find((k) => k.id !== except && keysOf(k.id) === keys) : undefined;

/** Gives a command other keys; empty for none. Whatever had them goes without. */
export function chooseKeys(id: KeyCommand, keys: string): void {
  const other = commandWith(keys, id);
  const next: Partial<Record<KeyCommand, string>> = { ...ownKeys.getState().keys, [id]: keys };
  if (other) next[other.id] = "";
  if (keys === BY_ID.get(id)?.usual) delete next[id];
  ownKeys.setState({ keys: next });
}

/**
 * What a press means after a person's own choices: a command, `null` when its keys were moved
 * elsewhere, or `undefined` when nothing was changed about it.
 */
export function ownMeaning(e: KeyLike): KeyCommand | null | undefined {
  const { keys } = ownKeys.getState();
  if (Object.keys(keys).length === 0) return undefined;
  const combo = comboOf(e);
  if (!combo) return undefined;
  for (const [id, own] of Object.entries(keys)) if (own === combo) return id as KeyCommand;
  const usual = BY_USUAL.get(combo);
  return usual && keys[usual.id] !== undefined ? null : undefined;
}
