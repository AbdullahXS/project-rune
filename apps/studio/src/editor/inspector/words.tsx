/** Words in the inspector: one line or several. */
import { type ReactNode, useEffect, useId, useState } from "react";
import { Named } from "../controls/index.tsx";

export function WordField({
  label,
  value,
  apply,
  multiline,
  placeholder,
  suggestions,
  hint,
  lang,
  children,
}: {
  /** The name, above the field and for screen readers. */
  label: string;
  value: string;
  /** Returns why the words were refused, or null. */
  apply: (next: string) => string | null;
  multiline?: boolean;
  placeholder?: string;
  suggestions?: readonly { value: string; label: string }[];
  /** Read out with the field. */
  hint?: string;
  /** The language of the words, for spelling and for screen readers. */
  lang?: string;
  /** Actions at the end of the field. */
  children?: ReactNode;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(value);
    setError(null);
  }, [value]);
  const input = {
    id,
    className: "wf-input",
    "aria-label": label,
    lang,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error || hint ? `${id}-note` : undefined,
    value: draft,
    placeholder,
    onChange: (e: { target: { value: string } }) => {
      setDraft(e.target.value);
      setError(apply(e.target.value));
    },
  };
  return (
    <Named label={label}>
      <div className="ct-field wf" data-lines={multiline ? "" : undefined}>
        {multiline ? (
          <textarea rows={2} {...input} />
        ) : (
          <input
            type="text"
            autoComplete="off"
            {...(suggestions && { list: `${id}-list`, spellCheck: false })}
            {...input}
          />
        )}
        {suggestions ? (
          <datalist id={`${id}-list`}>
            {suggestions.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </datalist>
        ) : null}
        {children}
        {error ? (
          <p className="ct-error" id={`${id}-note`} role="alert">
            {error}
          </p>
        ) : hint ? (
          <span className="sr-only" id={`${id}-note`}>
            {hint}
          </span>
        ) : null}
      </div>
    </Named>
  );
}

/** A yes or no that needs words. */
export function SwitchRow({
  label,
  isOn,
  onChange,
}: {
  label: string;
  isOn: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="sw-row">
      {label}
      <input
        type="checkbox"
        className="sw"
        checked={isOn}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}
