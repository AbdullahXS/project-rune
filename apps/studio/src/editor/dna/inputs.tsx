import { HexColorSchema } from "@rune/document";
import { useEffect, useId, useRef, useState } from "react";
import { DraftInput } from "../inspector/DraftInput.tsx";
import { type NumberRules, type ParseResult, parseNumber, stepNumber } from "../inspector/units.ts";

/** Accepts `#abc`, `abc`, `#aabbcc`; stores lower-case. */
export function parseHex(input: string): ParseResult<string> {
  const t = input.trim();
  const text = (/^[0-9a-fA-F]{3,8}$/.test(t) ? `#${t}` : t).toLowerCase();
  return HexColorSchema.safeParse(text).success
    ? { ok: true, value: text }
    : { ok: false, error: "Use a hex colour such as #3d5afe." };
}

/** `#abc` -> `#aabbcc`; alpha digits are dropped (the native picker has no alpha). */
export function pickerValue(hex: string): string {
  if (/^#[0-9a-f]{3,4}$/i.test(hex)) {
    const [, r, g, b] = hex;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return hex.slice(0, 7).toLowerCase();
}

export function ColorInput({
  label,
  value,
  onChange,
  onError,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  onError: (m: string | null) => void;
}) {
  return (
    <span className="dna-color-input">
      <input
        type="color"
        className="dna-picker"
        aria-label={`${label} picker`}
        value={pickerValue(value)}
        onChange={(e) => {
          onError(null);
          onChange(e.target.value);
        }}
      />
      <DraftInput<string>
        label={`${label} hex`}
        value={value}
        toText={(v) => v}
        parse={parseHex}
        onCommit={(v) => v !== undefined && onChange(v)}
        onError={onError}
        className="dna-hex"
      />
    </span>
  );
}

export function NumInput({
  label,
  value,
  onChange,
  onError,
  step = 1,
  ...rules
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  onError: (m: string | null) => void;
  step?: number;
} & NumberRules) {
  const r: NumberRules = { min: rules.min, max: rules.max, ...(rules.int && { int: true }) };
  return (
    <DraftInput<number>
      label={label}
      value={value}
      toText={String}
      parse={(t) => parseNumber(t, r)}
      step={(t, dir, shift) => stepNumber(t, dir, shift, step, r)}
      onCommit={(v) => v !== undefined && onChange(v)}
      onError={onError}
      inputMode="decimal"
      className="dna-num"
    />
  );
}

/** Text input that commits on Enter/blur only (for names, where partial text is not a valid value). */
export function NameInput({
  label,
  value,
  onCommit,
  validate,
  onError,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  validate: (v: string) => string | null;
  onError: (m: string | null) => void;
}) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (cancelled.current) {
      cancelled.current = false;
      return;
    }
    const next = draft.trim();
    if (next === value) {
      onError(null);
      return;
    }
    const problem = validate(next);
    if (problem) {
      onError(problem);
      setDraft(value);
      return;
    }
    onError(null);
    onCommit(next);
  };
  return (
    <input
      className="input dna-name"
      aria-label={label}
      value={draft}
      autoComplete="off"
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          cancelled.current = true;
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function SelectInput<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  const id = useId();
  return (
    <select
      id={id}
      className="input dna-select"
      aria-label={label}
      value={String(value)}
      onChange={(e) => {
        const found = options.find((o) => String(o.value) === e.target.value);
        if (found) onChange(found.value);
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function ErrorLine({ message }: { message: string | null }) {
  return message ? (
    <p className="dna-error" role="alert">
      {message}
    </p>
  ) : null;
}
