/** In the Assets panel: the two ways to get new material. */
import { LibraryBig, Wand2 } from "lucide-react";
import { useEditorStore } from "../editor/store-context.tsx";
import { Button } from "../ui/primitives.tsx";

export function Openers() {
  const store = useEditorStore();
  return (
    <div style={{ display: "flex", gap: 6 }}>
      <Button onPress={() => store.getState().openPanel("find")}>
        <LibraryBig size={16} strokeWidth={1.5} aria-hidden /> Find
      </Button>
      <Button onPress={() => store.getState().openPanel("create")}>
        <Wand2 size={16} strokeWidth={1.5} aria-hidden /> Create
      </Button>
    </div>
  );
}
