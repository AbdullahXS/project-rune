/** Fields for lengths and angles of a drawing: sums, any unit, fractions, arrow keys. */
import type { DraftUnit } from "@rune/document";
import {
  editLength,
  formatScale,
  parseAngle,
  parseLength,
  parseScale,
  SCALES,
} from "@rune/drafting";
import { NumberField } from "../controls/index.tsx";
import type { ParseResult } from "../inspector/units.ts";

const REACH = 1e9;

export function readLength(text: string, unit: DraftUnit, least = -REACH): ParseResult<number> {
  const value = parseLength(text, unit);
  if (value === null) return { ok: false, error: "Type a length, such as 120 or 2ft 3in" };
  if (value < least || Math.abs(value) > REACH) {
    return { ok: false, error: value < least ? "This is too small" : "This is too large" };
  }
  return { ok: true, value };
}
export function readAngle(text: string): ParseResult<number> {
  const value = parseAngle(text);
  return value === null || Math.abs(value) > 3600
    ? { ok: false, error: "Type an angle, such as 45" }
    : { ok: true, value };
}
/** One step of the arrow keys: a millimetre, a centimetre, an eighth of an inch… */
const stepOf: Record<DraftUnit, number> = { mm: 1, cm: 1, m: 10, in: 25.4 / 8, ft: 25.4 };

interface FieldProps {
  label: string;
  prefix: string;
  /** Null while the selected shapes disagree. */
  value: number | null;
  onChange: (value: number) => void;
}

export function LengthField({
  unit,
  least,
  ...p
}: FieldProps & { unit: DraftUnit; least?: number }) {
  return (
    <NumberField<number>
      label={p.label}
      prefix={p.prefix}
      {...(unit !== "ft" && { unit })}
      value={p.value ?? undefined}
      effective={p.value === null ? "Mixed" : undefined}
      toText={(v) => editLength(v, unit)}
      parse={(text) => readLength(text, unit, least)}
      step={(text, dir, shift) => {
        const from = parseLength(text, unit);
        if (from === null) return null;
        const next = from + dir * stepOf[unit] * (shift ? 10 : 1);
        return { ok: true, value: Math.max(least ?? -REACH, Math.min(REACH, next)) };
      }}
      onCommit={(v) => v !== undefined && p.onChange(v)}
    />
  );
}

const tidy = (n: number) => String(Math.round(n * 1e6) / 1e6);
export function AngleField(p: FieldProps) {
  return (
    <NumberField<number>
      label={p.label}
      prefix={p.prefix}
      unit="°"
      value={p.value ?? undefined}
      effective={p.value === null ? "Mixed" : undefined}
      toText={tidy}
      parse={readAngle}
      step={(text, dir, shift) => {
        const from = parseAngle(text);
        return from === null ? null : { ok: true, value: from + dir * (shift ? 15 : 1) };
      }}
      onCommit={(v) => v !== undefined && p.onChange(v)}
    />
  );
}

/** Millimetres on paper: letters, line widths, hatches. */
export function PaperField({
  least,
  most,
  by = 0.5,
  ...p
}: FieldProps & { least: number; most: number; by?: number }) {
  const held = (v: number) => Math.min(most, Math.max(least, Math.round(v * 1000) / 1000));
  return (
    <NumberField<number>
      label={p.label}
      prefix={p.prefix}
      unit="mm"
      value={p.value ?? undefined}
      effective={p.value === null ? "Mixed" : undefined}
      toText={tidy}
      parse={(text) => {
        const v = parseLength(text, "mm");
        return v === null || v < least || v > most
          ? { ok: false, error: `Between ${least} and ${most} mm` }
          : { ok: true, value: v };
      }}
      step={(text, dir, shift) => {
        const from = parseLength(text, "mm");
        return from === null ? null : { ok: true, value: held(from + dir * by * (shift ? 4 : 1)) };
      }}
      onCommit={(v) => v !== undefined && p.onChange(v)}
    />
  );
}

export function ScaleField({
  unit,
  value,
  onChange,
}: {
  unit: DraftUnit;
  value: number;
  onChange: (scale: number) => void;
}) {
  const list = unit === "in" || unit === "ft" ? [1, ...SCALES.imperial] : SCALES.metric;
  return (
    <NumberField<number>
      label="Drawing scale"
      value={value}
      toText={(v) => formatScale(v, unit)}
      parse={(text) => {
        const v = parseScale(text);
        return v === null
          ? { ok: false, error: "Type a scale, such as 1:50" }
          : { ok: true, value: v };
      }}
      presets={list.map((s) => ({ id: String(s), label: formatScale(s, unit), value: s }))}
      onCommit={(v) => v !== undefined && onChange(v)}
    />
  );
}
