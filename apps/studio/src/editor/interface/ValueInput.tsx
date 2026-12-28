import type { VariableValue } from "@rune/document";
import { WordField } from "../inspector/words.tsx";
import { NumberInput, Switch } from "./bits.tsx";

/** The control that suits a value: a switch, a number or a text. */
export function ValueInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: VariableValue;
  onChange: (value: VariableValue) => string | null | void;
}) {
  if (typeof value === "boolean") return <Switch label={label} isOn={value} onChange={onChange} />;
  if (typeof value === "number") {
    return <NumberInput label={label} value={value} min={-1e9} max={1e9} onChange={onChange} />;
  }
  return (
    <WordField
      label={label}
      placeholder="Empty"
      value={value}
      apply={(v) => (v.length > 500 ? "Up to 500 characters." : (onChange(v) ?? null))}
    />
  );
}
