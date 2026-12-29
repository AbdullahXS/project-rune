/** The photo itself: whole, or a part at full size that is dragged about. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTouchSurface } from "../touch/use-surface.ts";
import type { RawPixels } from "./protocol.ts";
import type { Shown, View } from "./use-picture.ts";

function paint(canvas: HTMLCanvasElement | null, picture: RawPixels | null): void {
  if (!canvas || !picture) return;
  canvas.width = picture.width;
  canvas.height = picture.height;
  const colorSpace = "display-p3";
  canvas
    .getContext("2d", { colorSpace })
    ?.putImageData(
      new ImageData(picture.pixels, picture.width, picture.height, { colorSpace }),
      0,
      0,
    );
}

export function Stage({
  size,
  small,
  part,
  view,
  picking,
  onView,
  onPick,
  undo,
  redo,
}: {
  size: { width: number; height: number };
  small: RawPixels | null;
  part: Shown | null;
  view: View;
  picking: boolean;
  onView: (change: Partial<View>) => void;
  onPick: (u: number, v: number) => void;
  undo: () => void;
  redo: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLCanvasElement>(null);
  const near = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const grip = useRef<{ x: number; y: number; u: number; v: number; moved: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      setRoom({ width, height });
      onView({ width: Math.round(width * scale), height: Math.round(height * scale) });
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [onView]);
  useEffect(() => paint(whole.current, small), [small]);
  useEffect(() => paint(near.current, part), [part]);

  const ratio = window.devicePixelRatio || 1;
  // One pixel of the photo for one of the screen, or everything within the room.
  const scale = view.at
    ? 1 / ratio
    : Math.min(room.width / size.width, room.height / size.height, 1 / ratio);
  const [w, h] = [size.width * scale, size.height * scale];
  const along = (at: number, full: number, space: number) =>
    full <= space ? (space - full) / 2 : Math.min(0, Math.max(space - full, space / 2 - at * full));
  const left = along(view.at?.u ?? 0.5, w, room.width);
  const top = along(view.at?.v ?? 0.5, h, room.height);
  const place = (e: { clientX: number; clientY: number }) => {
    const r = (box.current as HTMLDivElement).getBoundingClientRect();
    return { u: (e.clientX - r.left - left) / w, v: (e.clientY - r.top - top) / h };
  };
  /** Never further than the edges, so that a drag back answers at once. */
  const bound = (n: number, full: number, space: number) => {
    const half = Math.min(0.5, space / 2 / full);
    return Math.min(1 - half, Math.max(half, n));
  };
  const go = (u: number, v: number) =>
    onView({ at: { u: bound(u, w, room.width), v: bound(v, h, room.height) } });

  // There are two sizes, whole and full: fingers going apart or together choose between them.
  const held = useRef<{ was: View["at"]; under: { u: number; v: number }; full: boolean }>(null);
  useTouchSurface(box, {
    view: {
      start: ({ x, y }) => {
        const under = place({ clientX: x, clientY: y });
        held.current = { was: view.at, under, full: view.at !== null };
      },
      move: ({ k, from, at }) => {
        const now = held.current;
        if (!now) return;
        if (now.full && now.was && k > 0.75) {
          go(now.was.u - (at.x - from.x) / w, now.was.v - (at.y - from.y) / h);
        } else if (now.full && k <= 0.75) onView({ at: null });
        else if (!now.full && k > 1.25) onView({ at: now.under });
        else if (!now.full) onView({ at: null });
      },
    },
    undo,
    redo,
  });

  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture that answers to the pointer and to keys
    <div
      ref={box}
      className="rw-stage"
      role="group"
      aria-label={view.at ? "Photo at full size" : "Photo"}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: arrow keys move the part that is shown
      tabIndex={0}
      data-near={view.at ? "" : undefined}
      data-picking={picking ? "" : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const at = view.at ?? { u: 0.5, v: 0.5 };
        grip.current = { x: e.clientX, y: e.clientY, ...at, moved: false };
      }}
      onPointerMove={(e) => {
        const g = grip.current;
        if (!g || picking) return;
        const [dx, dy] = [e.clientX - g.x, e.clientY - g.y];
        if (Math.hypot(dx, dy) > 4) g.moved = true;
        if (g.moved && view.at) go(g.u - dx / w, g.v - dy / h);
      }}
      onPointerUp={(e) => {
        const g = grip.current;
        grip.current = null;
        if (!g || g.moved) return;
        const { u, v } = place(e);
        if (u < 0 || u > 1 || v < 0 || v > 1) return;
        if (picking) onPick(u, v);
        else if (view.at) onView({ at: null });
        else onView({ at: { u, v } });
      }}
      onPointerCancel={() => {
        grip.current = null;
      }}
      onKeyDown={(e) => {
        const at = view.at;
        const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
          e.key
        ];
        if (!at || !by) return;
        e.preventDefault();
        go(
          at.u + ((by[0] as number) * room.width * 0.25) / w,
          at.v + ((by[1] as number) * room.height * 0.25) / h,
        );
      }}
    >
      <canvas ref={whole} className="rw-whole" style={{ left, top, width: w, height: h }} />
      {part?.part ? (
        <canvas
          ref={near}
          style={{
            left: left + part.part.x * scale,
            top: top + part.part.y * scale,
            width: part.width * scale,
            height: part.height * scale,
          }}
        />
      ) : null}
    </div>
  );
}
