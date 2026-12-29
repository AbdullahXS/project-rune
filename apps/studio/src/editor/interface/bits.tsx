/** Small parts shared by the panels for variants, modes, variables and interactions. */
import type { Operation } from "@rune/document";
import { RotateCcw } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Form } from "react-aria-components";
import { Button, Dialog, Segmented, TextField } from "../../ui/primitives.tsx";
import { IconAction } from "../controls/index.tsx";
import { DraftInput } from "../inspector/DraftInput.tsx";
import { parseNumber, stepNumber } from "../inspector/units.ts";
import { useEditorStore } from "../store-context.tsx";
import "./interface.css";

export type Run = (ops: Operation[], label: string, coalesceKey?: string) => string | null;

/** One undo step per call; steps with the same key that follow at once become one. */
export function useRun(): Run {
  const store = useEditorStore();
  return (ops, label, coalesceKey) => {
    const r = store.getState().dispatch(ops, { label, ...(coalesceKey && { coalesceKey }) });
    return r.ok ? null : r.error.message;
  };
}

export { op } from "./ops.ts";

/** A setting: its name, its control and, when it differs, the way back. */
export function Setting({
  label,
  onReset,
  children,
}: {
  label: string;
  onReset?: (() => void) | false | undefined;
  children: ReactNode;
}) {
  return (
    <div className="nf-row">
      <span className="nf-name" title={label}>
        {label}
      </span>
      <div className="nf-control">{children}</div>
      {onReset ? <IconAction label={`Reset ${label}`} icon={RotateCcw} onPress={onReset} /> : null}
    </div>
  );
}

export interface Option {
  value: string;
  label: string;
  group?: string;
}

export function SelectField({
  label,
  value,
  options,
  onChange,
  empty,
}: {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  /** Shown while `value` is none of the options. */
  empty?: string;
}) {
  const groups = [...new Set(options.map((o) => o.group))];
  const items = (group: string | undefined) =>
    options
      .filter((o) => o.group === group)
      .map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ));
  const known = options.some((o) => o.value === value);
  return (
    <span className="ct-field nf-select">
      <select
        aria-label={label}
        value={known ? value : ""}
        onChange={(e) => onChange(e.target.value)}
      >
        {known ? null : (
          <option value="" disabled>
            {empty ?? "Choose"}
          </option>
        )}
        {groups.map((group) =>
          group === undefined ? (
            items(undefined)
          ) : (
            <optgroup key={group} label={group}>
              {items(group)}
            </optgroup>
          ),
        )}
      </select>
    </span>
  );
}

const fits = (options: readonly string[]) =>
  options.length >= 2 && options.length <= 4 && options.join("").length <= 20;

/** One of several words: side by side while they fit, a list otherwise. */
export function WordChoice({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  /** Null while several elements differ. */
  value: string | null;
  options: readonly Option[];
  onChange: (value: string) => void;
}) {
  if (value !== null && fits(options.map((o) => o.label))) {
    return (
      <Segmented
        label={label}
        value={value}
        options={options.map((o) => ({ id: o.value, label: o.label }))}
        onChange={onChange}
      />
    );
  }
  return (
    <SelectField
      label={label}
      value={value ?? ""}
      empty={value === null ? "Mixed" : "Choose"}
      options={options}
      onChange={onChange}
    />
  );
}

export function Switch({
  label,
  isOn,
  onChange,
}: {
  label: string;
  isOn: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      className="sw"
      aria-label={label}
      checked={isOn}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

export function NumberInput({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  /** Written behind the number. The label says it too. */
  unit?: string;
  onChange: (value: number) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const rules = { min, max };
  return (
    <span className="ct-field">
      <DraftInput<number>
        label={label}
        value={value}
        toText={String}
        parse={(t) => parseNumber(t, rules)}
        step={(t, dir, shift) => stepNumber(t, dir, shift, 1, rules)}
        onCommit={(v) => v !== undefined && onChange(v)}
        onError={setError}
        inputMode="decimal"
      />
      {unit ? (
        <span className="ct-unit" aria-hidden>
          {unit}
        </span>
      ) : null}
      {error ? (
        <span className="ct-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/** Asks for a name. `onSave` returns why it was refused, or null. */
export function NameDialog({
  title,
  start = "",
  onSave,
  onClose,
}: {
  title: string;
  start?: string;
  onSave: (name: string) => string | null;
  onClose: () => void;
}) {
  const [name, setName] = useState(start);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title={title} isOpen onOpenChange={(open) => !open && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const problem = onSave(name.trim());
          if (problem) setError(problem);
          else onClose();
        }}
      >
        <TextField
          label="Name"
          value={name}
          onChange={setName}
          error={error}
          autoFocus
          maxLength={60}
        />
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim()}>
            Save
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

/** "Name", "Name 2", "Name 3"… */
export function unused(taken: readonly string[], wanted: string): string {
  let name = wanted;
  for (let i = 2; taken.includes(name); i++) name = `${wanted} ${i}`;
  return name;
}
