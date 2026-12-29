/** The picture on the screen: drawn by the worker, with the marks of the tools above it. */
import type { Sample } from "@rune/raster/settings";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTouchSurface } from "../touch/use-surface.ts";
import { Marks } from "./Marks.tsx";
import { Pointer, type Press } from "./pointer.ts";
import { ShapeHandles } from "./ShapeHandles.tsx";
import { MAX_ZOOM, MIN_ZOOM, usePhotoSession, useView } from "./session.ts";
import { isBrushTool } from "./tools.ts";

const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement && Boolean(t.closest("input, textarea, select, [contenteditable]"));

export function Stage({ undo, redo }: { undo(): void; redo(): void }) {
  const session = usePhotoSession();
  const box = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const tool = useView((v) => v.tool);
  const ready = useView((v) => v.photo !== null);
  const busy = useView((v) => v.busy);
  const [space, setSpace] = useState(false);
  const [near, setNear] = useState<{ x: number; y: number } | null>(null);
  const pointer = useMemo(() => new Pointer(session), [session]);
  const shaping = useView((v) => Boolean(v.transforming || v.cropping));

  useEffect(() => {
    const place = holder.current;
    if (!place) return;
    // Made by hand: a canvas can be handed to a worker only once.
    const canvas = document.createElement("canvas");
    canvas.className = "ph-canvas";
    canvas.setAttribute("aria-hidden", "true");
    place.append(canvas);
    session.client.screen(canvas.transferControlToOffscreen());
    return () => canvas.remove();
  }, [session]);

  // The first look shows all of it; after that the person's view stays when the window changes.
  const fitted = useRef(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      session.view.setState({ size: { width, height } });
      if (fitted.current) session.setView(session.view.getState().view);
      else if (ready) {
        fitted.current = true;
        session.fit();
      }
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [session, ready]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { view } = session.view.getState();
      const r = el.getBoundingClientRect();
      const by = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey || e.altKey) {
        const k = Math.exp(-Math.max(-60, Math.min(60, e.deltaY * by)) * 0.004);
        session.zoomTo(view.zoom * k, { x: e.clientX - r.left, y: e.clientY - r.top });
        return;
      }
      const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
      session.setView({ ...view, x: view.x - dx * by, y: view.y - dy * by });
    };
    // Not passive, or the page itself would zoom.
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [session]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (editable(e.target)) return;
      if (e.key === " " && !(e.target as HTMLElement).closest?.("button, [role]")) {
        e.preventDefault();
        setSpace(true);
      } else if (e.key === "Escape") {
        if (pointer.cancel()) e.preventDefault();
      } else if (pointer.key(e.key)) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") setSpace(false);
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up);
    };
  }, [pointer]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another tool ends what this one began
  useEffect(() => () => void pointer.cancel(), [pointer, tool]);

  const held = useRef(session.view.getState().view);
  useTouchSurface(box, {
    view: {
      start: () => {
        held.current = session.view.getState().view;
        setNear(null);
      },
      move: ({ k, from, at }) => {
        const r = (box.current as HTMLDivElement).getBoundingClientRect();
        const { zoom, x, y } = held.current;
        const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * k));
        session.setView({
          zoom: next,
          x: at.x - r.left - ((from.x - r.left - x) * next) / zoom,
          y: at.y - r.top - ((from.y - r.top - y) * next) / zoom,
        });
      },
    },
    undo,
    redo,
    draws: () => isBrushTool(session.view.getState().tool),
    grips: ".ph-handle",
  });

  const press = (e: React.PointerEvent): Press => {
    const el = box.current as HTMLDivElement;
    const r = el.getBoundingClientRect();
    const { view } = session.view.getState();
    const at = (x: number, y: number) => ({
      x: (x - r.left - view.x) / view.zoom,
      y: (y - r.top - view.y) / view.zoom,
    });
    const all = e.nativeEvent.getCoalescedEvents?.() ?? [];
    const samples: Sample[] = (all.length ? all : [e.nativeEvent]).map((one) => ({
      ...at(one.clientX, one.clientY),
      pressure: one.pointerType === "pen" ? one.pressure : 1,
      tiltX: one.tiltX ?? 0,
      tiltY: one.tiltY ?? 0,
    }));
    return {
      at: at(e.clientX, e.clientY),
      on: { x: e.clientX - r.left, y: e.clientY - r.top },
      samples,
      shift: e.shiftKey,
      alt: e.altKey,
      ctrl: e.ctrlKey || e.metaKey,
    };
  };
  const cursor = space || tool === "hand" ? "grab" : isBrushTool(tool) ? "none" : CURSORS[tool];

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: drawing needs a pointer; layers, selections and settings all have buttons and keys
    <div
      ref={box}
      className="ph-stage"
      data-testid="photo-stage"
      aria-busy={busy}
      style={{ cursor: cursor ?? "crosshair" }}
      onPointerDown={(e) => {
        const pan = space || e.button === 1;
        if (e.button > 1 || (shaping && !pan)) return;
        // Keys go to the picture, not to a field used before.
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        e.currentTarget.setPointerCapture(e.pointerId);
        pointer.down(press(e), pan);
      }}
      onPointerMove={(e) => {
        const p = press(e);
        setNear(p.on);
        pointer.move(p);
      }}
      onPointerUp={(e) => pointer.up(press(e))}
      onPointerCancel={() => pointer.cancel()}
      onDoubleClick={() => pointer.key("Enter")}
      onPointerLeave={() => setNear(null)}
    >
      <div ref={holder} className="ph-holder" />
      <Marks near={space ? null : near} />
      {shaping ? <ShapeHandles /> : null}
    </div>
  );
}

const CURSORS: Partial<Record<string, string>> = {
  move: "move",
  text: "text",
  zoom: "zoom-in",
  transform: "default",
  crop: "default",
};
