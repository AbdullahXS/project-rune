/** What pages remember while they are used. */
import { type RuneDocument, type Variable, variablesOf } from "@rune/document";
import { Ellipsis, Plus } from "lucide-react";
import { useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useEditor } from "../store-context.tsx";
import { NameDialog, op, Setting, useRun } from "./bits.tsx";
import { ValueInput } from "./ValueInput.tsx";
import { VariableDialog } from "./VariableDialog.tsx";

const usedVariables = (doc: RuneDocument) =>
  new Set(Object.values(doc.nodes).flatMap((n) => [...variablesOf(n)]));

export default function VariablesTab() {
  const doc = useEditor((s) => s.doc);
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Variable | null>(null);
  const used = usedVariables(doc);
  return (
    <section className="dna-section" aria-labelledby="dna-variables">
      <header className="dna-section-head">
        <h3 id="dna-variables">Variables</h3>
        <Button onPress={() => setAdding(true)}>
          <Plus size={14} aria-hidden /> Add variable
        </Button>
      </header>
      {Object.values(doc.variables ?? {}).map((v) => (
        <div className="nf-head" key={v.id}>
          <Setting label={v.name}>
            <ValueInput
              label={`First value of ${v.name}`}
              value={v.value}
              onChange={(value) =>
                run([op("variable.update", { id: v.id, value })], "Change variable", `var:${v.id}`)
              }
            />
          </Setting>
          <Menu
            trigger={
              <RacButton className="ct-icon" aria-label={`Actions for ${v.name}`}>
                <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
              </RacButton>
            }
          >
            <MenuItem id="rename" onAction={() => setRenaming(v)}>
              Rename
            </MenuItem>
            <MenuItem
              id="delete"
              isDisabled={used.has(v.id)}
              {...(used.has(v.id) && { hint: "In use" })}
              onAction={() => run([op("variable.delete", { id: v.id })], "Delete variable")}
            >
              Delete
            </MenuItem>
          </Menu>
        </div>
      ))}
      {adding ? <VariableDialog onClose={() => setAdding(false)} /> : null}
      {renaming ? (
        <NameDialog
          title="Rename variable"
          start={renaming.name}
          onSave={(name) =>
            run([op("variable.update", { id: renaming.id, name })], "Rename variable")
          }
          onClose={() => setRenaming(null)}
        />
      ) : null}
    </section>
  );
}
