/** Everything about type: advanced panel and the guided version of it. */
import { PanelSection } from "../../controls/index.tsx";
import { TextFlowRows } from "../extra-rows.tsx";
import { ColorRow, EnumRow, NumberRow, opts, RareRows, TokenRow } from "../fields.tsx";
import { useStyleCtx } from "../style-context.tsx";
import { Choices, one } from "./choices.tsx";

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => ({
  value: String(w),
  label: String(w),
}));

export function TextPanel() {
  const ctx = useStyleCtx();
  return (
    <PanelSection id="typography" title="Typography">
      <TokenRow label="Text style" prop="textStyle" group="text" />
      <TokenRow label="Font" prop="fontFamily" group="font" />
      <NumberRow label="Size" prop="fontSize" rules={{ min: 6, max: 400 }} unit="px" />
      <EnumRow label="Weight" prop="fontWeight" options={WEIGHTS} />
      <NumberRow label="Line height" prop="lineHeight" rules={{ min: 0.5, max: 4 }} step={0.1} />
      <NumberRow
        label="Letter spacing"
        prop="letterSpacing"
        rules={{ min: -0.2, max: 1 }}
        step={0.01}
        unit="em"
      />
      <EnumRow
        label="Align"
        prop="textAlign"
        options={opts(["left", "center", "right", "justify"])}
      />
      <EnumRow
        label="Transform"
        prop="textTransform"
        options={opts(["none", "uppercase", "lowercase", "capitalize"])}
      />
      <EnumRow
        label="Decoration"
        prop="textDecoration"
        options={opts(["none", "underline", "line-through"])}
      />
      <EnumRow label="Style" prop="fontStyle" options={opts(["normal", "italic"])} />
      <ColorRow label="Colour" prop="color" />
      {ctx.mode === "advanced" ? (
        <RareRows id="typography">
          <TextFlowRows />
        </RareRows>
      ) : null}
    </PanelSection>
  );
}

export function TextGuided() {
  return (
    <>
      <Choices
        label="Text size"
        keys={["fontSize"]}
        choices={one("fontSize", [
          ["Auto", undefined],
          ["S", 14],
          ["M", 18],
          ["L", 28],
          ["XL", 48],
        ])}
      />
      <Choices
        label="Weight"
        keys={["fontWeight"]}
        choices={one("fontWeight", [
          ["Auto", undefined],
          ["Regular", 400],
          ["Bold", 700],
        ])}
      />
      <Choices
        label="Align"
        keys={["textAlign"]}
        choices={one("textAlign", [
          ["Left", "left"],
          ["Center", "center"],
          ["Right", "right"],
        ])}
      />
      <ColorRow label="Colour" prop="color" />
    </>
  );
}
