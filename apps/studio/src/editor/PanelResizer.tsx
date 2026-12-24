/** Drag the edge of a side panel to size it; it is remembered per workspace on this device. */
import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useEffect } from "react";
import { LIMITS, type PanelId, setWidth, useArrangement } from "../workspaces/arrangement.ts";
import "./panel-resizer.css";

export function PanelResizer({ side, workspace }: { side: PanelId; workspace: string }) {
  const arrangement = useArrangement(workspace);
  const width = arrangement.width[side];
  const at = arrangement.side[side];
  useEffect(() => () => document.body.classList.remove("resizing-panel"), []);
  const panel = (handle: Element) => handle.parentElement?.querySelector(`.panel-${side}`);
  const now = (handle: Element) =>
    width ?? panel(handle)?.getBoundingClientRect().width ?? LIMITS[side][0];
  const grow = at === "left" ? 1 : -1;

  const start = (e: ReactPointerEvent<HTMLHRElement>) => {
    const handle = e.currentTarget;
    const from = e.clientX;
    const begin = now(handle);
    handle.setPointerCapture(e.pointerId);
    // The canvas is a frame of its own and would swallow the pointer.
    document.body.classList.add("resizing-panel");
    const move = (ev: PointerEvent) =>
      setWidth(workspace, side, begin + (ev.clientX - from) * grow);
    const stop = (ev: PointerEvent) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", stop);
      handle.removeEventListener("pointercancel", stop);
      document.body.classList.remove("resizing-panel");
      if (ev.clientX !== from) setWidth(workspace, side, begin + (ev.clientX - from) * grow);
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
    setWidth(workspace, side, now(e.currentTarget) + by * grow);
  };
  return (
    <hr
      className="panel-resizer"
      data-side={side}
      data-at={at}
      tabIndex={0}
      aria-label={side === "left" ? "Width of the sidebar" : "Width of the inspector"}
      aria-orientation="vertical"
      aria-valuemin={LIMITS[side][0]}
      aria-valuemax={LIMITS[side][1]}
      aria-valuenow={width ?? LIMITS[side][0]}
      title="Drag to resize, double-click to reset"
      onPointerDown={start}
      onDoubleClick={() => setWidth(workspace, side, null)}
      onKeyDown={keys}
    />
  );
}
