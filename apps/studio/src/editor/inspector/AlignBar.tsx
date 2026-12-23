/** Align and distribute, always at hand while free elements are selected. */
import { IconButton } from "../../ui/primitives.tsx";
import { nodeActions } from "../node-actions.ts";
import { useEditorStore } from "../store-context.tsx";

export function AlignBar() {
  const store = useEditorStore();
  const actions = nodeActions(store).filter((a) => /^(align|dist)-/.test(a.id));
  if (actions.length === 0) return null;
  return (
    <div className="align-bar" role="toolbar" aria-label="Align and distribute">
      {actions.map((a) => (
        <IconButton key={a.id} icon={a.icon} label={a.label} onPress={a.run} />
      ))}
    </div>
  );
}
