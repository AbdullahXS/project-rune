/** What the keyboard does elsewhere, for fingers: one bar at the lower edge of a canvas. */
import { CopyPlus, Redo2, SquareDashedMousePointer, Trash2, Undo2 } from "lucide-react";
import { useEffect } from "react";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { selectCanRedo, selectCanUndo } from "../store/editor-store.ts";
import { IconButton } from "../ui/primitives.tsx";
import { useCoarse } from "./media.ts";
import { touchState, useTouchState } from "./state.ts";

interface Props {
  /** Left out where something else on the screen does it. */
  duplicate?: (() => void) | undefined;
  /** Left out while nothing is selected. */
  remove?: (() => void) | undefined;
}

export function TouchBar(props: Props) {
  return useCoarse() ? <Bar {...props} /> : null;
}

function Bar({ duplicate, remove }: Props) {
  const store = useEditorStore();
  const canUndo = useEditor(selectCanUndo);
  const canRedo = useEditor(selectCanRedo);
  const adding = useTouchState((s) => s.adding);
  // The next canvas starts with one thing at a time again.
  useEffect(() => () => touchState.setState({ adding: false }), []);
  return (
    <div className="touch-bar" role="toolbar" aria-label="Touch">
      <IconButton
        icon={Undo2}
        label="Undo"
        isDisabled={!canUndo}
        onPress={() => store.getState().undo()}
      />
      <IconButton
        icon={Redo2}
        label="Redo"
        isDisabled={!canRedo}
        onPress={() => store.getState().redo()}
      />
      <IconButton
        icon={SquareDashedMousePointer}
        label="Select more"
        aria-pressed={adding}
        onPress={() => touchState.setState({ adding: !adding })}
      />
      {duplicate ? <IconButton icon={CopyPlus} label="Duplicate" onPress={duplicate} /> : null}
      {remove ? <IconButton icon={Trash2} label="Delete" onPress={remove} /> : null}
    </div>
  );
}
