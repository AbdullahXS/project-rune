/** Pie and donut. */
import type { Box, Context } from "./context.ts";
import { spread } from "./labels.ts";
import { writeNumber } from "./numbers.ts";
import { n, type Point, TAU } from "./sketch.ts";
import { slicesOf } from "./values.ts";

const on = (cx: number, cy: number, r: number, a: number): Point => [
  cx + r * Math.sin(a),
  cy - r * Math.cos(a),
];
const say = ([x, y]: Point) => `${n(x)} ${n(y)}`;

function slicePath(cx: number, cy: number, r: number, hole: number, from: number, to: number) {
  if (to - from > TAU - 1e-6) {
    const ring = (q: number) =>
      `M${n(cx - q)} ${n(cy)}A${n(q)} ${n(q)} 0 1 1 ${n(cx + q)} ${n(cy)}A${n(q)} ${n(q)} 0 1 1 ${n(cx - q)} ${n(cy)}Z`;
    return hole > 0 ? ring(r) + ring(hole) : ring(r);
  }
  const big = to - from > Math.PI ? 1 : 0;
  const arc = (q: number, a: number, sweep: 0 | 1) =>
    `A${n(q)} ${n(q)} 0 ${big} ${sweep} ${say(on(cx, cy, q, a))}`;
  const inner =
    hole > 0 ? `L${say(on(cx, cy, hole, to))}${arc(hole, from, 0)}Z` : `L${n(cx)} ${n(cy)}Z`;
  return `M${say(on(cx, cy, r, from))}${arc(r, to, 1)}${inner}`;
}

export function drawRound(ctx: Context, whole: Box) {
  const { chart, out } = ctx;
  const s = ctx.size;
  const slices = slicesOf(chart);
  const area = ctx.legend(slices, whole);
  if (slices.length === 0) return;
  const beside = chart.legend === "beside";
  const percent = (share: number) =>
    writeNumber(share * 100, { ...chart, prefix: "", suffix: "%" }, 0);
  const numberOf = (i: number) => {
    const slice = slices[i] as (typeof slices)[number];
    return chart.values ? writeNumber(slice.value, chart) : percent(slice.share);
  };
  const texts = slices.map((e, i) => (beside ? `${e.name} ${numberOf(i)}` : numberOf(i)));
  const room = beside
    ? Math.min(area.w * 0.32, Math.max(...texts.map((t) => ctx.width(t)))) + s * 1.6
    : 0;
  const r = Math.max(
    10,
    Math.min((area.w - room * 2) / 2, (area.h - (beside ? s * 2.4 : 0)) / 2) - 1,
  );
  const [cx, cy] = [area.x + area.w / 2, area.y + area.h / 2];
  const hole = chart.type === "donut" ? r * (chart.hole ?? 0.6) : 0;
  let turn = 0;
  const marks = slices.map((e, i) => {
    const from = turn;
    turn += e.share * TAU;
    return { ...e, i, from, to: i === slices.length - 1 ? TAU : turn };
  });
  for (const m of marks) {
    out.group(m.name, () => {
      out.path(
        slicePath(cx, cy, r, hole, m.from, m.to),
        {
          fill: ctx.fill(m.index),
          ...(slices.length > 1 && { stroke: ctx.ground, strokeWidth: 2 }),
        },
        texts[m.i],
      );
      const steps = Math.max(2, Math.ceil((m.to - m.from) / 0.1));
      const arc = (q: number) =>
        Array.from({ length: steps + 1 }, (_, k) =>
          on(cx, cy, q, m.from + ((m.to - m.from) * k) / steps),
        );
      const inner = hole > 0 ? arc(hole).reverse() : [[cx, cy] as Point];
      ctx.texture(m.index, [[...arc(r), ...inner]]);
    });
  }
  out.group(beside ? "Names" : "Values", () => {
    if (!beside) {
      for (const m of marks) {
        const text = texts[m.i] as string;
        const middle = (m.from + m.to) / 2;
        const q = hole > 0 ? (r + hole) / 2 : r * 0.68;
        const w = ctx.width(text);
        // Inside its slice, where slice and ring are wide enough for it.
        const wide = 2 * q * Math.sin(Math.min(Math.PI / 2, (m.to - m.from) / 2));
        if (wide < Math.hypot(w, s) || (hole > 0 && r - hole < w + s * 0.4)) continue;
        const [x, y] = on(cx, cy, q, slices.length === 1 && hole === 0 ? 0 : middle);
        // Hatching runs under the number; a plate keeps it readable.
        if (chart.patterns && m.index % 6) {
          out.rect(x - w / 2 - s * 0.25, y - s * 0.65, w + s * 0.5, s * 1.3, {
            fill: ctx.fill(m.index),
          });
        }
        ctx.write(text, x, y + s * 0.35, {
          anchor: "middle",
          color: ctx.inkOn(m.index),
          weight: 600,
        });
      }
      return;
    }
    for (const right of [true, false]) {
      const list = marks
        .map((m) => ({ ...m, middle: (m.from + m.to) / 2 }))
        .filter((m) => m.middle < Math.PI === right)
        .map((m) => ({ ...m, y: on(cx, cy, r + s * 0.8, m.middle)[1] }))
        .sort((a, b) => a.y - b.y);
      const at = spread(
        list.map((e) => e.y),
        s * 1.35,
        area.y + s * 0.5,
        area.y + area.h - s * 0.5,
      );
      list.forEach((e, i) => {
        e.y = at[i] as number;
      });
      for (const e of list) {
        const side = right ? 1 : -1;
        const start = on(cx, cy, r + s * 0.15, e.middle);
        const x = cx + side * (r + s * 1.2);
        const knee: Point = [x - side * s * 0.3, e.y];
        out.path(`M${say(start)}L${say(knee)}`, { stroke: ctx.fill(e.index), strokeWidth: 1.25 });
        ctx.write(texts[e.i] as string, x, e.y + s * 0.35, {
          anchor: right ? "start" : "end",
          max: room - s * 1.2,
        });
      }
    }
  });
}
