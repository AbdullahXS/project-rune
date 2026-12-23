/** Auto layout drawn as it looks: direction, a 3x3 alignment grid, wrapping and sizing. */
import type { StyleProps } from "@rune/document";
import { ArrowDown, ArrowRight, WrapText } from "lucide-react";
import { ToggleButton } from "react-aria-components";
import { Button, Segmented } from "../../ui/primitives.tsx";
import { useStyleCtx } from "./style-context.tsx";

const AT = ["flex-start", "center", "flex-end"] as const;
const NAMES = [
  ["Top", "Middle", "Bottom"],
  ["left", "centre", "right"],
] as const;

export function AutoLayout() {
  const ctx = useStyleCtx();
  const read = (key: keyof StyleProps) => ctx.resolve(key).value;
  const apply = (set: StyleProps, label: string) => ctx.apply({ set }, label, "auto-layout");
  const display = read("display");
  if (display !== "flex" && display !== "inline-flex") {
    return (
      <Button
        onPress={() => apply({ display: "flex", flexDirection: "column", gap: 16 }, "Auto layout")}
      >
        Add auto layout
      </Button>
    );
  }
  const column = String(read("flexDirection") ?? "row").startsWith("column");
  const justify = read("justifyContent") ?? "flex-start";
  const align = read("alignItems") ?? "stretch";
  return (
    <div className="auto-layout">
      <Segmented<"row" | "column">
        label="Layout direction"
        iconOnly
        value={column ? "column" : "row"}
        onChange={(flexDirection) => apply({ flexDirection }, "Direction")}
        options={[
          { id: "row", label: "Horizontal", icon: ArrowRight },
          { id: "column", label: "Vertical", icon: ArrowDown },
        ]}
      />
      <ToggleButton
        className="btn btn-icon"
        aria-label="Wrap onto new lines"
        isSelected={read("flexWrap") === "wrap"}
        onChange={(on) => apply({ flexWrap: on ? "wrap" : "nowrap" }, "Wrap")}
      >
        <WrapText size={16} aria-hidden />
      </ToggleButton>
      <fieldset className="align-grid" aria-label="Alignment">
        {AT.map((v, row) =>
          AT.map((h, col) => {
            // The main axis follows the direction, the cross axis is the other one.
            const [main, cross] = column ? [v, h] : [h, v];
            return (
              <button
                key={`${v}-${h}`}
                type="button"
                aria-label={`${NAMES[0][row]} ${NAMES[1][col]}`}
                aria-pressed={justify === main && align === cross}
                onClick={() => apply({ justifyContent: main, alignItems: cross }, "Alignment")}
              />
            );
          }),
        )}
      </fieldset>
    </div>
  );
}

/** Hug the content, fill the parent, or keep the size the element has now. */
export function SizingRow({ axis }: { axis: "width" | "height" }) {
  const ctx = useStyleCtx();
  const value = ctx.resolve(axis).value;
  const current =
    value === undefined || value === "auto" ? "hug" : value === "100%" ? "fill" : "fixed";
  return (
    <div className="simple-row">
      <span className="field-label">{axis === "width" ? "Horizontal" : "Vertical"}</span>
      <Segmented<"hug" | "fill" | "fixed">
        label={`${axis} sizing`}
        value={current}
        onChange={(mode) => {
          if (mode === "hug") ctx.apply({ unset: [axis] }, "Hug content", axis);
          else {
            const size = mode === "fill" ? "100%" : typeof value === "number" ? value : 240;
            ctx.apply({ set: { [axis]: size } }, mode === "fill" ? "Fill" : "Fixed size", axis);
          }
        }}
        options={[
          { id: "hug", label: "Hug" },
          { id: "fill", label: "Fill" },
          { id: "fixed", label: "Fixed" },
        ]}
      />
    </div>
  );
}
