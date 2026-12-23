/** The fill of the selection: a solid colour, or a gradient with its own stops. */
import type { Gradient, VectorNode, VisualDNA } from "@rune/document";
import { defaultGradient, gradientCss } from "@rune/graphics";
import { Plus, X } from "lucide-react";
import { Button, IconButton } from "../../ui/primitives.tsx";
import { ColorPicker } from "../inspector/fields.tsx";
import { colorOf } from "./Artwork.tsx";
import type { Paint, StylePatch } from "./model.ts";

type Kind = "solid" | "linear" | "radial";
const KINDS: [Kind, string][] = [
  ["solid", "Solid"],
  ["linear", "Linear"],
  ["radial", "Radial"],
];

export function FillControls({
  node,
  dna,
  onChange,
  onError,
}: {
  node: VectorNode;
  dna: VisualDNA;
  onChange(patch: StylePatch, label: string, coalesce?: string): void;
  onError(message: string | null): void;
}) {
  const gradient = node.fillGradient;
  const kind: Kind = gradient?.type ?? "solid";
  const colour = (paint: Paint) => colorOf(dna, paint, "transparent");

  const set = (next: Gradient, coalesce?: string) =>
    onChange(
      // The first colour doubles as the solid fill for anything that cannot draw gradients.
      { fillGradient: next, fill: next.stops[0]!.color },
      "Change gradient",
      coalesce,
    );
  const choose = (next: Kind) => {
    if (next === "solid") onChange({ fillGradient: undefined }, "Solid fill");
    else set({ ...(gradient ?? defaultGradient(node.fill)), type: next });
  };
  const stop = (index: number, patch: Partial<Gradient["stops"][number]>, coalesce?: string) =>
    gradient &&
    set(
      {
        ...gradient,
        stops: gradient.stops.map((s, i) => (i === index ? { ...s, ...patch } : s)),
      },
      coalesce,
    );

  return (
    <div className="ve-paint">
      <div className="ve-paint-head">
        <span>Fill</span>
        <Button
          variant="ghost"
          aria-label="No fill"
          onPress={() => onChange({ fill: "none", fillGradient: undefined }, "Remove fill")}
        >
          None
        </Button>
      </div>
      <fieldset className="ve-kinds" aria-label="Fill type">
        {KINDS.map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => kind !== value && choose(value)}
          >
            {text}
          </button>
        ))}
      </fieldset>
      {gradient ? (
        <div className="ve-gradient">
          <div
            className="ve-gradient-bar"
            style={{ background: gradientCss({ ...gradient, type: "linear", angle: 90 }, colour) }}
            aria-hidden
          />
          {gradient.type === "linear" ? (
            <label className="ve-field">
              <span>Angle {Math.round(gradient.angle ?? 180)}°</span>
              <input
                type="range"
                min={0}
                max={360}
                step={1}
                value={gradient.angle ?? 180}
                onChange={(e) =>
                  set({ ...gradient, angle: Number(e.target.value) }, "gradient-angle")
                }
              />
            </label>
          ) : null}
          <ol className="ve-stops">
            {gradient.stops.map((s, i) => (
              // Stops have no identity of their own; their order is their identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={i}>
                <details>
                  <summary>
                    <span
                      className="ve-swatch"
                      style={{ background: colour(s.color) }}
                      aria-hidden
                    />
                    Colour {i + 1}
                  </summary>
                  <ColorPicker
                    label={`Gradient colour ${i + 1}`}
                    value={s.color}
                    onPick={(color) => stop(i, { color: color as Gradient["stops"][0]["color"] })}
                    onError={onError}
                  />
                </details>
                <input
                  className="input"
                  type="number"
                  min={0}
                  max={100}
                  aria-label={`Position of colour ${i + 1} in percent`}
                  value={s.at}
                  onChange={(e) =>
                    stop(
                      i,
                      { at: Math.min(100, Math.max(0, Number(e.target.value) || 0)) },
                      `gradient-stop-${i}`,
                    )
                  }
                />
                <IconButton
                  icon={X}
                  label={`Remove colour ${i + 1}`}
                  isDisabled={gradient.stops.length <= 2}
                  onPress={() =>
                    set({ ...gradient, stops: gradient.stops.filter((_, n) => n !== i) })
                  }
                />
              </li>
            ))}
          </ol>
          <Button
            isDisabled={gradient.stops.length >= 8}
            onPress={() => {
              const last = gradient.stops.at(-1)!;
              const before = gradient.stops.at(-2)!;
              set({
                ...gradient,
                stops: [
                  ...gradient.stops.slice(0, -1),
                  { color: last.color, at: Math.round((before.at + last.at) / 2) },
                  last,
                ],
              });
            }}
          >
            <Plus size={14} aria-hidden /> Add colour
          </Button>
        </div>
      ) : (
        <ColorPicker
          label="Fill"
          value={node.fill === "none" ? undefined : (node.fill as never)}
          onPick={(value) => onChange({ fill: value as Paint }, "Change fill")}
          onError={onError}
        />
      )}
    </div>
  );
}
