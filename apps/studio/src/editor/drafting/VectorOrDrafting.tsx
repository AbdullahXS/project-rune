/** Opens the editor that suits the artwork: technical drawing, or shapes. */
import { lazy, Suspense } from "react";
import { useEditor } from "../store-context.tsx";

const DraftingEditor = lazy(() => import("./DraftingEditor.tsx"));
const VectorEditor = lazy(() => import("../vector/VectorEditor.tsx"));

export function VectorOrDrafting(props: { assetId: string; onDone: () => void }) {
  const isDrafting = useEditor((s) => {
    const asset = s.doc.assets[props.assetId];
    return asset?.kind === "vector" && Boolean(asset.drafting);
  });
  return (
    <Suspense fallback={<p className="hint">Loading…</p>}>
      {isDrafting ? <DraftingEditor {...props} /> : <VectorEditor {...props} />}
    </Suspense>
  );
}
