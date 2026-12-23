/** The fill of the selection: a solid colour, or a gradient with its own stops. */
import type { Gradient, VectorNode, VisualDNA } from "@rune/document";
import { defaultGradient, gradientCss } from "@rune/graphics";
import { Plus, X } from "lucide-react";
import { useRef } from "react";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import { ColourPanel } from "../colour/ColourPanel.tsx";
import { ColorPicker } from "../inspector/fields.tsx";
import { Amount } from "./Amount.tsx";
import { colorOf } from "./Artwork.tsx";
import type { Paint, StylePatch } from "./model.ts";

type Kind = "none" | "solid" | "linear" | "radial";
const KINDS: { id: Kind; label: string }[] = [
  { id: "none", label: "None" },
  { id: "solid", label: "Solid" },
  { id: "linear", label: "Linear" },
  { id: "radial", label: "Radial" },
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
  const kind: Kind = gradient?.type ?? (node.fill === "none" ? "none" : "solid");
  const colour = (paint: Paint) => colorOf(dna, paint, "transparent");
  const bar = useRef<HTMLDivElement>(null);
  const last = useRef<Paint | undefined>(node.fill === "none" ? undefined : node.fill);
  if (node.fill !== undefined && node.fill !== "none") last.current = node.fill;

  const set = (next: Gradient, coalesce?: string) =>
    onChange(
      // The first colour doubles as the solid fill for anything that cannot draw gradients.
      { fillGradient: next, fill: next.stops[0]!.color },
      "Change gradient",
      coalesce,
    );
  const choose = (next: Kind) => {
    if (next === kind) return;
    if (next === "none") onChange({ fill: "none", fillGradient: undefined }, "Remove fill");
    else if (next === "solid") {
      onChange({ fillGradient: undefined, fill: last.current ?? "#000000" }, "Solid fill");
    } else set({ ...(gradient ?? defaultGradient(last.current)), type: next });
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
      <Segmented label="Fill type" value={kind} options={KINDS} onChange={choose} />
      {gradient ? (
        <div className="ve-gradient">
          <div
            ref={bar}
            className="ve-gradient-bar"
            style={{ background: gradientCss({ ...gradient, type: "linear", angle: 90 }, colour) }}
          >
            {gradient.stops.map((s, i) => (
              <button
                // biome-ignore lint/suspicious/noArrayIndexKey: stops are identified by their order
                key={i}
                type="button"
                className="ve-stop"
                aria-label={`Position of colour ${i + 1}, ${s.at}%`}
                style={{ left: `${s.at}%`, background: colour(s.color) }}
                onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                onPointerMove={(e) => {
                  const box = bar.current?.getBoundingClientRect();
                  if (e.buttons !== 1 || !box) return;
                  const at = Math.round(((e.clientX - box.left) / box.width) * 100);
                  stop(i, { at: Math.min(100, Math.max(0, at)) }, `gradient-stop-${i}`);
                }}
                onKeyDown={(e) => {
                  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
                  if (!by) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const at = s.at + by * (e.shiftKey ? 10 : 1);
                  stop(i, { at: Math.min(100, Math.max(0, at)) }, `gradient-stop-${i}`);
                }}
              />
            ))}
          </div>
          {gradient.type === "linear" ? (
            <Amount
              label="Angle"
              value={gradient.angle ?? 180}
              min={0}
              max={360}
              unit="°"
              onChange={(angle) => set({ ...gradient, angle }, "gradient-angle")}
            />
          ) : null}
          <ol className="ve-stops">
            {gradient.stops.map((s, i) => (
              // Stops have no identity of their own; their order is their identity.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              <li key={i}>
                <ColorPicker
                  label={`Gradient colour ${i + 1}`}
                  value={s.color}
                  onPick={(color) => stop(i, { color: color as Gradient["stops"][0]["color"] })}
                  onError={onError}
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
              const end = gradient.stops.at(-1)!;
              const before = gradient.stops.at(-2)!;
              set({
                ...gradient,
                stops: [
                  ...gradient.stops.slice(0, -1),
                  { color: end.color, at: Math.round((before.at + end.at) / 2) },
                  end,
                ],
              });
            }}
          >
            <Plus size={14} aria-hidden /> Add colour
          </Button>
        </div>
      ) : kind === "solid" ? (
        <ColourPanel
          label="Fill"
          value={node.fill as never}
          none={false}
          onPick={(value) => onChange({ fill: value as Paint }, "Change fill")}
          onError={onError}
        />
      ) : null}
    </div>
  );
}
