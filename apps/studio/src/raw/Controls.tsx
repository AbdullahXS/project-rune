/** Everything that can be set, in the order photographers work: light, colour, detail, lens. */
import { HUES, type HueName, NEUTRAL, type Settings } from "@rune/raw";
import { Pipette, RotateCcw, WandSparkles } from "lucide-react";
import { useState } from "react";
import { Radio, RadioGroup } from "react-aria-components";
import { IconAction, IconToggle, PanelSection } from "../editor/controls/index.tsx";
import { SwitchRow } from "../editor/inspector/words.tsx";
import { Amount } from "../editor/vector/Amount.tsx";
import { Segmented } from "../ui/primitives.tsx";
import { CurveField } from "./CurveField.tsx";
import type { RawFacts } from "./protocol.ts";

const COOL_WARM = "linear-gradient(to right, #4d8dff, #f4f1ea 50%, #ffb03b)";
const GREEN_MAGENTA = "linear-gradient(to right, #3fb553, #f1f1f1 50%, #d455c8)";
/** The ranges of hue as they look. */
const SHOWN: Record<HueName, string> = {
  red: "oklch(0.63 0.22 27)",
  orange: "oklch(0.72 0.17 57)",
  yellow: "oklch(0.85 0.16 100)",
  green: "oklch(0.68 0.17 143)",
  aqua: "oklch(0.75 0.12 195)",
  blue: "oklch(0.6 0.18 257)",
  purple: "oklch(0.58 0.2 305)",
  magenta: "oklch(0.65 0.22 350)",
};
/** Warmth is felt in steps of 1/kelvin, so the slider runs along that. */
const toSlider = (kelvin: number) => Math.round((1e6 / 2000 - 1e6 / kelvin) / 4.6);
const fromSlider = (v: number) => Math.round(1e6 / (1e6 / 2000 - v * 4.6) / 10) * 10;

export interface ControlsProps {
  settings: Settings;
  facts: RawFacts;
  drag: (change: Partial<Settings>) => void;
  release: () => void;
  set: (next: Settings) => void;
  picking: boolean;
  onPick: (on: boolean) => void;
  onAuto: () => void;
}

type Plain =
  "highlights" | "shadows" | "whites" | "blacks" | "contrast" | "vibrance" | "saturation";

