/** Areas of overlapping shapes on the canvas: drag across them to unite, with Alt to remove. */
import type { VectorAsset } from "@rune/document";
import type { Point } from "@rune/graphics";
import { Button } from "../../ui/primitives.tsx";
import { PanelSection } from "../controls/index.tsx";
import { nodeLabel } from "./labels.ts";
import type { Builder } from "./use-build.ts";
import "./lines.css";

interface Dragging {
  move(p: Point, e: { altKey: boolean; clientX: number; clientY: number }): void;
  end(): void;
}

const regionAt = (x: number, y: number): number | null => {
  for (const el of document.elementsFromPoint(x, y)) {
    const at = el.getAttribute("data-region");
    if (at !== null) return Number(at);
  }
  return null;
};

export function BuildTool({
  builder,
  asset,
  matrix,
  onBegin,
}: {
  builder: Builder;
  asset: VectorAsset;
  /** From the shapes' parent to the artwork. */
  matrix: readonly number[];
  onBegin: (e: React.PointerEvent, drag: Dragging) => void;
}) {
  const { regions, chosen, swept } = builder;
  const begin = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    let list = [index];
    let remove = e.altKey;
    let last = { x: e.clientX, y: e.clientY };
    if (e.shiftKey) {
      // Shift collects areas that do not lie side by side.
      builder.setChosen(
        chosen.includes(index) ? chosen.filter((i) => i !== index) : [...chosen, index],
      );
      return;
    }
    builder.sweep({ list, remove });
    onBegin(e, {
      move(_, ev) {
        const next = { x: ev.clientX, y: ev.clientY };
        const steps = Math.min(200, Math.ceil(Math.hypot(next.x - last.x, next.y - last.y) / 4));
        for (let i = 1; i <= steps; i++) {
          // A quick drag skips pixels, but no area on its way.
          const k = i / steps;
          const hit = regionAt(last.x + (next.x - last.x) * k, last.y + (next.y - last.y) * k);
          if (hit !== null && !list.includes(hit)) list = [...list, hit];
        }
        last = next;
        remove = ev.altKey;
        builder.sweep({ list, remove });
      },
      end: () => builder.build(remove ? "remove" : "unite", [...new Set([...chosen, ...list])]),
    });
  };
  const nameOf = (index: number) => {
    const members = regions[index]?.members.map((id) => {
      const node = asset.nodes[id];
      return node ? nodeLabel(node) : "";
    });
    return `Area ${index + 1} of ${regions.length}, ${
      members?.length ? `in ${members.join(" and ")}` : "gap"
    }`;
  };
  return (
    <g transform={`matrix(${matrix.join(" ")})`}>
      {regions.map((region, i) => (
        // biome-ignore lint/a11y/useSemanticElements: an SVG shape cannot be a checkbox element
        <path
          // biome-ignore lint/suspicious/noArrayIndexKey: areas are identified by position
          key={i}
          className="bt-region"
          data-region={i}
          data-on={swept?.list.includes(i) || chosen.includes(i) || undefined}
          data-remove={(swept?.remove && swept.list.includes(i)) || undefined}
          d={region.d}
          tabIndex={0}
          role="checkbox"
          aria-checked={chosen.includes(i)}
          aria-label={nameOf(i)}
          onPointerDown={(e) => begin(e, i)}
          onKeyDown={(e) => {
            const all = chosen.includes(i) ? chosen : [...chosen, i];
            if (e.key === " ") {
              builder.setChosen(chosen.includes(i) ? chosen.filter((c) => c !== i) : all);
            } else if (e.key === "Enter") builder.build("unite", all);
            else if (e.key === "Delete" || e.key === "Backspace") builder.build("remove", all);
            else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
      ))}
    </g>
  );
}

export function BuildSection({ builder }: { builder: Builder }) {
  const { regions, chosen } = builder;
  return (
    <PanelSection
      id="ve-build"
      title="Shape builder"
      summary={`${chosen.length} of ${regions.length}`}
    >
      <div className="sf-actions">
        <Button isDisabled={chosen.length === 0} onPress={() => builder.build("unite")}>
          Unite
        </Button>
        <Button isDisabled={chosen.length === 0} onPress={() => builder.build("remove")}>
          Remove
        </Button>
      </div>
      <Button
        isDisabled={regions.length === 0}
        onPress={() =>
          builder.setChosen(chosen.length === regions.length ? [] : regions.map((_, i) => i))
        }
      >
        {chosen.length > 0 && chosen.length === regions.length ? "Choose none" : "Choose all"}
      </Button>
    </PanelSection>
  );
}
