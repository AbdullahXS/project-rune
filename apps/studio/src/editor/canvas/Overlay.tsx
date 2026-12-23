import { RotateCw } from "lucide-react";
import { distances, gridFor } from "../geometry/measure.ts";
import type { Handle } from "../geometry/resize.ts";
import { HANDLES } from "../geometry/resize.ts";
import { useEditor } from "../store-context.tsx";
import type { Box } from "./dom.ts";
import type { Preview } from "./gestures.ts";
import type { Axis } from "./Rulers.tsx";

export interface SelectionBox extends Box {
  id: string;
  tag: string;
}

const HANDLE_AT: Record<Handle, [number, number]> = {
  nw: [0, 0],
  n: [50, 0],
  ne: [100, 0],
  e: [100, 50],
  se: [100, 100],
  s: [50, 100],
  sw: [0, 100],
  w: [0, 50],
};

const boxStyle = (b: Box): React.CSSProperties => ({
  left: b.x,
  top: b.y,
  width: b.w,
  height: b.h,
  ...(b.rotate && { transform: `rotate(${b.rotate}deg)` }),
});

/** Drawn over the frame in page coordinates; `--inv` keeps handles the same size on screen. */
export function Overlay({
  scale,
  hover,
  boxes,
  handles,
  rotatable,
  preview,
  guides,
  page,
  onHandle,
  onRotate,
  onGuideDrag,
  onGuideKey,
}: {
  scale: number;
  hover: SelectionBox | null;
  boxes: SelectionBox[];
  handles: readonly Handle[];
  rotatable: boolean;
  preview: Preview;
  guides: { x: number[]; y: number[] };
  page: { w: number; h: number };
  onHandle: (handle: Handle, e: React.PointerEvent) => void;
  onRotate: (e: React.PointerEvent) => void;
  onGuideDrag: (axis: Axis, index: number, e: React.PointerEvent) => void;
  onGuideKey: (axis: Axis, index: number, e: React.KeyboardEvent) => void;
}) {
  const single = boxes.length === 1 ? boxes[0] : undefined;
  const alt = useEditor((s) => s.measuring);
  const grid = useEditor((s) => s.layoutGrid) ? gridFor(page.w) : null;
  // With Alt held: from the selection to what is under the pointer, else to the page.
  const measured =
    alt && single
      ? distances(
          single,
          hover && hover.id !== single.id ? hover : { x: 0, y: 0, w: page.w, h: page.h },
        )
      : [];
  return (
    <div className="overlay-layer" style={{ "--inv": 1 / scale } as React.CSSProperties}>
      {grid ? (
        <div
          className="layout-grid"
          data-testid="layout-grid"
          aria-hidden
          style={{
            width: page.w,
            height: page.h,
            padding: `0 ${grid.margin}px`,
            gap: grid.gutter,
            gridTemplateColumns: `repeat(${grid.columns}, 1fr)`,
          }}
        >
          {Array.from({ length: grid.columns }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: identical columns
            <span key={i} />
          ))}
        </div>
      ) : null}
      {(["x", "y"] as const).map((axis) =>
        guides[axis].map((value, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: guides have no identity of their own
            key={`${axis}${i}`}
            type="button"
            className={`guide guide-${axis}`}
            style={axis === "x" ? { left: value } : { top: value }}
            aria-label={`${axis === "x" ? "Vertical" : "Horizontal"} guide at ${value}. Arrow keys move, Delete removes.`}
            onPointerDown={(e) => onGuideDrag(axis, i, e)}
            onKeyDown={(e) => onGuideKey(axis, i, e)}
          />
        )),
      )}
      {preview.lines.x.map((x) => (
        <div key={`sx${x}`} className="snap-line snap-x" style={{ left: x, height: page.h }} />
      ))}
      {preview.lines.y.map((y) => (
        <div key={`sy${y}`} className="snap-line snap-y" style={{ top: y, width: page.w }} />
      ))}
      {hover ? <div className="hover-box" aria-hidden style={boxStyle(hover)} /> : null}
      {boxes.map((b) => (
        <div key={b.id} className="sel-box" style={boxStyle(b)}>
          {single ? <span className="sel-tag">{b.tag}</span> : null}
          {single
            ? handles.map((h) => (
                <div
                  key={h}
                  className="handle"
                  data-handle={h}
                  data-testid={`handle-${h}`}
                  aria-hidden
                  style={{
                    left: `${HANDLE_AT[h][0]}%`,
                    top: `${HANDLE_AT[h][1]}%`,
                    cursor: `${h}-resize`,
                  }}
                  onPointerDown={(e) => onHandle(h, e)}
                />
              ))
            : null}
          {single && rotatable ? (
            <div
              className="rotate-handle"
              data-testid="handle-rotate"
              aria-hidden
              onPointerDown={onRotate}
            >
              <RotateCw size={10} />
            </div>
          ) : null}
        </div>
      ))}
      {measured.map((d) => (
        <div
          key={`${d.axis}${d.x},${d.y}`}
          className={`measure measure-${d.axis}`}
          data-testid="measure"
          style={{ left: d.x, top: d.y, [d.axis === "x" ? "width" : "height"]: d.length }}
        >
          <span>{Math.round(d.length)}</span>
        </div>
      ))}
      {preview.marquee ? (
        <div className="marquee" style={boxStyle({ ...preview.marquee, rotate: 0 })} />
      ) : null}
      {preview.draft ? (
        <div className="draft-box" style={boxStyle({ ...preview.draft, rotate: 0 })} />
      ) : null}
      {preview.bar ? (
        <div className="insert-bar" style={boxStyle({ ...preview.bar, rotate: 0 })} />
      ) : null}
    </div>
  );
}

export const ALL_HANDLES = HANDLES;
