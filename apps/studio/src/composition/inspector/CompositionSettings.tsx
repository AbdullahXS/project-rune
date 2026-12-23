import type { Composition } from "@rune/document";
import { useState } from "react";
import { useSession } from "../context.tsx";
import { ColorField, NumberField } from "../ValueFields.tsx";
import { Line, Section, Toggle } from "./parts.tsx";

export function CompositionSettings({ comp }: { comp: Composition }) {
  const session = useSession();
  const [error, setError] = useState<string | null>(null);
  const op = (set: Record<string, unknown>) =>
    ({ type: "composition.update", params: { compositionId: comp.id, set } }) as const;
  const update = (set: Record<string, unknown>) =>
    setError(session.run([op(set)], "Composition settings", `comp:${Object.keys(set)}`));
  const field = (
    label: string,
    key: "width" | "height" | "fps" | "duration",
    min: number,
    max: number,
    unit?: string,
  ) => (
    <Line label={label}>
      <NumberField
        label={label}
        value={comp[key]}
        min={min}
        max={max}
        unit={unit}
        onValue={(v, edit) => {
          const next = key === "width" || key === "height" ? Math.round(v) : v;
          edit.apply([op({ [key]: next })], `comp:${key}`);
        }}
      />
    </Line>
  );
  const blur = comp.motionBlur;
  return (
    <Section label="Composition" title="Composition">
      <Line label="Name">
        <input
          key={comp.name}
          className="input"
          aria-label="Composition name"
          defaultValue={comp.name}
          maxLength={120}
          onBlur={(e) => {
            const name = e.target.value.trim();
            if (name && name !== comp.name) update({ name });
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      </Line>
      {field("Width", "width", 16, 16384, "px")}
      {field("Height", "height", 16, 16384, "px")}
      {field("Frame rate", "fps", 1, 240, "fps")}
      {field("Duration", "duration", 0.1, 36000, "s")}
      <Line label="Background">
        <ColorField
          label="Background"
          value={comp.background}
          onValue={(v, edit) => edit.apply([op({ background: v })], "comp:background")}
        />
      </Line>
      <Line label="Motion blur">
        <Toggle
          label="Motion blur"
          value={blur.enabled}
          onChange={(enabled) => update({ motionBlur: { ...blur, enabled } })}
        />
      </Line>
      {blur.enabled ? (
        <>
          <Line label="Shutter">
            <NumberField
              label="Shutter angle"
              value={blur.shutter}
              min={1}
              max={720}
              unit="°"
              onValue={(shutter, edit) =>
                edit.apply([op({ motionBlur: { ...blur, shutter } })], "comp:shutter")
              }
            />
          </Line>
          <Line label="Samples">
            <NumberField
              label="Motion blur samples"
              value={blur.samples}
              min={2}
              max={256}
              onValue={(v, edit) =>
                edit.apply(
                  [op({ motionBlur: { ...blur, samples: Math.round(v) } })],
                  "comp:samples",
                )
              }
            />
          </Line>
        </>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </Section>
  );
}
