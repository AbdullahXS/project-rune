/** Says why a change was refused by a rule. Stays until closed or the next change that works. */
import { X } from "lucide-react";
import { IconButton } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import "./rules.css";

export function RefusalNote() {
  const store = useEditorStore();
  const message = useEditor((s) => s.refusal);
  return message ? (
    <div className="refusal" role="alert">
      <span>{message}</span>
      <IconButton icon={X} label="Close" onPress={() => store.getState().clearRefusal()} />
    </div>
  ) : null;
}
