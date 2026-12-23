import type { ZodType } from "zod";

/** Pure parsing of typed style values. Everything is re-validated against the document schema. */
export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

export const LENGTH_UNITS = ["px", "%", "rem", "em", "vw", "vh", "svh", "dvh"] as const;
export type LengthUnit = (typeof LENGTH_UNITS)[number];
export type LengthValue = number | string;

export interface LengthRules {
  /** Final gate: the property's value schema from `@rune/document`. */
  schema: ZodType;
  allowAuto?: boolean;
  allowNegative?: boolean;
  units?: readonly LengthUnit[];
}

const LENGTH_RE = /^(-?(?:\d+\.?\d*|\.\d+))(px|%|rem|em|vw|vh|svh|dvh)?$/;
const NUMBER_RE = /^-?(?:\d+\.?\d*|\.\d+)$/;

const trimNumber = (n: number) => Number(n.toFixed(3));

const SUM_RE = /^([\d.\s+\-*/()]+?)\s*(px|%|rem|em|vw|vh|svh|dvh)?$/;

/**
 * Sums typed into a number field: "240+8*2" becomes "256", "(100-4)/3%" keeps its unit.
 * Anything that is not a complete sum is returned as typed.
 */
export function calculate(input: string): string {
  const m = SUM_RE.exec(input.trim());
  // Without an operator after the first character there is nothing to work out.
  if (!m || !/[\d)\s][+\-*/]/.test(m[1]!)) return input;
  const tokens = m[1]!.match(/\d*\.?\d+|\S/g) ?? [];
  let at = 0;
  const value = (): number => {
    const t = tokens[at++];
    if (t === "-") return -value();
    if (t === "(") {
      const inner = sum();
      return tokens[at++] === ")" ? inner : Number.NaN;
    }
    return t === undefined ? Number.NaN : Number(t);
  };
  const product = (): number => {
    let n = value();
    while (tokens[at] === "*" || tokens[at] === "/") {
      n = tokens[at++] === "*" ? n * value() : n / value();
    }
    return n;
  };
  const sum = (): number => {
    let n = product();
    while (tokens[at] === "+" || tokens[at] === "-") {
      n = tokens[at++] === "+" ? n + product() : n - product();
    }
    return n;
  };
  const result = sum();
  return at === tokens.length && Number.isFinite(result)
    ? `${trimNumber(result)}${m[2] ?? ""}`
    : input;
}

export function parseLength(input: string, rules: LengthRules): ParseResult<LengthValue> {
  const text = calculate(input.trim().toLowerCase());
  if (text === "") return { ok: false, error: "Enter a value, for example 24, 2rem or 50%." };
  let value: LengthValue;
  if (text === "auto") {
    if (!rules.allowAuto) return { ok: false, error: "auto is not allowed here." };
    value = "auto";
  } else {
    const m = LENGTH_RE.exec(text);
    if (!m)
      return { ok: false, error: "Use a number with an optional unit, for example 24px or 2rem." };
    const num = trimNumber(Number(m[1]));
    const unit = (m[2] ?? "px") as LengthUnit;
    if (!(rules.units ?? LENGTH_UNITS).includes(unit))
      return { ok: false, error: `Unit ${unit} is not allowed here.` };
    if (num < 0 && !rules.allowNegative)
      return { ok: false, error: "Negative values are not allowed here." };
    value = unit === "px" ? num : `${num}${unit}`;
  }
  return rules.schema.safeParse(value).success
    ? { ok: true, value }
    : { ok: false, error: "That value is outside the allowed range." };
}

export const formatLength = (v: LengthValue | undefined): string =>
  v === undefined ? "" : typeof v === "number" ? String(v) : v;

/** Split a length into number + unit; `auto` and unparsable values have no numeric part. */
export function splitLength(v: LengthValue | undefined): { n: number; unit: LengthUnit } | null {
  if (v === undefined) return null;
  if (typeof v === "number") return { n: v, unit: "px" };
  const m = LENGTH_RE.exec(v);
  return m ? { n: Number(m[1]), unit: (m[2] ?? "px") as LengthUnit } : null;
}

/** Arrow-key stepping: +/-1, or +/-10 with Shift. Starts from 0 for empty or `auto`. */
export function stepLength(
  current: string,
  direction: 1 | -1,
  shift: boolean,
  rules: LengthRules,
): ParseResult<LengthValue> {
  const parsed = current.trim() === "" ? null : splitLength(current.trim().toLowerCase());
  const base = parsed ?? { n: 0, unit: "px" as LengthUnit };
  const next = trimNumber(base.n + direction * (shift ? 10 : 1));
  const clamped = !rules.allowNegative && next < 0 ? 0 : next;
  return parseLength(`${clamped}${base.unit}`, rules);
}

export interface NumberRules {
  min: number;
  max: number;
  int?: boolean;
  multipleOf?: number;
}

export function parseNumber(input: string, rules: NumberRules): ParseResult<number> {
  const text = calculate(input.trim());
  if (text === "") return { ok: false, error: "Enter a number." };
  if (!NUMBER_RE.test(text)) return { ok: false, error: "Enter a plain number." };
  const n = Number(text);
  const range = `Enter a number from ${rules.min} to ${rules.max}.`;
  if (!Number.isFinite(n) || n < rules.min || n > rules.max) return { ok: false, error: range };
  if (rules.int && !Number.isInteger(n)) return { ok: false, error: "Enter a whole number." };
  if (rules.multipleOf && Math.abs(n / rules.multipleOf - Math.round(n / rules.multipleOf)) > 1e-9)
    return { ok: false, error: `Use a multiple of ${rules.multipleOf}.` };
  return { ok: true, value: Number(n.toFixed(4)) };
}

export function stepNumber(
  current: string,
  direction: 1 | -1,
  shift: boolean,
  step: number,
  rules: NumberRules,
): ParseResult<number> {
  const parsed = parseNumber(current, { min: -Infinity, max: Infinity });
  const base = parsed.ok ? parsed.value : 0;
  const next = base + direction * step * (shift ? 10 : 1);
  const clamped = Math.min(rules.max, Math.max(rules.min, Number(next.toFixed(4))));
  return parseNumber(String(clamped), rules);
}
