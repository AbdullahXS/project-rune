/** Linear and radial gradients with two to eight stops. Usable by any panel with a project store. */
import { ColorValueSchema } from "@rune/document";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import { useEditor } from "../store-context.tsx";
import { listTokens } from "./tokens-list.ts";

export type GradientColor = string | { token: string };
export interface Gradient {
  type: "linear" | "radial";
  angle?: number | undefined;
  stops: { color: GradientColor; at: number }[];
}

const HEX = /^#[0-9a-f]{6}$/i;

export function GradientEditor({
  value,
  onChange,
}: {
  value?: Gradient | undefined;
  /** `coalesce` names a continuous edit (dragging a colour), for one undo step. */
  onChange: (next: Gradient, coalesce?: string) => void;
}) {
  const dna = useEditor((s) => s.doc.dna);
  const tokens = listTokens(dna, "color");
  const [error, setError] = useState<string | null>(null);
  const hex = (color: GradientColor) =>
    typeof color === "string"
      ? color
      : (tokens.find((t) => t.path === color.token)?.swatch ?? "transparent");

  if (!value) {
    const accent = tokens.find((t) => t.key === "accent") ?? tokens[0];
    return (
      <Button
        onPress={() =>
          onChange({
            type: "linear",
            angle: 180,
            stops: [
              { color: accent ? { token: accent.path } : "#3d5afe", at: 0 },
              { color: "transparent", at: 100 },
            ],
          })
        }
      >
        Add gradient
      </Button>
    );
  }

  const stops = value.stops;
  const patch = (index: number, next: Partial<Gradient["stops"][number]>, coalesce?: string) =>
    onChange(
      { ...value, stops: stops.map((s, i) => (i === index ? { ...s, ...next } : s)) },
      coalesce,
    );
  const preview = [...stops]
    .sort((a, b) => a.at - b.at)
    .map((s) => `${hex(s.color)} ${s.at}%`)
    .join(", ");

  return (
    <div className="grad">
      <div
        className="grad-bar"
        aria-hidden
        style={{ background: `linear-gradient(90deg, ${preview})` }}
      />
      <div className="si-pair">
        <Segmented<Gradient["type"]>
          label="Gradient type"
          value={value.type}
          onChange={(type) => onChange({ ...value, type })}
          options={[
            { id: "linear", label: "Linear" },
            { id: "radial", label: "Radial" },
          ]}
        />
        {value.type === "linear" ? (
          <input
            className="input si-input"
            type="number"
            min={0}
            max={360}
            aria-label="Gradient angle"
            value={value.angle ?? 180}
            onChange={(e) => {
              const angle = Number(e.target.value);
              if (e.target.value !== "" && angle >= 0 && angle <= 360) {
                onChange({ ...value, angle }, "gradient-angle");
              }
            }}
          />
        ) : null}
      </div>
      {stops.map((stop, i) => {
        const shown = hex(stop.color);
        const name = `Stop ${i + 1}`;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: stops have no identity but their order
          <div className="grad-stop" key={i}>
            <input
              type="color"
              className="color-well"
              aria-label={`${name} colour`}
              value={HEX.test(shown) ? shown : "#000000"}
              onChange={(e) => patch(i, { color: e.target.value }, `gradient-${i}`)}
            />
            <select
              className="input si-select"
              aria-label={`${name} token`}
              value={typeof stop.color === "string" ? "" : stop.color.token}
              onChange={(e) =>
                patch(i, { color: e.target.value ? { token: e.target.value } : shown })
              }
            >
              <option value="">{typeof stop.color === "string" ? stop.color : "Custom"}</option>
              {tokens.map((t) => (
                <option key={t.path} value={t.path}>
                  {t.key}
                </option>
              ))}
            </select>
            <input
              className="input si-input grad-at"
              type="number"
              min={0}
              max={100}
              aria-label={`${name} position`}
              value={stop.at}
              onChange={(e) => {
                const at = Number(e.target.value);
                const ok = e.target.value !== "" && at >= 0 && at <= 100;
                setError(ok ? null : "A position is 0 to 100.");
                if (ok) patch(i, { at }, `gradient-at-${i}`);
              }}
            />
            <IconButton
              icon={X}
              label={`Remove ${name.toLowerCase()}`}
              isDisabled={stops.length <= 2}
              onPress={() => onChange({ ...value, stops: stops.filter((_, j) => j !== i) })}
            />
          </div>
        );
      })}
      <Button
        variant="ghost"
        isDisabled={stops.length >= 8}
        onPress={() => {
          const color = stops.at(-1)?.color ?? "#000000";
          if (ColorValueSchema.safeParse(color).success) {
            onChange({ ...value, stops: [...stops, { color, at: 100 }] });
          }
        }}
      >
        <Plus size={14} aria-hidden /> Add stop
      </Button>
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
