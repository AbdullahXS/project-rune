/** How the next screen or an overlay comes in. */
import type { ScreenTransition } from "@rune/document";
import { NumberInput, SelectField } from "./bits.tsx";

const NONE = "";
const KINDS: { value: ScreenTransition["kind"]; label: string }[] = [
  { value: "dissolve", label: "Dissolve" },
  { value: "slide", label: "Slide over" },
  { value: "push", label: "Push" },
];
const SIDES = [
  { value: "right", label: "From right" },
  { value: "left", label: "From left" },
  { value: "top", label: "From top" },
  { value: "bottom", label: "From bottom" },
];
const CURVES = [
  { value: "ease-out", label: "Slows down" },
  { value: "ease-in", label: "Speeds up" },
  { value: "ease-in-out", label: "Both" },
  { value: "linear", label: "Even" },
  { value: "ease", label: "Standard" },
];

export function TransitionFields({
  value,
  overlay = false,
  onChange,
}: {
  value: ScreenTransition | undefined;
  /** An overlay pushes nothing away. */
  overlay?: boolean;
  onChange: (next: ScreenTransition | undefined, key?: string) => void;
}) {
  return (
    <div className="nf-move">
      <SelectField
        label="Transition"
        value={value?.kind ?? NONE}
        options={[
          { value: NONE, label: "No transition" },
          ...KINDS.filter((k) => !overlay || k.value !== "push" || value?.kind === "push"),
        ]}
        onChange={(kind) =>
          onChange(
            kind === NONE
              ? undefined
              : { duration: 300, ...value, kind: kind as ScreenTransition["kind"] },
          )
        }
      />
      {value ? (
        <>
          {value.kind === "dissolve" ? null : (
            <SelectField
              label="Side"
              value={value.from ?? "right"}
              options={SIDES}
              onChange={(from) => onChange({ ...value, from: from as "right" })}
            />
          )}
          <NumberInput
            label="Duration in milliseconds"
            value={value.duration}
            min={0}
            max={5000}
            unit="ms"
            onChange={(duration) =>
              onChange({ ...value, duration: Math.round(duration) }, "duration")
            }
          />
          <SelectField
            label="Easing"
            value={value.easing ?? "ease-out"}
            options={CURVES}
            onChange={(easing) => onChange({ ...value, easing: easing as "ease-out" })}
          />
        </>
      ) : null}
    </div>
  );
}
