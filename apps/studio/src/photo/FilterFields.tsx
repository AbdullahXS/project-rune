/** The filters and effects of a picture layer. They can be changed, switched off and taken away at any time. */
import { FILTER_NAMES, type Filter } from "@rune/raster/settings";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { IconAction } from "../editor/controls/index.tsx";
import { Button } from "../ui/primitives.tsx";
import { Actions, Choice, InkField, Slide, Switch } from "./fields.tsx";
import { usePhotoSession } from "./session.ts";

interface Dial {
  of: string;
  label: string;
  min: number;
  max: number;
  by?: number;
  step?: number;
  unit?: string;
}
const share = (of: string, label: string, min = 0, max = 100): Dial => ({
  of,
  label,
  min,
  max,
  by: 100,
  unit: "%",
});
const DIALS: Record<Filter["type"], Dial[]> = {
  gaussian: [{ of: "radius", label: "Radius", min: 0, max: 250, step: 0.1, unit: " px" }],
  motion: [
    { of: "angle", label: "Angle", min: -180, max: 180, unit: "°" },
    { of: "distance", label: "Distance", min: 0, max: 500, unit: " px" },
  ],
  lens: [
    { of: "radius", label: "Radius", min: 0, max: 80, step: 0.1, unit: " px" },
    share("highlights", "Bright spots"),
  ],
  unsharp: [
    share("amount", "Amount", 0, 500),
    { of: "radius", label: "Radius", min: 0.1, max: 100, step: 0.1, unit: " px" },
    { of: "threshold", label: "Threshold", min: 0, max: 255, by: 255 },
  ],
  highpass: [
    share("amount", "Amount", 0, 200),
    { of: "radius", label: "Radius", min: 0.1, max: 100, step: 0.1, unit: " px" },
  ],
  noise: [share("amount", "Amount")],
  denoise: [share("strength", "Brightness"), share("colour", "Colour")],
  median: [{ of: "radius", label: "Radius", min: 1, max: 30, unit: " px" }],
  vignette: [
    share("amount", "Amount", -100, 100),
    share("size", "Size"),
    share("softness", "Softness"),
    share("roundness", "Roundness"),
  ],
  clarity: [share("amount", "Amount", -100, 100)],
  shadow: [
    share("opacity", "Opacity"),
    { of: "size", label: "Softness", min: 0, max: 250, unit: " px" },
    { of: "distance", label: "Distance", min: 0, max: 500, unit: " px" },
    { of: "angle", label: "Light from", min: -180, max: 180, unit: "°" },
  ],
  glow: [share("opacity", "Opacity"), { of: "size", label: "Size", min: 0, max: 250, unit: " px" }],
  outline: [
    share("opacity", "Opacity"),
    { of: "size", label: "Width", min: 0, max: 250, unit: " px" },
  ],
};

const SIDES = [
  { id: "outside", label: "Outside" },
  { id: "centre", label: "Centre" },
  { id: "inside", label: "Inside" },
] as const;

export function FilterFields({
  id,
  filters,
  show,
}: {
  id: string;
  /** All of the layer; those that `show` picks are listed. */
  filters: Filter[];
  show: (f: Filter) => boolean;
}) {
  const { client } = usePhotoSession();
  const set = (next: Filter[], label: string, key?: string) =>
    client.live(`filters:${id}`, "setFilters", id, next, label, key && `${id}:${key}`);
  return (
    <>
      {filters.map((f, i) => {
        if (!show(f)) return null;
        const name = FILTER_NAMES[f.type];
        const patch = (p: object, key?: string) =>
          set(
            filters.map((o, n) => (n === i ? ({ ...o, ...p } as Filter) : o)),
            name,
            key,
          );
        const values = f as unknown as Record<string, number>;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: the same filter may be there twice
          <fieldset key={i} className="ph-filter" data-off={f.on ? undefined : ""}>
            <legend className="sr-only">{name}</legend>
            <div className="ph-filter-head">
              <span aria-hidden>{name}</span>
              <IconAction
                label={f.on ? `Hide ${name}` : `Show ${name}`}
                icon={f.on ? Eye : EyeOff}
                onPress={() => patch({ on: !f.on })}
              />
              <IconAction
                label={`Remove ${name}`}
                icon={Trash2}
                onPress={() =>
                  set(
                    filters.filter((_, n) => n !== i),
                    `Remove ${name.toLowerCase()}`,
                  )
                }
              />
            </div>
            {"color" in f ? (
              <div className="ph-choice">
                <span aria-hidden>Colour</span>
                <InkField
                  label={`${name} colour`}
                  value={f.color}
                  onChange={(color) => patch({ color })}
                />
              </div>
            ) : null}
            {f.type === "outline" ? (
              <Choice
                label="Position"
                value={f.position}
                options={SIDES}
                onChange={(position) => patch({ position })}
              />
            ) : null}
            {DIALS[f.type].map((d) => (
              <Slide
                key={d.of}
                name={`${i}-${d.of}`}
                label={d.label}
                value={values[d.of] as number}
                min={d.min}
                max={d.max}
                by={d.by ?? 1}
                step={d.step ?? 1}
                unit={d.unit ?? ""}
                neutral={Math.max(0, d.min)}
                onChange={(v, k) => patch({ [d.of]: v }, k)}
              />
            ))}
            {f.type === "noise" ? (
              <Switch label="Grey only" isOn={f.mono} onChange={(mono) => patch({ mono })} />
            ) : null}
          </fieldset>
        );
      })}
      <Actions>
        <Button onPress={() => client.send("applyFilters", id)}>Make permanent</Button>
      </Actions>
    </>
  );
}
