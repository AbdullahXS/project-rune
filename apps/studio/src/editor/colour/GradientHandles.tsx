/** Handles for a gradient on the element itself. Drawn into the canvas overlay from its popover. */
import type { FillGradient } from "@rune/document";
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getBridge } from "../bridge.ts";
import type { Rect } from "../geometry/rect.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { colourAt, type Stop, sorted } from "./fills.ts";

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export function GradientHandles({
  nodeId,
  value,
  selected,
  onSelect,
  onChange,
}: {
  nodeId: string;
  value: FillGradient;
  selected: number;
  onSelect: (index: number) => void;
  onChange: (value: FillGradient) => void;
}) {
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const viewport = useEditor((s) => s.viewport);
  const layer = useRef<Element | null>(null);
  const [box, setBox] = useState<Rect | null>(null);
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  // biome-ignore lint/correctness/useExhaustiveDependencies: any of these moves the element
  useLayoutEffect(() => {
    layer.current = document.querySelector(".overlay-layer");
    const at = requestAnimationFrame(() => setBox(getBridge(store)?.rect(nodeId) ?? null));
    return () => cancelAnimationFrame(at);
  }, [store, nodeId, doc, viewport]);

  if (!box || !layer.current || doc.nodes[nodeId]?.style.base.transform?.rotate) return null;
  const stops = sorted(value.stops);
  const angle = value.angle ?? (value.type === "linear" ? 180 : 0);
  const rad = (angle * Math.PI) / 180;
  const dir = { x: Math.sin(rad), y: -Math.cos(rad) };
  const linear = value.type === "linear";
  const centre = linear
    ? { x: box.x + box.w / 2, y: box.y + box.h / 2 }
    : { x: box.x + (box.w * (value.x ?? 50)) / 100, y: box.y + (box.h * (value.y ?? 50)) / 100 };
  // The length CSS gives a linear gradient, so a stop's handle sits on its colour.
  const length = linear
    ? Math.abs(box.w * dir.x) + Math.abs(box.h * dir.y)
    : Math.min(box.w, box.h) * 0.8;
  const from = linear ? -0.5 : 0;
  const point = (t: number) => ({
    left: centre.x + dir.x * length * (from + t),
    top: centre.y + dir.y * length * (from + t),
  });
  /** The turning ends stand clear of the stops, by the same distance at every zoom. */
  const end = (t: 0 | 1) => {
    const at = point(t);
    const out = t === 0 ? -22 : 22;
    return {
      left: `calc(${at.left}px + ${dir.x * out}px * var(--inv, 1))`,
      top: `calc(${at.top}px + ${dir.y * out}px * var(--inv, 1))`,
    };
  };

  const start = (
    e: ReactPointerEvent,
    change: (x: number, y: number, ev: PointerEvent) => void,
  ) => {
    if (e.button !== 0) return;
    // Keeps the popover open and the canvas out of it.
    e.preventDefault();
    e.stopPropagation();
    // The frame below would otherwise swallow the moves.
    e.currentTarget.setPointerCapture(e.pointerId);
    const overlay = layer.current?.getBoundingClientRect();
    const scale = overlay && layer.current ? overlay.width / layer.current.clientWidth : 1;
    if (!overlay) return;
    const move = (ev: PointerEvent) =>
      change((ev.clientX - overlay.left) / scale, (ev.clientY - overlay.top) / scale, ev);
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };
  const turn = (e: ReactPointerEvent, half: number) =>
    start(e, (x, y, ev) => {
      const step = ev.shiftKey ? 15 : 1;
      const deg = (Math.atan2(x - centre.x, centre.y - y) * 180) / Math.PI + half;
      const { value: now, onChange: change } = latest.current;
      change({ ...now, angle: (Math.round(deg / step) * step + 720) % 360 });
    });
  const slide = (e: ReactPointerEvent, index: number) => {
    const own = stops[index];
    if (!own) return;
    onSelect(index);
    const others = stops.filter((_, i) => i !== index);
    start(e, (x, y) => {
      const t = ((x - centre.x) * dir.x + (y - centre.y) * dir.y) / length - from;
      const placed: Stop = { ...own, at: clamp(t * 100) };
      const next = sorted([...others, placed]);
      onSelect(next.indexOf(placed));
      const { value: now, onChange: change } = latest.current;
      change({ ...now, stops: next });
    });
  };

  return createPortal(
    <div className="gh" data-keep-open data-gesture aria-hidden>
      {value.type === "radial" ? null : (
        <span
          className="gh-line"
          style={{ ...point(0), width: length, rotate: `${angle - 90}deg` }}
        />
      )}
      {linear ? (
        <span className="gh-end" style={end(0)} onPointerDown={(e) => turn(e, 180)} />
      ) : (
        <span
          className="gh-centre"
          style={{ left: centre.x, top: centre.y }}
          onPointerDown={(e) =>
            start(e, (x, y) => {
              const { value: now, onChange: change } = latest.current;
              change({
                ...now,
                x: clamp(((x - box.x) / box.w) * 100),
                y: clamp(((y - box.y) / box.h) * 100),
              });
            })
          }
        />
      )}
      {value.type === "radial" ? null : (
        <span className="gh-end" style={end(1)} onPointerDown={(e) => turn(e, 0)} />
      )}
      {linear
        ? stops.map((s, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: stops have no identity but their place
              key={i}
              className="gh-stop"
              data-on={i === selected ? "" : undefined}
              style={
                {
                  ...point(s.at / 100),
                  "--chip": colourAt(doc.dna, [s], s.at),
                } as React.CSSProperties
              }
              onPointerDown={(e) => slide(e, i)}
            />
          ))
        : null}
    </div>,
    layer.current,
  );
}
