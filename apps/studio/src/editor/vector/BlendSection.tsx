/** Steps between chosen shapes, how many there are and the line they follow. */
import type { VectorAsset } from "@rune/document";
import { Button } from "../../ui/primitives.tsx";
import { PanelSection } from "../controls/index.tsx";
import { useEditor } from "../store-context.tsx";
import { Amount } from "./Amount.tsx";
import {
  blendParts,
  expandBlend,
  followLine,
  goodSteps,
  makeBlend,
  reverseBlend,
  straightBlend,
  withSteps,
} from "./blends.ts";
import { type Result, ungroupNodes } from "./model.ts";

export function BlendSection({
  asset,
  selected,
  onChange,
}: {
  asset: VectorAsset;
  selected: readonly string[];
  onChange: (made: Result, label: string, key?: string) => void;
}) {
  const color = useEditor((s) => s.doc.dna.color);
  const parts = blendParts(asset, selected);
  if (!parts) return null;
  const { blend, line } = parts;
  const keep = (next: VectorAsset) => ({ asset: next, ids: [...selected] });
  return (
    <PanelSection id="ve-blend" title="Blend" startOpen={Boolean(blend)}>
      {blend?.blend ? (
        <>
          {line ? (
            <Button onPress={() => onChange(followLine(asset, blend.id, line), "Blend along line")}>
              Follow the line
            </Button>
          ) : null}
          <Amount
            label="Steps"
            value={blend.blend.steps}
            min={1}
            max={40}
            limits={[1, 100]}
            step={1}
            onChange={(n) =>
              onChange(
                keep(withSteps(asset, blend.id, Math.max(1, Math.min(100, Math.round(n))))),
                "Blend steps",
                "blend-steps",
              )
            }
          />
          <div className="sf-actions">
            {blend.blend.spine ? (
              <Button onPress={() => onChange(keep(straightBlend(asset, blend.id)), "Straighten")}>
                Straighten
              </Button>
            ) : null}
            <Button onPress={() => onChange(keep(reverseBlend(asset, blend.id)), "Reverse order")}>
              Reverse order
            </Button>
            <Button onPress={() => onChange(ungroupNodes(asset, [blend.id]), "Remove blend")}>
              Remove blend
            </Button>
            <Button
              onPress={() =>
                onChange(
                  keep(
                    expandBlend(asset, blend.id, (t) => color[t.replace(/^color\./, "")]?.value),
                  ),
                  "Expand blend",
                )
              }
            >
              Expand to shapes
            </Button>
          </div>
        </>
      ) : (
        <Button
          onPress={() => onChange(makeBlend(asset, parts, goodSteps(asset, parts)), "Blend shapes")}
        >
          {line ? "Blend along the line" : "Blend shapes"}
        </Button>
      )}
    </PanelSection>
  );
}
