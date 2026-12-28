import { X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Switch } from "react-aria-components";
import { ExpressionRow, FormulaButton } from "../film/Expression.tsx";
import type { Prop } from "../properties.ts";
import { propName } from "../properties.ts";
import { KeyNav, PropValue, Stopwatch, scrubRow } from "../ValueFields.tsx";

/** The pieces every part of the inspector is made of. */

export function Toggle({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean | undefined;
}) {
  return (
    <Switch
      className="comp-switch"
      isSelected={value}
      onChange={onChange}
      isDisabled={Boolean(disabled)}
    >
      <span className="switch" aria-hidden />
      <span className="sr-only">{label}</span>
    </Switch>
  );
}

export function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="ci-row">
      <span className="ci-watch" />
      <span className="ci-label" onPointerDown={scrubRow}>
        {label}
      </span>
      <div className="ci-value">{children}</div>
    </div>
  );
}

export function PropLine({
  layerId,
  prop,
  onRemove,
}: {
  layerId: string;
  prop: Prop;
  onRemove?: (() => void) | undefined;
}) {
  return (
    <>
      <div className="ci-row" data-path={prop.path}>
        <span className="ci-watch">
          <Stopwatch layerId={layerId} prop={prop} />
        </span>
        <span className="ci-label" title={prop.label} onPointerDown={scrubRow}>
          {prop.label}
        </span>
        <div className="ci-value">
          <PropValue layerId={layerId} prop={prop} />
        </div>
        <FormulaButton layerId={layerId} prop={prop} />
        <KeyNav layerId={layerId} prop={prop} />
        {onRemove ? (
          <button
            type="button"
            className="ci-remove"
            aria-label={`Remove ${propName(prop)}`}
            title="Remove"
            onClick={onRemove}
          >
            <X size={12} aria-hidden />
          </button>
        ) : null}
      </div>
      <ExpressionRow layerId={layerId} prop={prop} />
    </>
  );
}

/** What was opened or folded by hand, by name. */
const chosen = new Map<string, boolean>();

/** A titled group that folds away, as in the page editor. It stays folded for the next layer. */
export function Section({
  title,
  actions,
  children,
  label,
  folded = false,
}: {
  title: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  label: string;
  /** Stays shut until it is asked for: for what is rarely needed and not in use. */
  folded?: boolean | undefined;
}) {
  const [choice, setChoice] = useState(chosen.get(label));
  const open = choice ?? !folded;
  return (
    <section className="ci-section" aria-label={label} data-open={open || undefined}>
      <div className="ci-title">
        <h2>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              chosen.set(label, !open);
              setChoice(!open);
            }}
          >
            {title}
          </button>
        </h2>
        {actions}
      </div>
      {open ? children : null}
    </section>
  );
}

export function Select({
  label,
  name = label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  /** The accessible name, when the visible label is not enough. */
  name?: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (v: string) => void;
  disabled?: boolean | undefined;
}) {
  return (
    <Line label={label}>
      <select
        className="input"
        aria-label={name}
        value={value}
        disabled={Boolean(disabled)}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </Line>
  );
}
