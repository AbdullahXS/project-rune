import type { CurvePoints } from "@rune/document";
import { useRef } from "react";
import { drag } from "./gesture.ts";
import type { Session } from "./session.ts";
import { useEdit } from "./ValueFields.tsx";

/** A tone curve: points dragged, added by clicking, removed with Delete. */
export function CurveField({
  label,
  points,
  onValue,
}: {
  label: string;
  points: CurvePoints;
  onValue: (next: CurvePoints, edit: ReturnType<typeof useEdit>) => Parameters<Session["run"]>[0];
}) {
  const edit = useEdit(label);
  const box = useRef<SVGSVGElement>(null);
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = box.current?.getBoundingClientRect();
    if (!r?.width) return [0, 0];
    return [clamp((e.clientX - r.left) / r.width), clamp(1 - (e.clientY - r.top) / r.height)];
  };
  /** A point stays between its neighbours. */
  const moved = (list: CurvePoints, i: number, [x, y]: [number, number]): CurvePoints => {
    const low = i > 0 ? (list[i - 1]?.[0] ?? 0) + 0.001 : 0;
    const high = i < list.length - 1 ? (list[i + 1]?.[0] ?? 1) - 0.001 : 1;
    return list.map((p, n) => (n === i ? [Math.min(high, Math.max(low, x)), clamp(y)] : p));
  };
  const commit = (next: CurvePoints) => edit.apply(onValue(next, edit), label);
  const take = (e: React.PointerEvent, list: CurvePoints, i: number) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as SVGElement).focus();
    edit.press();
    drag(e, { move: (ev) => commit(moved(list, i, at(ev))), end: () => {} }, 0);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: a drawing with points, not a form group
    <svg
      ref={box}
      className="curve-field"
      // As wide as the style makes it, so points stay round.
      viewBox="0 0 160 100"
      role="group"
      aria-label={/curve$/i.test(label) ? label : `${label} curve`}
      onPointerDown={(e) => {
        const [x, y] = at(e);
        const i = points.findIndex((p) => p[0] > x);
        const index = i < 0 ? points.length : i;
        if (points.length >= 16 || points.some((p) => Math.abs(p[0] - x) < 0.02)) return;
        const next = [...points.slice(0, index), [x, y], ...points.slice(index)] as CurvePoints;
        commit(next);
        take(e, next, index);
      }}
    >
      <path d="M40 0V100M80 0V100M120 0V100M0 25H160M0 50H160M0 75H160" className="curve-grid" />
      <polyline
        points={[[0, points[0]?.[1] ?? 0], ...points, [1, points.at(-1)?.[1] ?? 1]]
          .map(([x, y]) => `${(x ?? 0) * 160},${100 - (y ?? 0) * 100}`)
          .join(" ")}
      />
      {points.map(([x, y], i) => (
        <circle
          // biome-ignore lint/suspicious/noArrayIndexKey: a point is its place in the curve
          key={i}
          cx={x * 160}
          cy={100 - y * 100}
          r={2.8}
          tabIndex={0}
          role="slider"
          aria-label={`${label} point ${i + 1}`}
          aria-valuenow={Math.round(y * 100)}
          onPointerDown={(e) => take(e, points, i)}
          onDoubleClick={() => points.length > 2 && commit(points.filter((_, n) => n !== i))}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.1 : 0.01;
            const by: Record<string, [number, number]> = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, step],
              ArrowDown: [0, -step],
            };
            const d = by[e.key];
            if (d) {
              e.preventDefault();
              e.stopPropagation();
              commit(moved(points, i, [x + d[0], y + d[1]]));
            } else if ((e.key === "Delete" || e.key === "Backspace") && points.length > 2) {
              e.preventDefault();
              e.stopPropagation();
              commit(points.filter((_, n) => n !== i));
            }
          }}
        />
      ))}
    </svg>
  );
}
