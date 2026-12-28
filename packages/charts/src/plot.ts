/** Charts on two axes: bars, lines, areas and dots. */
import { type Box, type Context, paintOf } from "./context.ts";
import { placeLabels, spread } from "./labels.ts";
import { axisNumbers, type Scale, scaleOf, writeNumber } from "./numbers.ts";
import { n, type Point, pathOf } from "./sketch.ts";
import { acrossOf, isBar, isStacked, rangeOf, type Span, seriesNames, spansOf } from "./values.ts";

/** A curve through the points that never swings past them (monotone cubic). */
export function smoothPath(points: readonly Point[]): string {
  const count = points.length;
  if (count < 3) return pathOf(points);
  const slope: number[] = [];
  for (let i = 0; i < count - 1; i++) {
    const [p, q] = [points[i] as Point, points[i + 1] as Point];
    slope.push((q[1] - p[1]) / (q[0] - p[0] || 1));
  }
  const tangent = points.map((_, i) => {
    const [a, b] = [slope[i - 1], slope[i]];
    if (a === undefined || b === undefined) return (a ?? b) as number;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let d = `M${n((points[0] as Point)[0])} ${n((points[0] as Point)[1])}`;
  for (let i = 0; i < count - 1; i++) {
    const [p, q] = [points[i] as Point, points[i + 1] as Point];
    const h = (q[0] - p[0]) / 3;
    d += `C${n(p[0] + h)} ${n(p[1] + h * (tangent[i] as number))} ${n(q[0] - h)} ${n(q[1] - h * (tangent[i + 1] as number))} ${n(q[0])} ${n(q[1])}`;
  }
  return d;
}

/** A bar with its far end rounded and its foot square. */
function barPath(b: Box, r: number, end: "top" | "bottom" | "left" | "right"): string {
  const [x, y, X, Y] = [b.x, b.y, b.x + b.w, b.y + b.h];
  const corners: Point[] = [
    [x, y],
    [X, y],
    [X, Y],
    [x, Y],
  ];
  const round = { top: [0, 1], right: [1, 2], bottom: [2, 3], left: [3, 0] }[end];
  let d = "";
  corners.forEach((c, i) => {
    const before = corners[(i + 3) % 4] as Point;
    const after = corners[(i + 1) % 4] as Point;
    const near = (to: Point): Point => {
      const l = Math.hypot(to[0] - c[0], to[1] - c[1]) || 1;
      return [c[0] + ((to[0] - c[0]) * r) / l, c[1] + ((to[1] - c[1]) * r) / l];
    };
    const at = ([u, v]: Point) => `${n(u)} ${n(v)}`;
    if (!round.includes(i)) d += `${d ? "L" : "M"}${at(c)}`;
    else d += `${d ? "L" : "M"}${at(near(before))}Q${at(c)} ${at(near(after))}`;
  });
  return `${d}Z`;
}

const ringOf = (b: Box): Point[] => [
  [b.x, b.y],
  [b.x + b.w, b.y],
  [b.x + b.w, b.y + b.h],
  [b.x, b.y + b.h],
];

export function drawPlot(ctx: Context, whole: Box) {
  const { chart, out } = ctx;
  const { rows } = chart.table;
  const s = ctx.size;
  const bars = isBar(chart);
  const scatter = chart.type === "scatter";
  const sideways = bars && Boolean(chart.horizontal);
  const stacked = isStacked(chart);
  const names = seriesNames(chart);
  const spans = spansOf(chart);
  const look = { ...chart, ...(stacked && chart.share && { prefix: "", suffix: "%" }) };
  const line = paintOf(chart.line);

  let area = ctx.legend(names, whole);

  // ── scales ──
  const [low, high] = rangeOf(spans, bars || chart.type === "area");
  const given = { min: chart.min, max: chart.max };
  const long = sideways ? area.w : area.h;
  const count = Math.max(2, Math.min(8, Math.round(long / (s * (sideways ? 7 : 4)))));
  const scale =
    stacked && chart.share && low >= 0
      ? scaleOf(0, 100, { min: 0, max: 100 }, 4)
      : scaleOf(low, high, given, count);
  const numbers = axisNumbers(scale, look);
  const across = scatter ? acrossOf(chart) : [];
  const known = across.filter((v) => v !== null);
  const xScale: Scale | null = scatter
    ? scaleOf(
        ...rangeOf([known.map((v): Span => [0, v])], false),
        {},
        Math.max(2, Math.min(8, Math.round(area.w / (s * 6)))),
      )
    : null;

  // ── room for the axes ──
  const labels = scatter ? axisNumbers(xScale as Scale, {}) : rows.map((r) => r.label);
  if (sideways && chart.xTitle) area = titleLeft(ctx, chart.xTitle, area);
  if (!sideways && chart.yTitle) area = titleLeft(ctx, chart.yTitle, area);
  const below = sideways ? chart.yTitle : chart.xTitle;
  if (below) {
    ctx.write(below, area.x + area.w / 2, area.y + area.h - s * 0.2, {
      anchor: "middle",
      max: area.w,
      weight: 500,
    });
    area = { ...area, h: area.h - s * 1.8 };
  }
  const beside = chart.legend === "beside" && !bars && !scatter && names.length > 1;
  const nameRoom = beside
    ? Math.min(area.w * 0.3, Math.max(...names.map((e) => ctx.width(e.name)))) + s
    : 0;
  const numberRoom = Math.max(...numbers.map((t) => ctx.width(t)), 0);
  const labelRoom = Math.min(area.w * 0.35, Math.max(...labels.map((t) => ctx.width(t)), 0));
  const left = (sideways ? labelRoom : numberRoom) + s * 0.7;
  const right = nameRoom + (sideways ? s * (chart.values ? 3 : 1) : 0);
  const plotW = Math.max(10, area.w - left - right);
  const slot = plotW / Math.max(1, rows.length);
  const widest = Math.max(...labels.map((t) => ctx.width(t)), 0);
  const slanted = !sideways && !scatter && bars && widest > slot - s * 0.4;
  const deep = slanted ? Math.min(area.h * 0.3, widest * 0.71 + s * 0.8) : s * 1.1;
  const topRoom = !sideways && chart.values ? s * 1.3 : s * 0.5;
  const plot: Box = {
    x: area.x + left,
    y: area.y + topRoom,
    w: plotW,
    h: Math.max(10, area.h - topRoom - deep - s * 0.6),
  };
  const part = (v: number) =>
    (Math.min(scale.max, Math.max(scale.min, v)) - scale.min) / (scale.max - scale.min);
  /** A value on the axis, as x or as y. */
  const at = (v: number) =>
    sideways ? plot.x + part(v) * plot.w : plot.y + plot.h - part(v) * plot.h;
  const inside = (v: number) => v >= scale.min - 1e-9 && v <= scale.max + 1e-9;
  const zero = Math.min(scale.max, Math.max(scale.min, 0));

  // ── grid and axes ──
  if (chart.grid !== false) {
    out.group("Grid", () => {
      for (const t of scale.ticks) {
        if (Math.abs(t - zero) < 1e-12) continue;
        const p = at(t);
        const style = { stroke: line, strokeWidth: 1 };
        if (sideways) out.line(p, plot.y, p, plot.y + plot.h, style);
        else out.line(plot.x, p, plot.x + plot.w, p, style);
      }
    });
  }
  out.group("Numbers", () => {
    scale.ticks.forEach((t, i) => {
      const text = numbers[i] as string;
      if (sideways) ctx.write(text, at(t), plot.y + plot.h + s * 1.3, { anchor: "middle" });
      else ctx.write(text, plot.x - s * 0.6, at(t) + s * 0.35, { anchor: "end" });
    });
  });

  // ── places of the rows ──
  const step = (sideways ? plot.h : plot.w) / Math.max(1, rows.length);
  const inset = bars
    ? step / 2
    : Math.min(step / 2, Math.max(ctx.width(rows[0]?.label ?? "") / 2, s * 0.8));
  const xOf = (i: number): number => {
    if (xScale) {
      const v = across[i] ?? xScale.min;
      return plot.x + ((v - xScale.min) / (xScale.max - xScale.min)) * plot.w;
    }
    if (sideways) return plot.y + step * (i + 0.5);
    if (bars || rows.length < 2) return plot.x + step * (i + 0.5);
    return plot.x + inset + (i / (rows.length - 1)) * (plot.w - inset * 2);
  };
  out.group("Labels", () => {
    if (xScale) {
      xScale.ticks.forEach((t, i) => {
        const x = plot.x + ((t - xScale.min) / (xScale.max - xScale.min)) * plot.w;
        ctx.write(labels[i] as string, x, plot.y + plot.h + s * 1.4, { anchor: "middle" });
      });
      return;
    }
    const pitch = Math.abs(rows.length > 1 ? xOf(1) - xOf(0) : step);
    const needed = sideways || slanted ? s * 1.25 : widest + s * 0.6;
    const every = Math.max(1, Math.ceil(needed / Math.max(pitch, 0.1)));
    rows.forEach((r, i) => {
      if (i % every) return;
      const p = xOf(i);
      if (sideways) {
        ctx.write(r.label, plot.x - s * 0.6, p + s * 0.35, { anchor: "end", max: labelRoom });
      } else if (slanted) {
        ctx.write(r.label, p + s * 0.3, plot.y + plot.h + s * 1, {
          anchor: "end",
          rotate: -45,
          max: Math.max(s * 2, (deep - s * 0.4) / 0.71),
        });
      } else {
        ctx.write(r.label, p, plot.y + plot.h + s * 1.4, {
          anchor: "middle",
          max: Math.max(pitch * every - s * 0.4, s * 2),
        });
      }
    });
  });

  // ── marks ──
  const shown = names.filter((e) => spans[e.index]?.some(Boolean));
  const valueText = (e: number, i: number) => {
    const span = spans[e]?.[i];
    if (!span) return "";
    return stacked && chart.share
      ? writeNumber(span[1] - span[0], look, chart.decimals ?? 0)
      : writeNumber(rows[i]?.values[e] ?? 0, look);
  };
  if (bars) {
    const thick = step * (chart.bar ?? 0.7);
    const lanes = stacked ? 1 : names.length;
    const gap = lanes > 1 ? Math.min(2, thick / lanes / 5) : 0;
    const each = (thick - gap * (lanes - 1)) / lanes;
    for (const e of shown) {
      out.group(e.name, () => {
        rows.forEach((row, i) => {
          const span = spans[e.index]?.[i];
          if (!span) return;
          const [a, b] = [at(span[0]), at(span[1])];
          // Neighbours in a stack stand a little apart; the gap comes off the far end.
          const apart = stacked && Math.abs(b - a) > 4 && span[0] !== 0 ? 2 : 0;
          const from = a + Math.sign(b - a) * apart;
          const lane = xOf(i) - thick / 2 + (stacked ? 0 : e.index * (each + gap));
          const [near, size] = [Math.min(from, b), Math.abs(b - from)];
          const box: Box = sideways
            ? { x: near, y: lane, w: size, h: each }
            : { x: lane, y: near, w: each, h: size };
          const last = !stacked || isOuter(spans, e.index, i);
          const r = last ? Math.min(chart.radius ?? 0, each / 2, size) : 0;
          const label = `${row.label}: ${valueText(e.index, i)}`;
          const end = sideways ? (b >= a ? "right" : "left") : b <= a ? "top" : "bottom";
          if (r > 0.5) {
            out.path(barPath(box, r, end), { fill: ctx.fill(e.index) }, label);
          } else out.rect(box.x, box.y, box.w, box.h, { fill: ctx.fill(e.index) }, label);
          ctx.texture(e.index, [ringOf(box)]);
        });
      });
    }
    if (chart.values) {
      out.group("Values", () => {
        for (const e of shown) {
          rows.forEach((_, i) => {
            const span = spans[e.index]?.[i];
            if (!span) return;
            const text = valueText(e.index, i);
            const size = s * 0.9;
            const w = ctx.width(text, size);
            const [a, b] = [at(span[0]), at(span[1])];
            const mid =
              xOf(i) - thick / 2 + (stacked ? thick / 2 : e.index * (each + gap) + each / 2);
            if (stacked) {
              // Inside its part, and only where it fits with some air.
              const [room, tall] = sideways ? [Math.abs(b - a), each] : [each, Math.abs(b - a)];
              if (w + s * 0.5 > room || size * 1.3 > tall) return;
              const c = (a + b) / 2;
              ctx.write(text, sideways ? c : mid, (sideways ? mid : c) + size * 0.35, {
                size,
                anchor: "middle",
                color: ctx.inkOn(e.index),
                weight: 500,
              });
              return;
            }
            const up = span[1] >= 0;
            const x = sideways ? b + (up ? s * 0.4 : -s * 0.4 - w) : mid - w / 2;
            const y = sideways ? mid + size * 0.35 : up ? b - s * 0.4 : b + size + s * 0.1;
            if (ctx.claim({ x, y: y - size, w, h: size * 1.1 })) ctx.write(text, x, y, { size });
          });
        }
      });
    }
  } else {
    const draw = (points: Point[]) => (chart.smooth ? smoothPath(points) : pathOf(points));
    // The first of a stack lies at the bottom; unstacked areas are drawn back to front.
    for (const e of shown) {
      out.group(e.name, () => {
        const list = spans[e.index] as Span[];
        const visible = (i: number): Point | null => {
          const span = list[i];
          if (!span || !inside(span[1]) || (scatter && across[i] === null)) return null;
          return [xOf(i), at(span[1])];
        };
        const dots = rows.map((_, i) => visible(i));
        if (!scatter) {
          const runs: number[][] = [[]];
          dots.forEach((p, i) => {
            if (p) (runs.at(-1) as number[]).push(i);
            else if (runs.at(-1)?.length) runs.push([]);
          });
          for (const run of runs) {
            const top = run.map((i) => dots[i] as Point);
            if (chart.type === "area" && run.length > 1) {
              const foot = run.map((i): Point => [xOf(i), at((list[i] as [number, number])[0])]);
              const back = [...foot].reverse();
              const d = `${draw(top)}${draw(back).replace("M", "L")}Z`;
              out.path(d, { fill: ctx.fill(e.index), opacity: stacked ? 1 : 0.18 }, "Area");
              if (stacked) ctx.texture(e.index, [[...top, ...back]]);
            }
            out.path(
              draw(top),
              {
                stroke: chart.type === "area" && stacked ? ctx.ground : ctx.fill(e.index),
                strokeWidth: ctx.lineWidth,
                ...(!stacked && ctx.dash(e.index)),
              },
              "Line",
            );
          }
        }
        const r = chart.marker ?? (scatter ? 5 : 4);
        // Crowded lines read better without a marker at every point.
        const alone = (i: number) => !dots[i - 1] && !dots[i + 1];
        const crowded = !scatter && plot.w / rows.length < r * 3.5;
        dots.forEach((p, i) => {
          if (!p || r === 0 || stacked) return;
          if (crowded && !alone(i) && i % Math.ceil((r * 6 * rows.length) / plot.w)) return;
          ctx.marker(e.index, p[0], p[1], r, `${rows[i]?.label}: ${valueText(e.index, i)}`);
        });
      });
    }
    if (chart.values) {
      out.group("Values", () => pointValues());
    }
    if (beside) namesBeside(ctx, shown, spans, plot, nameRoom, xOf, at);
  }

  /** Numbers around the points: clear of each other and the markers, and off the lines if possible. */
  function pointValues() {
    const size = s * 0.9;
    const r = chart.marker ?? (scatter ? 5 : 4);
    const points = shown.flatMap((e) =>
      rows.flatMap((_, i) => {
        const span = spans[e.index]?.[i];
        if (!span || !inside(span[1]) || (scatter && across[i] === null)) return [];
        const text = valueText(e.index, i);
        return [{ x: xOf(i), y: at(span[1]), text, w: ctx.width(text, size), series: e.index, i }];
      }),
    );
    const h = size * 1.1;
    const far = r + s * 0.35;
    const lines = scatter
      ? []
      : points.flatMap((p, k): [number, number, number, number][] => {
          const next = points[k + 1];
          return next?.series === p.series && next.i === p.i + 1
            ? [[p.x, p.y, next.x, next.y]]
            : [];
        });
    const dots = points.map((p) => ({ x: p.x - r, y: p.y - r, w: 2 * r, h: 2 * r }));
    const places = placeLabels(
      points.map(({ x, y, w }) =>
        [
          [x - w / 2, y - far - h],
          [x - w / 2, y + far],
          [x + far, y - h / 2],
          [x - far - w, y - h / 2],
          [x + far * 0.6, y - far * 0.6 - h],
          [x - far * 0.6 - w, y - far * 0.6 - h],
          [x + far * 0.6, y + far * 0.6],
          [x - far * 0.6 - w, y + far * 0.6],
        ]
          .map(([a, b]) => ({ x: a as number, y: b as number, w, h }))
          .filter(
            (b) =>
              b.x >= plot.x - s * 0.5 &&
              b.x + b.w <= whole.x + whole.w &&
              b.y >= area.y - s * 0.2 &&
              b.y + b.h <= plot.y + plot.h,
          ),
      ),
      r > 0 ? dots : [],
      lines,
    );
    places.forEach((b, k) => {
      if (b) ctx.write((points[k] as (typeof points)[number]).text, b.x, b.y + h * 0.82, { size });
    });
  }

  // The line that marks stand on lies over them.
  out.group("Axis", () => {
    const style = { stroke: paintOf(chart.text), strokeWidth: 1, opacity: 0.6 };
    if (sideways) out.line(at(zero), plot.y, at(zero), plot.y + plot.h, style);
    else out.line(plot.x, at(zero), plot.x + plot.w, at(zero), style);
  });
}

/** Whether nothing of the stack lies beyond this part on its side of zero. */
function isOuter(spans: readonly Span[][], series: number, row: number): boolean {
  const own = spans[series]?.[row];
  if (!own) return false;
  const down = own[1] < own[0];
  return spans
    .slice(series + 1)
    .every(
      (list) => !list[row] || list[row][1] === list[row][0] || list[row][1] < list[row][0] !== down,
    );
}

function titleLeft(ctx: Context, text: string, area: Box): Box {
  const s = ctx.size;
  ctx.write(text, area.x + s * 0.8, area.y + area.h / 2, {
    anchor: "middle",
    rotate: -90,
    max: area.h,
    weight: 500,
  });
  return { ...area, x: area.x + s * 1.8, w: area.w - s * 1.8 };
}

/** Names at the right ends of lines, pushed apart where they would touch. */
function namesBeside(
  ctx: Context,
  shown: { name: string; index: number }[],
  spans: readonly Span[][],
  plot: Box,
  room: number,
  xOf: (i: number) => number,
  at: (v: number) => number,
) {
  const s = ctx.size;
  const ends = shown.flatMap((e) => {
    const list = spans[e.index] as Span[];
    const i = list.findLastIndex(Boolean);
    const span = list[i];
    if (!span) return [];
    const y = isStacked(ctx.chart) ? (at(span[0]) + at(span[1])) / 2 : at(span[1]);
    return [{ ...e, x: xOf(i), y, to: y }];
  });
  ends.sort((a, b) => a.y - b.y);
  const to = spread(
    ends.map((e) => e.y),
    s * 1.3,
    plot.y,
    plot.y + plot.h,
  );
  ends.forEach((e, i) => {
    e.to = to[i] as number;
  });
  ctx.out.group("Names", () => {
    for (const e of ends) {
      const x = plot.x + plot.w + s * 0.9;
      if (Math.abs(e.to - e.y) > s * 0.3 || plot.x + plot.w - e.x > s) {
        ctx.out.line(e.x + s * 0.5, e.y, x - s * 0.2, e.to, {
          stroke: ctx.fill(e.index),
          strokeWidth: 1,
        });
      }
      ctx.write(e.name, x, e.to + s * 0.35, { max: room - s * 0.9 });
    }
  });
}