export function Controls({
  settings: s,
  facts,
  drag,
  release,
  set,
  picking,
  onPick,
  onAuto,
}: ControlsProps) {
  const [hue, setHue] = useState<HueName>("red");
  const slider = (key: Plain, label: string) => (
    <Amount
      label={label}
      value={s[key]}
      min={-100}
      max={100}
      neutral={0}
      onChange={(v) => drag({ [key]: v })}
      onRelease={release}
    />
  );
  /** Leaves out what goes back to automatic. */
  const without = (...keys: (keyof Settings)[]): Settings =>
    Object.fromEntries(
      Object.entries(s).filter(([key]) => !keys.includes(key as keyof Settings)),
    ) as unknown as Settings;
  const kelvin = s.kelvin ?? facts.kelvin;
  const own = s.hues?.[hue] ?? { hue: 0, saturation: 0, light: 0 };
  const changed = (keys: (keyof Settings)[]) =>
    keys.some((k) => JSON.stringify(s[k]) !== JSON.stringify(NEUTRAL[k]));
  const reset = (label: string, keys: (keyof Settings)[]) =>
    changed(keys) ? (
      <IconAction
        label={`Reset ${label}`}
        icon={RotateCcw}
        onPress={() =>
          set({
            ...without(...keys),
            ...Object.fromEntries(keys.filter((k) => k in NEUTRAL).map((k) => [k, NEUTRAL[k]])),
          } as Settings)
        }
      />
    ) : null;
  return (
    <>
      <PanelSection
        id="raw-light"
        title="Light"
        actions={
          <>
            {reset("light", [
              "exposure",
              "highlights",
              "shadows",
              "whites",
              "blacks",
              "contrast",
              "look",
              "rebuild",
            ])}
            <IconAction label="Automatic" icon={WandSparkles} onPress={onAuto} />
          </>
        }
      >
        <Amount
          label="Exposure"
          value={s.exposure}
          min={-3}
          max={3}
          limits={[-5, 5]}
          step={0.05}
          neutral={0}
          onChange={(v) => drag({ exposure: v })}
          onRelease={release}
        />
        {slider("contrast", "Contrast")}
        {slider("highlights", "Highlights")}
        {slider("shadows", "Shadows")}
        {slider("whites", "Whites")}
        {slider("blacks", "Blacks")}
        <SwitchRow
          label="Rebuild burnt-out parts"
          isOn={s.rebuild}
          onChange={(rebuild) => set({ ...s, rebuild })}
        />
        <Segmented
          label="Starting point"
          value={s.look}
          onChange={(look) => set({ ...s, look })}
          options={[
            { id: "camera", label: "As the camera" },
            { id: "flat", label: "Flat" },
          ]}
        />
      </PanelSection>
      <PanelSection
        id="raw-balance"
        title="White balance"
        actions={
          <>
            {reset("white balance", ["kelvin", "tint"])}
            <IconToggle
              label="Pick something grey"
              icon={Pipette}
              isOn={picking}
              onChange={onPick}
            />
          </>
        }
      >
        <Amount
          label="Temperature"
          value={toSlider(kelvin)}
          min={0}
          max={100}
          neutral={toSlider(facts.kelvin)}
          track={COOL_WARM}
          ends={["Cool", "Warm"]}
          onChange={(v) => drag({ kelvin: fromSlider(v), tint: s.tint ?? facts.tint })}
          onRelease={release}
        />
        <Amount
          label="Kelvin"
          value={kelvin}
          min={2000}
          max={12000}
          limits={[2000, 25000]}
          step={50}
          neutral={facts.kelvin}
          onChange={(v) => drag({ kelvin: v, tint: s.tint ?? facts.tint })}
          onRelease={release}
        />
        <Amount
          label="Tint"
          value={s.tint ?? facts.tint}
          min={-100}
          max={100}
          limits={[-150, 150]}
          neutral={facts.tint}
          track={GREEN_MAGENTA}
          onChange={(v) => drag({ tint: v, kelvin })}
          onRelease={release}
        />
      </PanelSection>
      <PanelSection
        id="raw-curve"
        title="Curve"
        startOpen={false}
        actions={reset("curve", ["curve"])}
        {...(s.curve && { summary: "Changed" })}
      >
        <CurveField value={s.curve} onChange={(curve) => drag({ curve })} onRelease={release} />
      </PanelSection>
      <PanelSection
        id="raw-colour"
        title="Colour"
        actions={reset("colour", ["vibrance", "saturation", "hues"])}
      >
        {slider("vibrance", "Vibrance")}
        {slider("saturation", "Saturation")}
        <RadioGroup
          className="rw-hues"
          aria-label="Range of colour"
          orientation="horizontal"
          value={hue}
          onChange={(v) => setHue(v as HueName)}
        >
          {HUES.map((name) => (
            <Radio
              key={name}
              value={name}
              className="rw-hue"
              aria-label={`${name[0]?.toUpperCase()}${name.slice(1)}`}
              style={{ background: SHOWN[name] }}
              data-changed={s.hues?.[name] ? "" : undefined}
            />
          ))}
        </RadioGroup>
        {(["hue", "saturation", "light"] as const).map((key) => (
          <Amount
            key={key}
            label={
              `${hue[0]?.toUpperCase()}${hue.slice(1)} ` +
              { hue: "hue", saturation: "strength", light: "brightness" }[key]
            }
            value={own[key]}
            min={-100}
            max={100}
            neutral={0}
            onChange={(v) => drag({ hues: { ...s.hues, [hue]: { ...own, [key]: v } } })}
            onRelease={release}
          />
        ))}
      </PanelSection>
      <PanelSection
        id="raw-detail"
        title="Detail"
        actions={reset("detail", ["sharpen", "noise", "colourNoise"])}
      >
        <Amount
          label="Sharpen"
          value={s.sharpen}
          min={0}
          max={100}
          neutral={NEUTRAL.sharpen}
          onChange={(v) => drag({ sharpen: v })}
          onRelease={release}
        />
        <Amount
          label="Remove noise"
          value={s.noise ?? facts.noise}
          min={0}
          max={100}
          neutral={facts.noise}
          onChange={(v) => drag({ noise: v })}
          onRelease={release}
        />
        <Amount
          label="Remove coloured noise"
          value={s.colourNoise ?? facts.colourNoise}
          min={0}
          max={100}
          neutral={facts.colourNoise}
          onChange={(v) => drag({ colourNoise: v })}
          onRelease={release}
        />
      </PanelSection>
      {facts.distortion || facts.shading ? (
        <PanelSection id="raw-lens" title="Lens">
          {facts.distortion ? (
            <SwitchRow
              label="Straighten, no colour fringes"
              isOn={s.distortion}
              onChange={(distortion) => set({ ...s, distortion })}
            />
          ) : null}
          {facts.shading ? (
            <SwitchRow
              label="Even corners"
              isOn={s.shading}
              onChange={(shading) => set({ ...s, shading })}
            />
          ) : null}
        </PanelSection>
      ) : null}
    </>
  );
}
