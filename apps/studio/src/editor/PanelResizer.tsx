/** Drag the edge of a side panel to size it; it is remembered on this device. */
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useSyncExternalStore,
} from "react";
import "./panel-resizer.css";

export type Side = "left" | "right";
const KEY = "rune.panels";
/** Narrower and controls are cut off; wider and there is no canvas left. */
export const LIMITS: Record<Side, readonly [number, number]> = {
  left: [180, 480],
  right: [248, 480],
};

type Widths = Partial<Record<Side, number>>;

export function parseWidths(text: string | null): Widths {
  try {
    const raw = JSON.parse(text ?? "{}") as Record<string, unknown>;
    const out: Widths = {};
    for (const side of ["left", "right"] as const) {
      const v = raw?.[side];
      if (typeof v === "number" && Number.isFinite(v)) out[side] = clampWidth(side, v);
    }
    return out;
  } catch {
    return {};
  }
}

export const clampWidth = (side: Side, width: number) =>
  Math.round(Math.min(LIMITS[side][1], Math.max(LIMITS[side][0], width)));

const load = () => {
  try {
    return parseWidths(localStorage.getItem(KEY));
  } catch {
    // Storage may be switched off; the usual widths apply.
    return {};
  }
};
let widths: Widths = load();
const listeners = new Set<() => void>();

function setWidth(side: Side, width: number | null, keep: boolean): void {
  const { [side]: _, ...rest } = widths;
  widths = width === null ? rest : { ...rest, [side]: clampWidth(side, width) };
  for (const l of listeners) l();
  if (!keep) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(widths));
  } catch {
    // Not remembered, but it applies until the editor is closed.
  }
}

const useWidths = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => widths,
  );

/** The widths as CSS variables for the workspace; nothing while they were never changed. */
export function usePanelWidths(): CSSProperties {
  const { left, right } = useWidths();
  return {
    ...(left && { "--left-w": `${left}px` }),
    ...(right && { "--right-w": `${right}px` }),
  } as CSSProperties;
}

export function PanelResizer({ side }: { side: Side }) {
  const width = useWidths()[side];
  useEffect(() => () => document.body.classList.remove("resizing-panel"), []);
  const panel = (handle: Element) => handle.parentElement?.querySelector(`.panel-${side}`);
  const now = (handle: Element) =>
    width ?? panel(handle)?.getBoundingClientRect().width ?? LIMITS[side][0];
  const grow = side === "left" ? 1 : -1;

  const start = (e: ReactPointerEvent<HTMLHRElement>) => {
    const handle = e.currentTarget;
    const from = e.clientX;
    const begin = now(handle);
    handle.setPointerCapture(e.pointerId);
    // The canvas is a frame of its own and would swallow the pointer.
    document.body.classList.add("resizing-panel");
    const move = (ev: PointerEvent) => setWidth(side, begin + (ev.clientX - from) * grow, false);
    const stop = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      document.body.classList.remove("resizing-panel");
      if (ev.clientX !== from) setWidth(side, begin + (ev.clientX - from) * grow, true);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", stop);
    handle.addEventListener("pointercancel", stop);
  };
  const keys = (e: KeyboardEvent<HTMLHRElement>) => {
    const by = { ArrowLeft: -8, ArrowRight: 8 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    setWidth(side, now(e.currentTarget) + by * grow, true);
  };
  return (
    <hr
      className="panel-resizer"
      data-side={side}
      tabIndex={0}
      aria-label={side === "left" ? "Width of the sidebar" : "Width of the inspector"}
      aria-orientation="vertical"
      aria-valuemin={LIMITS[side][0]}
      aria-valuemax={LIMITS[side][1]}
      aria-valuenow={width ?? LIMITS[side][0]}
      title="Drag to resize, double-click to reset"
      onPointerDown={start}
      onDoubleClick={() => setWidth(side, null, true)}
      onKeyDown={keys}
    />
  );
}
