import { type VariableKind, variableKind } from "@rune/document";
import { useState } from "react";
import { useEditor } from "../store-context.tsx";
import { SelectField } from "./bits.tsx";
import { VariableDialog } from "./VariableDialog.tsx";

const NEW = "+";

/** Chooses a variable, or makes one on the spot. */
export function VariableSelect({
  label,
  value,
  kind,
  onChange,
}: {
  label: string;
  value: string;
  kind?: VariableKind | undefined;
  onChange: (id: string) => void;
}) {
  const variables = useEditor((s) => s.doc.variables);
  const [adding, setAdding] = useState(false);
  const fitting = Object.values(variables ?? {}).filter(
    (v) => !kind || variableKind(v.value) === kind,
  );
  return (
    <>
      <SelectField
        label={label}
        value={value}
        empty="Variable"
        options={[
          ...fitting.map((v) => ({ value: v.id, label: v.name })),
          { value: NEW, label: "New variable…" },
        ]}
        onChange={(id) => (id === NEW ? setAdding(true) : onChange(id))}
      />
      {adding ? (
        <VariableDialog kind={kind} onDone={onChange} onClose={() => setAdding(false)} />
      ) : null}
    </>
  );
}
