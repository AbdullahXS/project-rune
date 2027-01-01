/** In the inspector: opens something made here again, with its settings. */
import type { RuneNode } from "@rune/document";
import { Wand2 } from "lucide-react";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { bentOf } from "../editor/text/bent.ts";
import { isDieline } from "../studios/open.ts";
import { Button } from "../ui/primitives.tsx";
import { openCreate } from "./state.ts";

export function RecipeSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const id = (node.props as { assetId?: string | null }).assetId;
  const made = useEditor((s) => {
    const asset = id ? s.doc.assets[id] : undefined;
    // Flat boxes and text on a curve have controls of their own.
    if (asset?.kind === "vector" && bentOf(asset)) return false;
    return Boolean(
      (asset?.kind === "vector" || asset?.kind === "image") && asset.recipe && !isDieline(asset),
    );
  });
  if (!id || !made) return null;
  return (
    <Button onPress={() => openCreate(store, id)}>
      <Wand2 size={16} strokeWidth={1.5} aria-hidden /> Edit in Create
    </Button>
  );
}
