import type { ReactNode } from "react";
import { type NumberRules, parseNumber, stepNumber } from "../inspector/units.ts";

export const numberInput = (rules: NumberRules, by = 1) => ({
  inputMode: "decimal" as const,
  toText: (v: number) => String(Math.round(v * 100) / 100),
  parse: (t: string) => parseNumber(t, rules),
  step: (t: string, d: 1 | -1, s: boolean) => stepNumber(t, d, s, by, rules),
});

/** One of several, by name. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  return (
    <label className="ed-choice">
      <span className="field-label">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.id} value={o.id} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Check({
  label,
  isOn,
  onChange,
}: {
  label: ReactNode;
  isOn: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="ed-check">
      <input type="checkbox" checked={isOn} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
