/** The histogram, and the curve drawn over it. */
import { curvesTable, type Histogram } from "@rune/raster/settings";
import { useMemo, useRef, useState } from "react";
import { Segmented } from "../ui/primitives.tsx";
import { useView } from "./session.ts";

export type Channel = "rgb" | "red" | "green" | "blue";
const CHANNELS: { id: Channel; label: string }[] = [
  { id: "rgb", label: "All" },
  { id: "red", label: "Red" },
  { id: "green", label: "Green" },
  { id: "blue", label: "Blue" },
];
export function ChannelChoice({
  value,
  onChange,
}: {
  value: Channel;
  onChange: (c: Channel) => void;
}) {
  return <Segmented label="Channel" value={value} onChange={onChange} options={CHANNELS} />;
}

function shape(counts: Uint32Array, top: number): string {
  let d = "M0 100";
  for (let i = 0; i < 256; i++) {
    const v = Math.min(100, ((counts[i] as number) / top) * 100);
    d += `L${i} ${(100 - v).toFixed(1)}`;
  }
  return `${d}L255 100Z`;
}
/** One crowded value, such as a white ground, must not flatten all the others. */
function topOf(lists: readonly Uint32Array[]): number {
  const all = lists.flatMap((l) => [...l.subarray(1, 255)]).sort((a, b) => a - b);
  return Math.max(1, (all[Math.floor(all.length * 0.98)] ?? 1) * 1.15);
}

export function HistogramGraph({ channel = "rgb" }: { channel?: Channel }) {
  const h = useView((v) => v.histogram);
  const paths = useMemo(() => {
    if (!h) return [];
    const lists: [string, Uint32Array][] =
      channel === "rgb"
        ? [
            ["red", h.red],
            ["green", h.green],
            ["blue", h.blue],
          ]
        : [[channel, h[channel]]];
    const top = topOf(lists.map(([, l]) => l));
    return lists.map(([name, l]) => ({ name, d: shape(l, top) }));
  }, [h, channel]);
  return (
    <svg className="ph-histogram" viewBox="0 0 255 100" preserveAspectRatio="none" aria-hidden>
      {paths.map((p) => (
        <path key={p.name} d={p.d} data-channel={p.name} />
      ))}
    </svg>
  );
}

/** Mean and middle of the brightness, for those who read numbers rather than shapes. */
export function histogramWords(h: Histogram): string {
  let sum = 0;
  let seen = 0;
  let middle = 0;
  for (let i = 0; i < 256; i++) {
    const n = h.luma[i] as number;
    sum += n * i;
    if (seen < h.count / 2) middle = i;
    seen += n;
  }
  return `Mean ${Math.round(sum / Math.max(1, h.count))}, middle ${middle}`;
}

type Points = [number, number][];
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function CurveGraph({
  channel,
  points,
  onChange,
}: {
  channel: Channel;
  points: Points;
  onChange: (points: Points, done: boolean) => void;
}) {
  const box = useRef<SVGSVGElement>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const line = useMemo(() => {
    const straight: Points = [
      [0, 0],
      [1, 1],
    ];
    const table = curvesTable({
      type: "curves",
      rgb: points,
      red: straight,
      green: straight,
      blue: straight,
    });
    const n = table.length / 4;
    let d = "";
    for (let i = 0; i < 128; i++) {
      const at = Math.round((i / 127) * (n - 1));
      const y = clamp(table[at * 4] as number);
      d += `${i ? "L" : "M"}${((i / 127) * 256).toFixed(1)} ${((1 - y) * 256).toFixed(1)}`;
    }
    return d;
  }, [points]);
  const at = (e: React.PointerEvent): [number, number] => {
    const r = (box.current as SVGSVGElement).getBoundingClientRect();
    return [clamp((e.clientX - r.left) / r.width), clamp(1 - (e.clientY - r.top) / r.height)];
  };
  /** Between its neighbours, or the curve would run backwards. */
  const moved = (list: Points, i: number, [x, y]: [number, number]): Points => {
    const low = i ? (list[i - 1] as [number, number])[0] + 1 / 255 : 0;
    const high = i < list.length - 1 ? (list[i + 1] as [number, number])[0] - 1 / 255 : 1;
    return list.map((p, n) => (n === i ? [Math.max(low, Math.min(high, x)), y] : p));
  };
  const remove = (i: number) => {
    if (points.length < 3) return;
    setChosen(null);
    onChange(
      points.filter((_, n) => n !== i),
      true,
    );
  };
  const drag = (e: React.PointerEvent, list: Points, i: number) => {
    const el = box.current as SVGSVGElement;
    el.setPointerCapture(e.pointerId);
    setChosen(i);
    let now = list;
    const move = (m: PointerEvent) => {
      now = moved(list, i, at(m as unknown as React.PointerEvent));
      onChange(now, false);
    };
    const end = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", end);
      el.removeEventListener("pointercancel", end);
      onChange(now, true);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  };
  return (
    <div className="ph-curve">
      <HistogramGraph channel={channel} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: points are buttons; new ones also come from the button below */}
      <svg
        ref={box}
        viewBox="0 0 256 256"
        data-channel={channel}
        data-testid="photo-curve"
        onPointerDown={(e) => {
          const p = at(e);
          const near = points.findIndex(
            ([x, y]) => Math.abs(x - p[0]) < 0.04 && Math.abs(y - p[1]) < 0.06,
          );
          if (near >= 0) {
            drag(e, points, near);
            return;
          }
          if (points.length > 18) return;
          const list = ([...points, p] as Points).sort((a, b) => a[0] - b[0]);
          onChange(list, false);
          drag(e, list, list.indexOf(p));
        }}
      >
        <title>Curve</title>
        <path
          className="ph-curve-grid"
          d="M64 0V256M128 0V256M192 0V256M0 64H256M0 128H256M0 192H256"
        />
        <path className="ph-curve-line" d={line} />
        {points.map(([x, y], i) => (
          // biome-ignore lint/a11y/useSemanticElements: a button cannot be drawn inside a graph
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: a point has no name but its place
            key={i}
            role="button"
            tabIndex={0}
            aria-label={`Point at ${Math.round(x * 255)}, ${Math.round(y * 255)}`}
            cx={x * 256}
            cy={(1 - y) * 256}
            r={5}
            data-on={chosen === i ? "" : undefined}
            onDoubleClick={() => remove(i)}
            onFocus={() => setChosen(i)}
            onKeyDown={(e) => {
              const step = (e.shiftKey ? 10 : 1) / 255;
              const by = {
                ArrowLeft: [-step, 0],
                ArrowRight: [step, 0],
                ArrowUp: [0, step],
                ArrowDown: [0, -step],
              }[e.key];
              if (e.key === "Delete" || e.key === "Backspace") remove(i);
              else if (by)
                onChange(
                  moved(points, i, [clamp(x + (by[0] ?? 0)), clamp(y + (by[1] ?? 0))]),
                  true,
                );
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          />
        ))}
      </svg>
    </div>
  );
}
