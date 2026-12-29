/** Fields of the studio panels: the name in words above, the unit inside. */
import { type ReactNode, useEffect, useId, useState } from "react";
import { numberKeys } from "../touch/media.ts";
import "./studio.css";

export function NumberInput({
  label,
  value,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  step = 1,
  unit,
  placeholder,
  onChange,
}: {
  label: string;
  value: number | undefined;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  /** With one, the field may be left empty. */
  placeholder?: string;
  onChange: (value: number | undefined) => void;
}) {
  const id = useId();
  const shown = value === undefined ? "" : String(value);
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);
  const typed = draft.trim() === "" ? undefined : Number(draft.replace(",", "."));
  const optional = placeholder !== undefined;
  const wrong =
    typed === undefined ? !optional : !Number.isFinite(typed) || typed < min || typed > max;
  const nudge = (by: number) => {
    const next = Math.min(max, Math.max(min, (value ?? 0) + by * step));
    onChange(Number(next.toFixed(4)));
  };
  const range =
    Number.isFinite(min) && Number.isFinite(max) ? `Between ${min} and ${max}` : "A number";
  return (
    <div className="st-field">
      <label htmlFor={id}>{label}</label>
      <span className="st-input" data-wrong={wrong || undefined}>
        <input
          id={id}
          inputMode={numberKeys(() => min < 0)}
          value={draft}
          placeholder={placeholder}
          aria-invalid={wrong}
          aria-describedby={wrong ? `${id}-e` : undefined}
          onChange={(e) => {
            const text = e.target.value;
            setDraft(text);
            const next = text.trim() === "" ? undefined : Number(text.replace(",", "."));
            if (
              next === undefined ? optional : Number.isFinite(next) && next >= min && next <= max
            ) {
              onChange(next);
            }
          }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
            e.preventDefault();
            nudge((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 10 : 1));
          }}
          onBlur={() => setDraft(shown)}
        />
        {unit ? <span aria-hidden>{unit}</span> : null}
      </span>
      {wrong ? (
        <span className="field-error" id={`${id}-e`} role="alert">
          {range}
        </span>
      ) : null}
    </div>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div className="st-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

export function TextInput({
  label,
  value,
  max = 120,
  onChange,
}: {
  label: string;
  value: string;
  max?: number;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="st-field">
      <label htmlFor={id}>{label}</label>
      <span className="st-input">
        <input id={id} value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} />
      </span>
    </div>
  );
}

export function Check({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="st-check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export const Pair = ({ children }: { children: ReactNode }) => (
  <div className="st-pair">{children}</div>
);

export function Notes({ list }: { list: readonly string[] }) {
  if (list.length === 0) return null;
  return (
    <ul className="st-notes" aria-label="Worth checking">
      {list.map((note) => (
        <li key={note}>{note}</li>
      ))}
    </ul>
  );
}
