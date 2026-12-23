import {
  type Composition,
  createFluidSource,
  type FluidSource,
  type LayerOf,
} from "@rune/document";
import { Eye, EyeOff, Plus, RefreshCw, Trash2 } from "lucide-react";
import { IconButton } from "../../ui/primitives.tsx";
import { Line, Section, Select, Toggle } from "../inspector/parts.tsx";
import { newSeed } from "../type-edits.ts";
import { useLayerFields } from "./fields.tsx";
import { givers } from "./ParticlesSection.tsx";
import { ColorRamp } from "./RampFields.tsx";

type Own = { comp: Composition; layer: LayerOf<"fluid"> };

/** Cells along the longer side. */
const DETAIL = [
  [192, "Low"],
  [384, "Medium"],
  [640, "High"],
  [1024, "Highest"],
] as const;

export function FluidSection({ comp, layer }: Own) {
  const p = layer.props;
  const { set, op, rows, number, disabled } = useLayerFields(comp, layer);
  const details = DETAIL.some(([v]) => v === p.detail)
    ? DETAIL
    : [...DETAIL, [p.detail, `${p.detail} cells`] as const];
  return (
    <>
      <Section
        label="Sources"
        title="Sources"
        actions={
          <IconButton
            icon={Plus}
            label="Add source"
            isDisabled={disabled || p.sources.length >= 16}
            onPress={() =>
              set(
                "sources",
                [...p.sources, createFluidSource({ name: nextName(p.sources) })],
                "Add source",
              )
            }
          />
        }
      >
        {p.sources.map((s) => (
          <Source key={s.id} comp={comp} layer={layer} source={s} />
        ))}
      </Section>

      <Section
        label="Flow"
        title="Flow"
        actions={
          <IconButton
            icon={RefreshCw}
            label="New pattern"
            isDisabled={disabled}
            onPress={() => set("seed", newSeed(p.seed), "New pattern")}
          />
        }
      >
        {rows("lift", "wind", "swirl", "turbulence", "fade", "cool", "slow")}
        <Line label="Walls">
          <Toggle
            label="Walls"
            value={Boolean(p.walls)}
            onChange={(v) => set("walls", v || undefined, "Walls")}
            disabled={disabled}
          />
        </Line>
        <Select
          label="Detail"
          value={String(p.detail)}
          options={details.map(([v, text]) => [String(v), text] as const)}
          onChange={(v) => set("detail", Number(v), "Detail")}
          disabled={disabled}
        />
        {number("prewarm", "Run before", p.prewarm ?? 0, {
          min: 0,
          max: 36000,
          step: 0.1,
          unit: "s",
        })}
        {number("width", "Width", p.width, { min: 16, max: 16384, whole: true })}
        {number("height", "Height", p.height, { min: 16, max: 16384, whole: true })}
      </Section>

      <Section label="Smoke look" title="Look">
        <Select
          label="Colour by"
          value={p.look.by}
          options={[
            ["density", "Density"],
            ["heat", "Heat"],
          ]}
          onChange={(v) => set("look.by", v, "Colour by")}
          disabled={disabled}
        />
        <ColorRamp
          label="Colours"
          stops={p.look.colors}
          disabled={disabled}
          onValue={(v) => [op("look.colors", v)]}
        />
        {rows("look.cover", "look.glow")}
        <Line label="Side light">
          <Toggle
            label="Side light"
            value={Boolean(p.look.light)}
            onChange={(v) =>
              set(
                "look.light",
                v
                  ? { direction: { v: -60 }, amount: { v: 0.7 }, color: { v: "#ffffff" } }
                  : undefined,
                "Side light",
              )
            }
            disabled={disabled}
          />
        </Line>
        {rows("look.light.direction", "look.light.amount", "look.light.color")}
      </Section>
    </>
  );
}

function nextName(sources: readonly FluidSource[]) {
  let n = sources.length + 1;
  while (sources.some((s) => s.name === `Source ${n}`)) n++;
  return `Source ${n}`;
}

function Source({ comp, layer, source: s }: Own & { source: FluidSource }) {
  const { set, rows, disabled } = useLayerFields(comp, layer);
  const at = `sources.${s.id}`;
  return (
    <div className="ci-item" data-off={s.off || undefined}>
      <div className="ci-item-head">
        <span className="ci-item-name">{s.name}</span>
        <IconButton
          icon={s.off ? EyeOff : Eye}
          label={s.off ? `Turn on ${s.name}` : `Turn off ${s.name}`}
          isDisabled={disabled}
          onPress={() => set(`${at}.off`, s.off ? undefined : true, "Source")}
        />
        <IconButton
          icon={Trash2}
          label={`Remove ${s.name}`}
          isDisabled={disabled}
          onPress={() => set(at, undefined, "Remove source")}
        />
      </div>
      <Select
        label="From"
        name={`${s.name} from`}
        value={s.layerId ?? ""}
        options={[["", "Ellipse"], ...givers(comp, layer).map((l) => [l.id, l.name] as const)]}
        onChange={(id) => set(`${at}.layerId`, id || undefined, "Source")}
        disabled={disabled}
      />
      {rows(`${at}.position`, `${at}.size`, `${at}.amount`, `${at}.heat`, `${at}.push`)}
    </div>
  );
}
