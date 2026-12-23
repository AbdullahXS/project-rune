/** Fill, border and effects. */
import type { StyleProps } from "@rune/document";
import { useState } from "react";
import { Button } from "../../../ui/primitives.tsx";
import { PanelSection } from "../../controls/index.tsx";
import { BackgroundImageRow, EffectRows, PerSideRows } from "../extra-rows.tsx";
import {
  ColorRow,
  EnumRow,
  LengthRow,
  NumberRow,
  opts,
  PropRow,
  RADIUS_RULES,
  RareRows,
} from "../fields.tsx";
import { type Gradient, GradientEditor } from "../GradientEditor.tsx";
import { ShadowField } from "../ShadowField.tsx";
import { useStyleCtx } from "../style-context.tsx";
import { listTokens } from "../tokens-list.ts";
import { Choices, one } from "./choices.tsx";

function GradientRow() {
  const ctx = useStyleCtx();
  const r = ctx.resolve("backgroundGradient");
  return (
    <PropRow label="Gradient" keys={["backgroundGradient"]} wide>
      {(h) => (
        <GradientEditor
          value={r.state === "unset" ? undefined : (r.value as Gradient)}
          onChange={(next) => h.run({ set: { backgroundGradient: next } as StyleProps })}
        />
      )}
    </PropRow>
  );
}

export function FillPanel() {
  return (
    <PanelSection id="fill" title="Fill">
      <ColorRow label="Background" prop="backgroundColor" />
      <GradientRow />
      <BackgroundImageRow />
    </PanelSection>
  );
}

const CORNERS = [
  ["Top left", "borderTopLeftRadius"],
  ["Top right", "borderTopRightRadius"],
  ["Bottom right", "borderBottomRightRadius"],
  ["Bottom left", "borderBottomLeftRadius"],
] as const;

function Corners() {
  const ctx = useStyleCtx();
  const [open, setOpen] = useState(() =>
    CORNERS.some(([, prop]) => ctx.resolve(prop).state === "set"),
  );
  return (
    <>
      <Button variant="ghost" aria-expanded={open} onPress={() => setOpen(!open)}>
        Each corner
      </Button>
      {open
        ? CORNERS.map(([label, prop]) => (
            <LengthRow
              key={prop}
              label={label}
              prop={prop}
              rules={RADIUS_RULES}
              tokenGroup="radius"
            />
          ))
        : null}
    </>
  );
}

export function BorderPanel() {
  return (
    <PanelSection id="border" title="Border" startOpen={false}>
      <NumberRow
        label="Border width"
        short="Width"
        prop="borderWidth"
        rules={{ min: 0, max: 64 }}
        unit="px"
      />
      <EnumRow
        label="Border style"
        short="Style"
        prop="borderStyle"
        options={opts(["none", "solid", "dashed", "dotted"])}
      />
      <ColorRow label="Border colour" short="Colour" prop="borderColor" />
      <LengthRow label="Radius" prop="borderRadius" rules={RADIUS_RULES} tokenGroup="radius" />
      <Corners />
      <PerSideRows />
    </PanelSection>
  );
}

export function EffectsPanel() {
  return (
    <PanelSection id="effects" title="Effects" startOpen={false}>
      <ShadowField />
      <NumberRow label="Opacity" prop="opacity" rules={{ min: 0, max: 100 }} scale={100} unit="%" />
      <RareRows id="effects">
        <EffectRows />
      </RareRows>
    </PanelSection>
  );
}

export const FillGuided = () => <ColorRow label="Background" prop="backgroundColor" />;

export function BorderGuided() {
  return (
    <Choices
      label="Corners"
      keys={["borderRadius"]}
      choices={one("borderRadius", [
        ["Square", 0],
        ["Soft", 8],
        ["Round", 999],
      ])}
    />
  );
}

export function EffectsGuided() {
  const shadows = listTokens(useStyleCtx().dna, "shadow");
  const soft = shadows[0];
  const strong = shadows.length > 1 ? shadows.at(-1) : undefined;
  if (!soft) return null;
  return (
    <Choices
      label="Shadow"
      keys={["boxShadow"]}
      choices={one("boxShadow", [
        ["None", undefined],
        ["Soft", { token: soft.path }],
        ...(strong ? [["Strong", { token: strong.path }] as [string, unknown]] : []),
      ])}
    />
  );
}
