/** In the inspector: opens a chart, a flat box or a sprite sheet again with everything it was made from. */
import type { RuneNode } from "@rune/document";
import { ChartColumn, Gamepad2, Package } from "lucide-react";
import { useEditor, useEditorStore } from "../editor/store-context.tsx";
import { Button } from "../ui/primitives.tsx";
import { isDieline, openStudio } from "./open.ts";

const KINDS = {
  chart: { Icon: ChartColumn, label: "Edit data" },
  packaging: { Icon: Package, label: "Edit box" },
  sprites: { Icon: Gamepad2, label: "Edit sprites" },
} as const;

export function StudioSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const id = (node.props as { assetId?: string | null }).assetId;
  const kind = useEditor((s) => {
    const asset = id ? s.doc.assets[id] : undefined;
    if (asset?.kind === "vector" && asset.chart) return "chart";
    if (asset?.kind === "image" && asset.sheet) return "sprites";
    return isDieline(asset) ? "packaging" : null;
  });
  if (!id || !kind) return null;
  const { Icon, label } = KINDS[kind];
  return (
    <Button onPress={() => openStudio(store, kind, id, node.id)}>
      <Icon size={16} strokeWidth={1.5} aria-hidden />
      {label}
    </Button>
  );
}
