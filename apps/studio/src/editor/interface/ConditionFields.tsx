/** "All of these hold": a flat list of comparisons with variables. */
import {
  COMPARISONS_FOR,
  type Comparison,
  type Condition,
  type RuneDocument,
  type Test,
  variableKind,
} from "@rune/document";
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { IconAction } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { SelectField } from "./bits.tsx";
import { ValueInput } from "./ValueInput.tsx";
import { VariableDialog } from "./VariableDialog.tsx";
import { VariableSelect } from "./VariableSelect.tsx";

const WORDS: Record<Comparison, string> = {
  is: "is",
  "is-not": "is not",
  above: "is above",
  below: "is below",
  contains: "contains",
};

/** A first comparison with a variable: a switch that is on, a number above 0, a text that is "". */
export function testOf(doc: RuneDocument, variable: string): Test {
  const value = doc.variables?.[variable]?.value ?? false;
  if (typeof value === "boolean") return { variable, is: "is", value: true };
  if (typeof value === "number") return { variable, is: "above", value: 0 };
  return { variable, is: "is", value };
}

export function ConditionFields({
  value,
  onChange,
}: {
  value: Condition;
  /** Null when the last comparison is taken away. */
  onChange: (next: Condition | null, key?: string) => void;
}) {
  const store = useEditorStore();
  const variables = useEditor((s) => s.doc.variables);
  const [adding, setAdding] = useState(false);
  const { tests } = value;
  const put = (i: number, test: Test, key?: string) =>
    onChange({ ...value, tests: tests.with(i, test) }, key);
  // Read at the time of use: the variable may just have been made.
  const first = (id: string) => testOf(store.getState().doc, id);
  const add = (id: string) => onChange({ ...value, tests: [...tests, first(id)] });
  const known = Object.keys(variables ?? {});
  return (
    <div className="nf-group">
      {tests.length > 1 ? (
        <Segmented
          label="How many must hold"
          value={value.match}
          options={[
            { id: "all", label: "All hold" },
            { id: "any", label: "Any holds" },
          ]}
          onChange={(match) => onChange({ ...value, match })}
        />
      ) : null}
      {tests.map((test, i) => {
        const now = variables?.[test.variable];
        const kind = variableKind(test.value);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: comparisons have no identity of their own
          <div className="nf-act" key={i}>
            <div className="nf-control">
              <VariableSelect
                label={`Variable ${i + 1}`}
                value={test.variable}
                onChange={(id) => put(i, first(id))}
              />
              {kind === "switch" ? (
                <SelectField
                  label={`${now?.name ?? "Variable"} is`}
                  value={String(test.value)}
                  options={[
                    { value: "true", label: "is on" },
                    { value: "false", label: "is off" },
                  ]}
                  onChange={(v) => put(i, { ...test, value: v === "true" })}
                />
              ) : (
                <>
                  <SelectField
                    label={`Comparison ${i + 1}`}
                    value={test.is}
                    options={COMPARISONS_FOR[kind].map((c) => ({ value: c, label: WORDS[c] }))}
                    onChange={(is) => put(i, { ...test, is: is as Comparison })}
                  />
                  <ValueInput
                    label={`Compared with ${i + 1}`}
                    value={test.value}
                    onChange={(v) => put(i, { ...test, value: v }, `test-${i}`)}
                  />
                </>
              )}
            </div>
            <IconAction
              label="Remove condition"
              icon={Minus}
              onPress={() =>
                onChange(tests.length > 1 ? { ...value, tests: tests.toSpliced(i, 1) } : null)
              }
            />
          </div>
        );
      })}
      {tests.length < 8 ? (
        <Button variant="ghost" onPress={() => (known[0] ? add(known[0]) : setAdding(true))}>
          <Plus size={14} aria-hidden /> Condition
        </Button>
      ) : null}
      {adding ? <VariableDialog onDone={add} onClose={() => setAdding(false)} /> : null}
    </div>
  );
}
