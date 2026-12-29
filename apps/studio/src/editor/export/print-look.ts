/** What the design is printed on, and how colours look there. One choice for the whole app. */
import type { IccProfile } from "@rune/print";
import type { Paper, PrintLook, ProofTable } from "@rune/raw";
import { useEffect, useState, useSyncExternalStore } from "react";

/** From here on a colour is clearly another one, also beside the small errors of profiles. */
export const CLEARLY = 6;

export interface Condition {
  /** A paper that was measured, or the profile of the printer. */
  on: Paper | "profile";
  /** Shows the tone of the paper as well. */
  asPaper: boolean;
  /** Greys out what no ink can print. */
  mark: boolean;
  /** The colour picker names the nearest printable colour. Null: where the work is for print. */
  picker: boolean | null;
}

interface State extends Condition {
  /** For as long as the app is open. */
  profile: IccProfile | null;
}

const KEY = "rune-print-look";
const START: Condition = { on: "coated", asPaper: false, mark: false, picker: null };

function stored(): Condition {
  try {
    const read = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Condition>;
    return {
      on: read.on === "uncoated" ? "uncoated" : "coated",
      asPaper: read.asPaper === true,
      mark: read.mark === true,
      picker: typeof read.picker === "boolean" ? read.picker : null,
    };
  } catch {
    return START;
  }
}

let state: State | null = null;
const watchers = new Set<() => void>();
const now = (): State => {
  state ??= { ...stored(), profile: null };
  return state;
};
export function setPrintLook(change: Partial<State>): void {
  state = { ...now(), ...change };
  const { profile: _, ...kept } = state;
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Kept until the app is closed.
  }
  for (const tell of watchers) tell();
}
const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};
export const usePrintLook = (): State => useSyncExternalStore(watch, now);

/** Null when the profile only leads from colours to inks and not back. */
export async function lookOf(
  { on, profile }: Pick<State, "on" | "profile">,
  asPaper: boolean,
): Promise<PrintLook | null> {
  if (on === "profile" && profile) {
    const { printedWith } = await import("@rune/print");
    return printedWith(profile, { limit: 300, asPaper });
  }
  const { paperLook } = await import("@rune/raw");
  return paperLook(on === "uncoated" ? "uncoated" : "coated", asPaper);
}

/** Pictures through a look, in one go. The screen stays free while it is worked out. */
export async function proofOf(
  look: PrintLook,
  mark: boolean,
  signal: AbortSignal,
): Promise<ProofTable> {
  const { ProofTable } = await import("@rune/raw");
  const table = new ProofTable(mark ? CLEARLY : null);
  let since = performance.now();
  for (let slice = 0; slice < ProofTable.SLICES; slice++) {
    table.fill(look, slice);
    if (performance.now() - since < 12) continue;
    await new Promise((done) => setTimeout(done));
    signal.throwIfAborted();
    since = performance.now();
  }
  return table;
}

/** The look of single colours, on the white of the screen. Null while it is not ready. */
export function useLook(wanted: boolean): PrintLook | null {
  const { on, profile } = usePrintLook();
  const [look, setLook] = useState<{ look: PrintLook | null } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    lookOf({ on, profile }, false).then(
      (made) => live && setLook({ look: made }),
      () => live && setLook(null),
    );
    return () => {
      live = false;
    };
  }, [wanted, on, profile]);
  return wanted ? (look?.look ?? null) : null;
}
