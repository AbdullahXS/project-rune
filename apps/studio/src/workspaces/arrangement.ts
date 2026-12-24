/** Where the side panels are, how wide and whether shown: kept per workspace, on this device. */
import { type CSSProperties, useEffect, useState } from "react";
import { createStore, useStore } from "zustand";
import type { EditorStore } from "../store/editor-store.ts";

/** The panel of pages and layers is "left" and the inspector "right", as everywhere in the code. */
export type PanelId = "left" | "right";
export type Side = "left" | "right";
export interface Arrangement {
  /** The side of the window each panel is on. */
  side: Record<PanelId, Side>;
  hidden: Record<PanelId, boolean>;
  width: Partial<Record<PanelId, number>>;
}
interface Saved {
  spaces: Readonly<Record<string, Arrangement>>;
  /** Names beside the tools; null follows the room there is. */
  names: boolean | null;
}

const KEY = "rune.workspace-view";
/** Narrower and controls are cut off; wider and there is no canvas left. */
export const LIMITS: Record<PanelId, readonly [number, number]> = {
  left: [180, 480],
  right: [248, 480],
};
export const clampWidth = (panel: PanelId, width: number) =>
  Math.round(Math.min(LIMITS[panel][1], Math.max(LIMITS[panel][0], width)));

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function readWidths(raw: unknown): Arrangement["width"] {
  const out: Arrangement["width"] = {};
  if (!isObject(raw)) return out;
  for (const panel of ["left", "right"] as const) {
    const v = raw[panel];
    if (typeof v === "number" && Number.isFinite(v)) out[panel] = clampWidth(panel, v);
  }
  return out;
}

/** Widths from before there were workspaces: the start for each of them. */
export function parseWidths(text: string | null): Arrangement["width"] {
  try {
    return readWidths(JSON.parse(text ?? "{}"));
  } catch {
    return {};
  }
}

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    // Storage may be switched off; the usual arrangement applies.
    return null;
  }
};

export const usual = (): Arrangement => ({
  side: { left: "left", right: "right" },
  hidden: { left: false, right: false },
  width: {},
});

/** Stored text is untrusted: anything unknown falls back to the usual arrangement. */
export function readArrangements(text: string | null): Saved {
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? "{}");
  } catch {}
  if (!isObject(raw)) return { spaces: {}, names: null };
  const spaces = isObject(raw.spaces) ? Object.entries(raw.spaces).slice(0, 100) : [];
  return {
    names: typeof raw.names === "boolean" ? raw.names : null,
    spaces: Object.fromEntries(
      spaces.map(([id, value]) => {
        const v = isObject(value) ? value : {};
        const side = isObject(v.side) ? v.side : {};
        const hidden = isObject(v.hidden) ? v.hidden : {};
        return [
          id,
          {
            side: {
              left: side.left === "right" ? "right" : "left",
              right: side.right === "left" ? "left" : "right",
            },
            hidden: { left: hidden.left === true, right: hidden.right === true },
            width: readWidths(v.width),
          },
        ];
      }),
    ),
  };
}

export const arrangements = createStore<Saved>(() => readArrangements(read(KEY)));
arrangements.subscribe((state) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Not remembered, but it applies until the window closes.
  }
});

const first: Arrangement = { ...usual(), width: parseWidths(read("rune.panels")) };
export const arrangementOf = (workspace: string): Arrangement =>
  arrangements.getState().spaces[workspace] ?? first;
export const useArrangement = (workspace: string): Arrangement =>
  useStore(arrangements, (s) => s.spaces[workspace] ?? first);

export const arrange = (workspace: string, change: Partial<Arrangement>) =>
  arrangements.setState(({ spaces }) => ({
    spaces: { ...spaces, [workspace]: { ...(spaces[workspace] ?? first), ...change } },
  }));
export const resetArrangement = (workspace: string) =>
  arrangements.setState(({ spaces }) => ({ spaces: { ...spaces, [workspace]: usual() } }));

export function setWidth(workspace: string, panel: PanelId, width: number | null): void {
  const { [panel]: _, ...rest } = arrangementOf(workspace).width;
  arrange(workspace, {
    width: width === null ? rest : { ...rest, [panel]: clampWidth(panel, width) },
  });
}

/** Hidden panels live in the editor's store; they are taken from here and brought back here. */
export function useRememberedPanels(store: EditorStore, workspace: string): void {
  const { hidden } = useArrangement(workspace);
  useEffect(() => {
    const now = store.getState().hidden;
    if (now.left !== hidden.left || now.right !== hidden.right) store.setState({ hidden });
  }, [store, hidden]);
  useEffect(
    () =>
      store.subscribe((s, old) => {
        if (s.hidden !== old.hidden && s.hidden !== arrangementOf(workspace).hidden) {
          arrange(workspace, { hidden: s.hidden });
        }
      }),
    [store, workspace],
  );
}

const COLUMN: Record<PanelId, string> = { left: "var(--left)", right: "var(--right)" };
const PAPER = "minmax(0, 1fr)";

/** The columns from left to right. On a shared side the layers are always the outer panel. */
export function columnsOf({ side }: Arrangement): ("left" | "centre" | "right")[] {
  const on = (which: Side) => (["left", "right"] as const).filter((p) => side[p] === which);
  return [...on("left"), "centre", ...on("right").reverse()];
}

/** Grid columns, and where the handles of the panels are, as CSS variables. */
export function columnStyle(
  arrangement: Arrangement,
  hidden: Record<PanelId, boolean>,
): CSSProperties {
  const shown = columnsOf(arrangement).filter((c) => c === "centre" || !hidden[c]);
  const { width } = arrangement;
  const at = shown.indexOf("centre");
  const reach = (panel: PanelId) => {
    const i = shown.indexOf(panel);
    const outer = i < at ? shown.slice(0, i + 1) : shown.slice(i);
    return `calc(${outer.map((c) => COLUMN[c as PanelId]).join(" + ")} + var(--edge) - 4px)`;
  };
  return {
    "--columns": shown.map((c) => (c === "centre" ? PAPER : COLUMN[c])).join(" "),
    "--reach-left": reach("left"),
    "--reach-right": reach("right"),
    ...(width.left && { "--left-w": `${width.left}px` }),
    ...(width.right && { "--right-w": `${width.right}px` }),
  } as CSSProperties;
}

/** The three areas over the timeline of the composition workspace, in order. */
export function areaStyle(arrangement: Arrangement): CSSProperties {
  const order = columnsOf(arrangement);
  const size = { left: "var(--comp-left)", centre: PAPER, right: "var(--comp-right)" };
  return {
    "--areas": `"${order.join(" ")}" "split split split" "time time time"`,
    "--columns": order.map((c) => size[c]).join(" "),
  } as CSSProperties;
}

const ROOMY = "(min-width: 1360px)";
/** Whether tools show their names. */
export function useNames(): boolean {
  const chosen = useStore(arrangements, (s) => s.names);
  const [roomy, setRoomy] = useState(() => window.matchMedia?.(ROOMY).matches ?? true);
  useEffect(() => {
    const media = window.matchMedia?.(ROOMY);
    if (!media) return;
    const change = () => setRoomy(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return chosen ?? roomy;
}
export const setNames = (names: boolean) => arrangements.setState({ names });
