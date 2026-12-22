import type { TokenGroup } from "@rune/document";
import { useState } from "react";
import { Button, Dialog } from "../../ui/primitives.tsx";
import { useEditor } from "../store-context.tsx";
import { GROUP_LABEL, tokenUses } from "./dna-model.ts";
import { ErrorLine, SelectInput } from "./inputs.tsx";
import { useDna, useDnaActions } from "./use-dna.ts";

/**
 * Deleting an unused token only asks for confirmation. A used token cannot be deleted until a
 * replacement of the same group is chosen; references are rewritten in the same undo step.
 */
export function DeleteTokenDialog({
  group,
  tokenKey,
  onClose,
}: {
  group: TokenGroup;
  tokenKey: string;
  onClose: () => void;
}) {
  const doc = useEditor((s) => s.doc);
  const dna = useDna();
  const actions = useDnaActions();
  const path = `${group}.${tokenKey}`;
  const uses = tokenUses(doc, path);
  const candidates = Object.keys(dna[group] as Record<string, unknown>).filter(
    (k) => k !== tokenKey,
  );
  const [replacement, setReplacement] = useState(candidates[0] ?? "");
  const [error, setError] = useState<string | null>(null);
  const blocked = uses.count > 0 && candidates.length === 0;

  const confirm = () => {
    const problem = actions.remove(
      group,
      tokenKey,
      uses.count > 0 ? `${group}.${replacement}` : undefined,
    );
    if (problem) setError(problem);
    else onClose();
  };

  return (
    <Dialog
      title={`Delete ${GROUP_LABEL[group]} “${tokenKey}”?`}
      isOpen
      onOpenChange={(o) => !o && onClose()}
    >
      {uses.count === 0 ? (
        <p>Nothing uses this token.</p>
      ) : (
        <>
          <p>
            Used {uses.count} {uses.count === 1 ? "time" : "times"}: {uses.where.join(", ")}. Choose
            what to use instead; everything that uses it is switched over.
          </p>
          {candidates.length > 0 ? (
            <div className="dna-field">
              <span className="field-label">Replace with</span>
              <SelectInput
                label="Replace with"
                value={replacement}
                options={candidates.map((k) => ({ value: k, label: k }))}
                onChange={setReplacement}
              />
            </div>
          ) : (
            <p className="dna-error">There is no other {GROUP_LABEL[group]} to replace it with.</p>
          )}
        </>
      )}
      <ErrorLine message={error} />
      <div className="dialog-actions">
        <Button variant="ghost" onPress={onClose}>
          Cancel
        </Button>
        <Button variant="danger" isDisabled={blocked} onPress={confirm}>
          {uses.count > 0 ? "Replace and delete" : "Delete"}
        </Button>
      </div>
    </Dialog>
  );
}
