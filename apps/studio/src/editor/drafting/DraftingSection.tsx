/** A technical drawing on the page: its scale, whether it is shown at it, and the way in. */
import type { RuneNode } from "@rune/document";
import { formatScale, PX_PER_MM, writeDxf } from "@rune/drafting";
import { saveExport } from "../../exports/save.ts";
import { Button } from "../../ui/primitives.tsx";
import { getBridge } from "../bridge.ts";
import { PanelSection, Row } from "../controls/index.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { DraftSession } from "./session.ts";
import { ScaleField } from "./values.tsx";
import "./drafting.css";

export default function DraftingSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const id = (node.props as { assetId?: string }).assetId ?? "";
  const asset = useEditor((s) => s.doc.assets[id]);
  if (asset?.kind !== "vector" || !asset.drafting) return null;
  const d = asset.drafting;
  const [, , w, h] = asset.viewBox;
  const base = node.style.base as Record<string, unknown>;
  const box = getBridge(store)?.box(node.id);
  const width = typeof base.width === "number" ? base.width : (box?.width ?? w);
  const height = typeof base.height === "number" ? base.height : (box?.height ?? h);
  const k = Math.min(width / w, height / h);
  // Sizes on the page are rounded to pixels; a thousandth is not a different scale.
  const true_ = Math.abs(k - 1) < 0.002 || Math.abs(k * w - w) < 0.75;
  const reset = () =>
    store.getState().dispatch(
      [
        {
          type: "node.updateStyle",
          params: { nodeId: node.id, target: "base", set: { width: w, height: h }, unset: [] },
        },
      ],
      { label: "Show at drawing scale" },
    );
  const save = () =>
    saveExport(new Blob([writeDxf(d).text], { type: "image/vnd.dxf" }), `${asset.name}.dxf`, {
      doc: store.getState().doc,
    });
  return (
    <PanelSection id="drafting" title="Technical drawing">
      <Row label="Scale">
        <ScaleField
          unit={d.unit}
          value={d.scale}
          onChange={(scale) =>
            new DraftSession(store, asset.id, d).commit(
              "Change scale",
              { set: [], remove: [] },
              { sheet: { scale }, key: "scale" },
            )
          }
        />
      </Row>
      <div className="dr-readout">
        <span>On paper</span>
        <output>
          {Math.round(width / PX_PER_MM)} × {Math.round(height / PX_PER_MM)} mm
        </output>
      </div>
      {true_ ? null : (
        <div className="dr-readout">
          <span>Shown at {formatScale(d.scale / k, "mm")}</span>
          <Button onPress={reset}>Reset</Button>
        </div>
      )}
      <Row>
        <Button onPress={() => store.getState().editVector(asset.id)}>Edit drawing</Button>
        <Button onPress={() => void save()}>Export DXF</Button>
      </Row>
    </PanelSection>
  );
}
