/** The tone curve: click to add a point, drag it, pull it out or press Delete to remove it. */
import { useRef } from "react";

type Point = [number, number];
const STRAIGHT: Point[] = [
  [0, 0],
  [1, 1],
];
const SIZE = 200;
const limit = (v: number) => Math.min(1, Math.max(0, v));

/** The same smooth curve that the developer uses (Fritsch and Carlson). */
function smooth(points: Point[], x: number): number {
  const n = points.length;
  const p = (i: number) => points[i] as Point;
  if (x <= p(0)[0]) return p(0)[1];
  if (x >= p(n - 1)[0]) return p(n - 1)[1];
  const slope = (i: number) => (p(i + 1)[1] - p(i)[1]) / (p(i + 1)[0] - p(i)[0]);
  const bend = (i: number) => {
    if (i === 0) return slope(0);
    if (i === n - 1) return slope(n - 2);
    const [a, b] = [slope(i - 1), slope(i)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  let i = 0;
  while (x > p(i + 1)[0]) i++;
  const w = p(i + 1)[0] - p(i)[0];
  const t = (x - p(i)[0]) / w;
  const a = 1 - t;
  return (
    p(i)[1] * a * a * (1 + 2 * t) +
    bend(i) * w * a * a * t +
    p(i + 1)[1] * t * t * (3 - 2 * t) -
    bend(i + 1) * w * t * t * a
  );
}

export function CurveField({
  value,
  onChange,
  onRelease,
}: {
  value: Point[] | undefined;
  onChange: (points: Point[]) => void;
  onRelease: () => void;
}) {
  const points = value ?? STRAIGHT;
  const box = useRef<SVGSVGElement>(null);
  const held = useRef<number | null>(null);
  const place = (e: { clientX: number; clientY: number }): Point => {
    const r = (box.current as SVGSVGElement).getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
  };
  const move = (i: number, [x, y]: Point) => {
    const [before, after] = [points[i - 1], points[i + 1]];
    const lo = before ? before[0] + 0.02 : 0;
    const hi = after ? after[0] - 0.02 : 1;
    onChange(points.map((p, k) => (k === i ? [Math.min(hi, Math.max(lo, x)), limit(y)] : p)));
  };
  const remove = (i: number) => {
    if (i > 0 && i < points.length - 1) onChange(points.filter((_, k) => k !== i));
  };
  const line = Array.from({ length: 65 }, (_, i) => {
    const y = limit(smooth(points, i / 64));
    return `${((i / 64) * SIZE).toFixed(1)},${((1 - y) * SIZE).toFixed(1)}`;
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: every point can be moved with the keys
    <svg
      ref={box}
      className="rw-curve"
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const [x, y] = place(e);
        let at = points.findIndex((p) => Math.hypot(p[0] - x, p[1] - y) < 0.06);
        if (at < 0) {
          if (points.length >= 16) return;
          at = points.findIndex((p) => p[0] > x);
          if (at < 1) return;
          const near = points.some((p) => Math.abs(p[0] - x) < 0.02);
          if (near) return;
          onChange([...points.slice(0, at), [x, limit(smooth(points, x))], ...points.slice(at)]);
        }
        held.current = at;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const at = held.current;
        if (at === null) return;
        const to = place(e);
        // Pulled far out of the field, a point goes.
        if ((to[1] < -0.2 || to[1] > 1.2) && at > 0 && at < points.length - 1) {
          held.current = null;
          remove(at);
          onRelease();
        } else move(at, to);
      }}
      onPointerUp={() => {
        held.current = null;
        onRelease();
      }}
      onPointerCancel={() => {
        held.current = null;
        onRelease();
      }}
    >
      <title>Tone curve</title>
      {[1, 2, 3].map((i) => (
        <path key={i} className="rw-grid" d={`M${i * 50},0 V${SIZE} M0,${i * 50} H${SIZE}`} />
      ))}
      <path className="rw-line" d={`M${line.join(" L")}`} />
      {points.map(([x, y], i) => (
        <circle
          // biome-ignore lint/suspicious/noArrayIndexKey: a point keeps its place in the row
          key={i}
          cx={x * SIZE}
          cy={(1 - y) * SIZE}
          r={5}
          tabIndex={0}
          role="slider"
          aria-label={`Curve point ${i + 1}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(y * 100)}
          aria-valuetext={`${Math.round(x * 100)} % becomes ${Math.round(y * 100)} %`}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.1 : 0.01;
            const by = {
              ArrowUp: [0, step],
              ArrowDown: [0, -step],
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
            }[e.key] as Point | undefined;
            if (by) move(i, [x + by[0], y + by[1]]);
            else if (e.key === "Delete" || e.key === "Backspace") remove(i);
            else return;
            e.preventDefault();
            e.stopPropagation();
            onRelease();
          }}
        />
      ))}
    </svg>
  );
}
