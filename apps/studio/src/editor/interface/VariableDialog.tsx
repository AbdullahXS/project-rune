/** A new variable: what it is called, what it holds and what it starts with. */
import { createId, type VariableKind, type VariableValue } from "@rune/document";
import { useState } from "react";
import { Form } from "react-aria-components";
import { Button, Dialog, Segmented, TextField } from "../../ui/primitives.tsx";
import { op, Setting, useRun } from "./bits.tsx";
import { ValueInput } from "./ValueInput.tsx";

const START: Record<VariableKind, VariableValue> = { switch: false, number: 0, text: "" };
const KINDS: { id: VariableKind; label: string }[] = [
  { id: "switch", label: "On or off" },
  { id: "number", label: "Number" },
  { id: "text", label: "Text" },
];

export function VariableDialog({
  kind: only,
  onDone,
  onClose,
}: {
  /** Only this kind fits where the variable is needed. */
  kind?: VariableKind | undefined;
  onDone?: ((id: string) => void) | undefined;
  onClose: () => void;
}) {
  const run = useRun();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<VariableKind>(only ?? "switch");
  const [value, setValue] = useState<VariableValue>(START[only ?? "switch"]);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title="New variable" isOpen onOpenChange={(open) => !open && onClose()}>
      <Form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const id = createId("y");
          const problem = run(
            [op("variable.add", { id, name: name.trim(), value })],
            "Add variable",
          );
          if (problem) return setError(problem);
          onClose();
          onDone?.(id);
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
        {only ? null : (
          <Segmented
            label="Kind"
            value={kind}
            options={KINDS}
            onChange={(next) => {
              setKind(next);
              setValue(START[next]);
            }}
          />
        )}
        <Setting label="Starts as">
          <ValueInput label="Starts as" value={value} onChange={setValue} />
        </Setting>
        <div className="dialog-actions">
          <Button onPress={onClose}>Cancel</Button>
          <Button variant="primary" type="submit" isDisabled={!name.trim()}>
            Add
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
