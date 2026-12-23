/** The speed of a change as a small curve with two handles. */
import { type KeyboardEvent, type PointerEvent as ReactPointerEvent, useRef } from "react";
import type { Curve } from "../states/state-model.ts";

const W = 212;
const H = 96;
/** Room above and below, for curves that go past the end and come back. */
const PAD = 22;
const X = (x: number) => 8 + x * (W - 16);
const Y = (y: number) => H - PAD - y * (H - 2 * PAD);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number) => Math.round(n * 100) / 100;

/** A curve that stays within what the document allows. */
export const moveHandle = (curve: Curve, handle: 0 | 1, x: number, y: number): Curve => {
  const next: Curve = [...curve];
  next[handle * 2] = round(clamp(x, 0, 1));
  next[handle * 2 + 1] = round(clamp(y, -0.4, 1.4));
  return next;
};

export function CurveEditor({
  value,
  onChange,
}: {
  value: Curve;
  onChange: (curve: Curve) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [x1, y1, x2, y2] = value;
  const drag = (handle: 0 | 1) => (e: ReactPointerEvent<SVGCircleElement>) => {
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const box = svg.current!.getBoundingClientRect();
      const x = ((ev.clientX - box.left) / box.width) * W;
      const y = ((ev.clientY - box.top) / box.height) * H;
      onChange(moveHandle(value, handle, (x - 8) / (W - 16), (H - PAD - y) / (H - 2 * PAD)));
    };
    const stop = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", stop);
      target.removeEventListener("pointercancel", stop);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", stop);
    target.addEventListener("pointercancel", stop);
  };
  const keys = (handle: 0 | 1) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const [dx, dy] =
      { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[
        e.key
      ] ?? [];
    if (dx === undefined || dy === undefined) return;
    e.preventDefault();
    onChange(moveHandle(value, handle, value[handle * 2]! + dx, value[handle * 2 + 1]! + dy));
  };
  const point = (handle: 0 | 1, x: number, y: number) => (
    // biome-ignore lint/a11y/useSemanticElements: a handle in a drawing; it moves in two directions
    <circle
      role="slider"
      tabIndex={0}
      aria-label={handle === 0 ? "Start of the curve" : "End of the curve"}
      aria-valuenow={x}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuetext={`${x}, ${y}`}
      className="cv-handle"
      cx={X(x)}
      cy={Y(y)}
      r={6}
      onPointerDown={drag(handle)}
      onKeyDown={keys(handle)}
    />
  );
  return (
    // biome-ignore lint/a11y/useSemanticElements: a drawing cannot be a fieldset
    <svg ref={svg} className="cv" viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Curve">
      <path className="cv-guide" d={`M${X(0)} ${Y(0)}H${X(1)}M${X(0)} ${Y(1)}H${X(1)}`} />
      <path
        className="cv-arm"
        d={`M${X(0)} ${Y(0)}L${X(x1)} ${Y(y1)}M${X(1)} ${Y(1)}L${X(x2)} ${Y(y2)}`}
      />
      <path
        className="cv-line"
        d={`M${X(0)} ${Y(0)}C${X(x1)} ${Y(y1)} ${X(x2)} ${Y(y2)} ${X(1)} ${Y(1)}`}
      />
      {point(0, x1, y1)}
      {point(1, x2, y2)}
    </svg>
  );
}
