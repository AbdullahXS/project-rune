/** One point of a line's width, by its numbers. */
import type { VectorAsset } from "@rune/document";
import { profileOf } from "@rune/graphics";
import { ChevronLeft, ChevronRight, Trash2 } from "lucide-react";
import { IconAction, PanelSection, Row } from "../controls/index.tsx";
import { dropWidth, hasLine, putWidth, withProfile } from "./line-widths.ts";
import { Exact } from "./ShapeFields.tsx";

/** One width point of the line that is being edited with the width tool. */
export function WidthPointSection({
  asset,
  id,
  chosen,
  onChoose,
  commit,
}: {
  asset: VectorAsset;
  id: string;
  chosen: number | null;
  onChoose: (index: number | null) => void;
  commit: (next: VectorAsset, label: string, key?: string) => void;
}) {
  const node = asset.nodes[id];
  if (!node || !hasLine(node)) return null;
  const profile = profileOf(node);
  const index = Math.min(chosen ?? 0, profile.length - 1);
  const point = profile[index];
  if (!point) return null;
  const width = node.strokeWidth ?? 1;
  const change = (patch: Partial<typeof point>, key: string) => {
    const made = putWidth(profile, index, { ...point, ...patch });
    onChoose(made.index);
    commit(withProfile(asset, id, made.profile), "Change line width", `width-${key}`);
  };
  const both = ((point.left + point.right) / 2) * width;
  return (
    <PanelSection id="ve-width" title={`Width point ${index + 1} of ${profile.length}`}>
      <Row>
        <Exact
          label="Place along the line"
          prefix="Place"
          unit="%"
          value={point.at * 100}
          min={0}
          max={100}
          onCommit={(v) => change({ at: v / 100 }, "at")}
        />
        <Exact
          label="Width here"
          prefix="Width"
          value={both}
          min={0}
          max={width * 20}
          onCommit={(v) => {
            // The two sides keep their proportion.
            const k = both > 0 ? v / both : 0;
            change(
              both > 0
                ? { left: point.left * k, right: point.right * k }
                : { left: v / width, right: v / width },
              "both",
            );
          }}
        />
      </Row>
      <Row>
        <Exact
          label="Left of the line"
          prefix="Left"
          value={(point.left * width) / 2}
          min={0}
          max={width * 10}
          onCommit={(v) => change({ left: (v * 2) / width }, "left")}
        />
        <Exact
          label="Right of the line"
          prefix="Right"
          value={(point.right * width) / 2}
          min={0}
          max={width * 10}
          onCommit={(v) => change({ right: (v * 2) / width }, "right")}
        />
      </Row>
      <div className="sf-icons">
        <IconAction
          label="Previous width point"
          icon={ChevronLeft}
          isDisabled={index === 0}
          onPress={() => onChoose(index - 1)}
        />
        <IconAction
          label="Next width point"
          icon={ChevronRight}
          isDisabled={index === profile.length - 1}
          onPress={() => onChoose(index + 1)}
        />
        <IconAction
          label="Delete width point"
          hint="Del"
          icon={Trash2}
          onPress={() => {
            commit(withProfile(asset, id, dropWidth(profile, index)), "Delete width point");
            onChoose(null);
          }}
        />
      </div>
    </PanelSection>
  );
}
