/** Round axis steps, and numbers as they are written on a chart. */
import type { Chart } from "@rune/document";
import { bestSteps, digitsOf } from "./ticks.ts";

export interface Scale {
  min: number;
  max: number;
  ticks: number[];
  /** Digits after the point that the step needs. */
  digits: number;
}

/** Ends and steps at round numbers. A given end stays where it is. */
export function scaleOf(
  low: number,
  high: number,
  fixed: { min?: number | undefined; max?: number | undefined } = {},
  count = 5,
): Scale {
  let min = fixed.min ?? low;
  let max = fixed.max ?? high;
  if (!(max > min)) {
    // One value, or ends the wrong way round.
    const room = Math.abs(min) || 1;
    if (fixed.max !== undefined && fixed.min === undefined) min = max - room;
    else max = min + room;
  }
  const { min: first, step, count: steps } = bestSteps(min, max, count + 1);
  const digits = digitsOf(step);
  const from = Math.ceil(min / step - 1e-9);
  if (fixed.min === undefined) min = first;
  if (fixed.max === undefined) max = Number((first + step * (steps - 1)).toPrecision(12));
  const ticks: number[] = [];
  const start = Math.min(from, Math.ceil(min / step - 1e-9));
  for (let i = start; i * step <= max + step * 1e-9 && ticks.length < 60; i++) {
    const tick = Number((i * step).toPrecision(12)) || 0;
    if (tick >= min - step * 1e-9) ticks.push(tick);
  }
  return { min, max, ticks, digits };
}

type Look = Pick<Chart, "separator" | "prefix" | "suffix" | "decimals">;

export function writeNumber(value: number, look: Look = {}, digits?: number): string {
  const wanted = look.decimals ?? digits;
  const text =
    wanted === undefined ? String(Number(value.toFixed(2))) : Math.abs(value).toFixed(wanted);
  const [whole = "0", part] = text.replace("-", "").split(".");
  const between = { comma: ",", point: ".", space: "\u202F", none: "" }[look.separator ?? "comma"];
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, between);
  const point = look.separator === "point" || look.separator === "space" ? "," : ".";
  const zero = Number(text) === 0;
  return `${value < 0 && !zero ? "−" : ""}${look.prefix ?? ""}${grouped}${part ? point + part : ""}${look.suffix ?? ""}`;
}

/** Numbers of one axis, all in the same style: in full below 10,000, else as K, M or B. */
export function axisNumbers(scale: Scale, look: Look): string[] {
  const top = Math.max(Math.abs(scale.min), Math.abs(scale.max));
  const [unit, letter] =
    top >= 1e9 ? [1e9, "B"] : top >= 1e6 ? [1e6, "M"] : top >= 1e4 ? [1e3, "K"] : [1, ""];
  if (unit === 1) return scale.ticks.map((t) => writeNumber(t, look, scale.digits));
  const values = scale.ticks.map((t) => t / unit);
  const digits = [0, 1, 2, 3].find((d) =>
    values.every((v) => Math.abs(v - Number(v.toFixed(d))) < 1e-9),
  );
  const suffix = `${letter}${look.suffix ?? ""}`;
  return values.map((v) =>
    v === 0 ? writeNumber(0, look, 0) : writeNumber(v, { ...look, suffix }, digits ?? 3),
  );
}
