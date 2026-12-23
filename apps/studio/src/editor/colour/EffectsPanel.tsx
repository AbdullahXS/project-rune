/** Effects: a list to add to, reorder, hide and remove. */
import type { StyleProps } from "@rune/document";
import {
  Blend,
  CircleDashed,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  Layers2,
  type LucideIcon,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Shapes,
  SlidersHorizontal,
  SquareDashed,
  Sun,
} from "lucide-react";
import { useContext, useState } from "react";
import { OverlayTriggerStateContext, Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { IconAction, PanelSection, PopoverButton } from "../controls/index.tsx";
import { useStyleCtx } from "../inspector/style-context.tsx";
import { listTokens } from "../inspector/tokens-list.ts";
import { PickField } from "../inspector/value-fields.tsx";
import { alike } from "./alike.ts";
import { ColourField } from "./ColourField.tsx";
import {
  type Adjustments,
  adjustCss,
  type Clip,
  COPIED_KEYS,
  type Depth,
  depthLayers,
  EFFECT_KEYS,
  type Effect,
  type EffectKind,
  type Layer,
  LOOKS,
  MASKS,
  maskCss,
  NAMES,
  newEffect,
  ownShadow,
  readEffects,
  shadowCss,
  shadowPresets,
  writeEffects,
} from "./effects.ts";
import { BLENDS } from "./FillPanel.tsx";
import { brandColours, solidOf } from "./fills.ts";
import { Amount, AngleDial, moved, SliderAmount, SortList, useLayered } from "./parts.tsx";

const ICONS: Record<EffectKind, LucideIcon> = {
  brand: Layers2,
  depth: Layers2,
  drop: Moon,
  inner: SquareDashed,
  glow: Sun,
  shape: Moon,
  blur: CircleDashed,
  backdrop: Blend,
  adjust: SlidersHorizontal,
  mask: Shapes,
};
const SHADOWS: readonly EffectKind[] = ["drop", "inner", "glow"];
const BOXLESS = new Set(["text", "heading", "icon", "vector"]);

export function useEffects() {
  const { ctx, style, mixed, wider, own } = useLayered(EFFECT_KEYS);
  const [error, setError] = useState<string | null>(null);
  const [first] = brandColours(ctx.dna);
  return {
    ctx,
    mixed,
    own,
    error,
    setError,
    effects: readEffects(style),
    accent: first ? solidOf(ctx.dna, first) : "#3d5afe",
    write: (effects: readonly Effect[], label = "Effect") =>
      setError(ctx.apply(writeEffects(effects, wider), label, "effects")),
  };
}

let copied: StyleProps | null = null;

export function EffectsPanel() {
  const { ctx, mixed, own, error, setError, effects, accent, write } = useEffects();
  const list = mixed ? [] : effects;
  const names = list.map((e) => NAMES[e.kind]);
  const add = (made: Effect | null) => {
    if (!made) return;
    const rest = ownShadow(ctx.dna, list).filter(
      // Only shadows can stand more than once.
      (e) => e.kind !== made.kind || SHADOWS.includes(e.kind),
    );
    write([made, ...rest], `Add ${NAMES[made.kind].toLowerCase()}`);
  };
  const copy = () => {
    copied = copyOf(ctx);
  };
  const paste = () => {
    if (!copied) return;
    const has = copied;
    setError(
      ctx.apply(
        { set: has, unset: COPIED_KEYS.filter((k) => !(k in has)) },
        "Paste effects",
        "paste-effects",
      ),
    );
  };
  return (
    <PanelSection
      id="effects"
      title="Effects"
      summary={mixed ? "Mixed" : names.join(", ")}
      actions={
        <>
          {own && ctx.target !== "base" ? (
            <IconAction
              label="Reset effects"
              icon={RotateCcw}
              onPress={() =>
                setError(ctx.apply({ unset: [...EFFECT_KEYS] }, "Reset effects", "effects"))
              }
            />
          ) : null}
          <Menu
            trigger={
              <RacButton className="ct-icon" aria-label="Effect actions">
                <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
              </RacButton>
            }
          >
            <MenuItem id="copy" icon={Copy} onAction={copy}>
              Copy effects
            </MenuItem>
            <MenuItem id="paste" onAction={paste} isDisabled={!copied}>
              Paste effects
            </MenuItem>
          </Menu>
          <PopoverButton
            label="Add effect"
            className="ct-icon"
            width={264}
            button={<Plus size={16} strokeWidth={1.5} aria-hidden />}
          >
            <AddEffect
              accent={accent}
              used={list.map((e) => e.kind)}
              boxless={ctx.nodes.some((n) => BOXLESS.has(n.type))}
              onAdd={add}
              onShadow={(style) =>
                write(
                  [
                    ...readEffects(style),
                    ...list.filter((e) => ![...SHADOWS, "depth", "brand"].includes(e.kind)),
                  ],
                  "Shadow",
                )
              }
            />
          </PopoverButton>
        </>
      }
    >
      <Whole />
      {mixed ? <p className="fx-mixed">Mixed</p> : null}
      {list.length > 0 ? (
        <SortList
          label="Effects"
          names={names}
          canMove={(i) => {
            const e = list[i];
            return e !== undefined && SHADOWS.includes(e.kind);
          }}
          onMove={(from, to) => write(moved(list, from, to), "Reorder effects")}
        >
          {(i) => {
            const effect = list[i];
            if (!effect) return null;
            const name = NAMES[effect.kind];
            const Icon = ICONS[effect.kind];
            const replace = (next: Effect) =>
              write(
                list.map((e, j) => (j === i ? next : e)),
                name,
              );
            return (
              <>
                <div
                  className="cf"
                  data-set={own ? "" : undefined}
                  data-off={effect.hidden ? "" : undefined}
                >
                  <PopoverButton
                    label={name}
                    shows={noteOf(effect)}
                    className="ct-open cf-open"
                    width={264}
                    button={
                      <>
                        <Icon size={16} strokeWidth={1.5} aria-hidden />
                        <span className="cf-name">{name}</span>{" "}
                        <span className="fx-note">{noteOf(effect)}</span>
                      </>
                    }
                  >
                    <EffectEditor
                      effect={effect}
                      onChange={replace}
                      onOwn={() => write(ownShadow(ctx.dna, list), "Own shadow")}
                      onError={setError}
                    />
                  </PopoverButton>
                </div>
                {effect.kind === "brand" ? null : (
                  <IconAction
                    label={effect.hidden ? `Show ${name}` : `Hide ${name}`}
                    icon={effect.hidden ? EyeOff : Eye}
                    onPress={() => replace({ ...effect, hidden: !effect.hidden })}
                  />
                )}
                <IconAction
                  label={`Remove ${name}`}
                  icon={Minus}
                  onPress={() =>
                    write(
                      list.filter((_, j) => j !== i),
                      "Remove effect",
                    )
                  }
                />
              </>
            );
          }}
        </SortList>
      ) : null}
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
    </PanelSection>
  );
}

function noteOf(e: Effect): string {
  switch (e.kind) {
    case "brand":
      return e.token.slice("shadow.".length);
    case "depth":
      return `${e.depth.height}`;
    case "drop":
    case "inner":
    case "glow":
      return `${e.layer.blur}`;
    case "shape":
      return `${e.value.blur}`;
    case "blur":
    case "backdrop":
      return `${e.value}`;
    case "adjust":
      return LOOKS.find((l) => alike(l.value, e.value))?.name ?? "";
    case "mask":
      return MASKS.find((m) => alike(m.value, e.value))?.name ?? "";
  }
}

/** Opacity and blending of the element as a whole. */
function Whole() {
  const ctx = useStyleCtx();
  const { value } = ctx.resolve("opacity");
  // Not from the canvas: with the pointer on the element that would be its hover look.
  const opacity = typeof value === "number" ? value : 1;
  const blend = ctx.mixed("mixBlendMode")
    ? null
    : ((ctx.resolve("mixBlendMode").value as (typeof BLENDS)[number]["id"] | undefined) ??
      "normal");
  return (
    <div className="ct-cells">
      <Amount
        label="Opacity"
        unit="%"
        value={
          ctx.mixed("opacity") || !Number.isFinite(opacity)
            ? undefined
            : Math.round(opacity * 1000) / 10
        }
        effective="Mixed"
        min={0}
        max={100}
        onChange={(v) => ctx.apply({ set: { opacity: v / 100 } }, "Opacity", "opacity")}
      />
      <PickField
        label="Blend mode"
        value={blend}
        options={BLENDS}
        onChange={(v) => ctx.apply({ set: { mixBlendMode: v } }, "Blend mode", "blend")}
      />
    </div>
  );
}

const ADDABLE: readonly EffectKind[] = [
  "depth",
  "drop",
  "inner",
  "glow",
  "shape",
  "blur",
  "backdrop",
  "adjust",
  "mask",
];

function AddEffect({
  accent,
  used,
  boxless,
  onAdd,
  onShadow,
}: {
  accent: string;
  used: readonly EffectKind[];
  /** The element has no box of its own, so its shadow follows its shape. */
  boxless: boolean;
  onAdd: (effect: Effect | null) => void;
  onShadow: (style: StyleProps) => void;
}) {
  const { dna } = useStyleCtx();
  const popover = useContext(OverlayTriggerStateContext);
  const kinds = boxless
    ? [...ADDABLE].sort((a, b) => Number(b === "shape") - Number(a === "shape"))
    : ADDABLE;
  const brand = listTokens(dna, "shadow");
  return (
    <>
      <fieldset className="fx-tiles" aria-label="Shadows">
        {brand.map((t) => (
          <Tile
            key={t.path}
            name={t.key}
            look={{ boxShadow: shadowCss(layersOf(dna.shadow, t.key)) }}
            onPick={() => {
              onShadow({ boxShadow: { token: t.path } });
              popover?.close();
            }}
          />
        ))}
        {shadowPresets(accent).map((p) => (
          <Tile
            key={p.name}
            name={p.name}
            look={{ boxShadow: shadowCss(p.layers) }}
            onPick={() => {
              onShadow({ boxShadow: p.layers });
              popover?.close();
            }}
          />
        ))}
      </fieldset>
      <div className="fx-kinds">
        {kinds.map((kind) => {
          const Icon = ICONS[kind];
          return (
            <button
              key={kind}
              type="button"
              disabled={used.includes(kind) && !SHADOWS.includes(kind)}
              onClick={() => {
                onAdd(newEffect(kind, accent));
                popover?.close();
              }}
            >
              <Icon size={16} strokeWidth={1.5} aria-hidden />
              {NAMES[kind]}
            </button>
          );
        })}
      </div>
    </>
  );
}

const layersOf = (shadows: unknown, key: string): Layer[] => {
  const value = (shadows as Record<string, unknown>)[key];
  return Array.isArray(value) ? (value as Layer[]) : [];
};

function Tile({
  name,
  look,
  isOn,
  onPick,
}: {
  name: string;
  look: React.CSSProperties;
  isOn?: boolean;
  onPick: () => void;
}) {
  return (
    <button type="button" className="fx-tile" aria-pressed={isOn ?? false} onClick={onPick}>
      <span className="fx-stage">
        <i style={look} />
      </span>
      {name}
    </button>
  );
}

function EffectEditor({
  effect,
  onChange,
  onOwn,
  onError,
}: {
  effect: Effect;
  onChange: (effect: Effect) => void;
  onOwn: () => void;
  onError: (message: string | null) => void;
}) {
  const { dna } = useStyleCtx();
  switch (effect.kind) {
    case "brand":
      return (
        <>
          <fieldset className="fx-tiles" aria-label="Brand shadows">
            {listTokens(dna, "shadow").map((t) => (
              <Tile
                key={t.path}
                name={t.key}
                isOn={t.path === effect.token}
                look={{ boxShadow: shadowCss(layersOf(dna.shadow, t.key)) }}
                onPick={() => onChange({ ...effect, token: t.path })}
              />
            ))}
          </fieldset>
          <button type="button" className="btn" onClick={onOwn}>
            Edit as its own
          </button>
        </>
      );
    case "depth":
      return (
        <DepthEditor
          depth={effect.depth}
          onChange={(depth) => onChange({ ...effect, depth })}
          onError={onError}
        />
      );
    case "drop":
    case "inner":
    case "glow":
      return (
        <ShadowEditor
          layer={effect.layer}
          glow={effect.kind === "glow"}
          onChange={(layer) => onChange({ ...effect, layer })}
          onError={onError}
        />
      );
    case "shape":
      return (
        <ShadowEditor
          layer={{ ...effect.value, color: solidOf(dna, effect.value.color), spread: 0 }}
          plain
          onChange={({ x, y, blur, color }) =>
            onChange({ ...effect, value: { x, y, blur, color } })
          }
          onError={onError}
        />
      );
    case "blur":
    case "backdrop":
      return (
        <SliderAmount
          label={NAMES[effect.kind]}
          unit="px"
          value={effect.value}
          min={1}
          max={64}
          most={200}
          onChange={(value) => onChange({ ...effect, value })}
        />
      );
    case "adjust":
      return (
        <AdjustEditor value={effect.value} onChange={(value) => onChange({ ...effect, value })} />
      );
    case "mask":
      return (
        <MaskEditor value={effect.value} onChange={(value) => onChange({ ...effect, value })} />
      );
  }
}

export function DepthEditor({
  depth,
  onChange,
  onError,
}: {
  depth: Depth;
  onChange: (depth: Depth) => void;
  onError: (message: string | null) => void;
}) {
  return (
    <>
      <div className="fx-stage fx-stage-wide">
        <i style={{ boxShadow: shadowCss(depthLayers(depth)) }} />
      </div>
      <SliderAmount
        label="Height"
        unit="px"
        value={depth.height}
        min={1}
        max={100}
        most={200}
        onChange={(height) => onChange({ ...depth, height: Math.round(height) })}
      />
      <SliderAmount
        label="Strength"
        unit="%"
        value={depth.strength}
        min={1}
        max={40}
        most={99}
        onChange={(strength) => onChange({ ...depth, strength: Math.round(strength) })}
      />
      <div className="fx-light">
        <AngleDial
          label="Light"
          light
          value={depth.light}
          onChange={(light) => onChange({ ...depth, light })}
        />
        <Amount
          label="Light angle"
          prefix="Light"
          unit="°"
          value={depth.light}
          min={0}
          max={359}
          onChange={(light) => onChange({ ...depth, light: Math.round(light) })}
        />
      </div>
      <Tint
        label="Shadow colour"
        value={depth.colour}
        onChange={(colour) => onChange({ ...depth, colour: colour.slice(0, 7) })}
        onError={onError}
      />
    </>
  );
}

/** A colour that has to be a plain one, because shadows are written out in full. */
function Tint({
  label,
  value,
  onChange,
  onError,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  onError: (message: string | null) => void;
}) {
  const { dna } = useStyleCtx();
  return (
    <div className="ct-cells">
      <ColourField
        label={label}
        value={value}
        none={false}
        onPick={(v) => onChange(solidOf(dna, v))}
        onError={onError}
      />
    </div>
  );
}

function ShadowEditor({
  layer,
  glow = false,
  plain = false,
  onChange,
  onError,
}: {
  layer: Layer;
  glow?: boolean;
  /** Without spread, which a shadow of a shape cannot have. */
  plain?: boolean;
  onChange: (layer: Layer) => void;
  onError: (message: string | null) => void;
}) {
  const set = (patch: Partial<Layer>) => onChange({ ...layer, ...patch });
  return (
    <>
      {glow ? null : (
        <div className="ct-cells">
          <Amount
            label="Shadow X"
            prefix="X"
            value={layer.x}
            min={-200}
            max={200}
            onChange={(x) => set({ x })}
          />
          <Amount
            label="Shadow Y"
            prefix="Y"
            value={layer.y}
            min={-200}
            max={200}
            onChange={(y) => set({ y })}
          />
        </div>
      )}
      <SliderAmount
        label="Shadow blur"
        unit="px"
        value={layer.blur}
        min={0}
        max={100}
        most={400}
        onChange={(blur) => set({ blur })}
      />
      {plain ? null : (
        <SliderAmount
          label="Shadow spread"
          unit="px"
          value={layer.spread}
          min={-40}
          max={40}
          most={200}
          onChange={(spread) => set({ spread })}
        />
      )}
      <Tint
        label="Shadow colour"
        value={layer.color}
        onChange={(color) => set({ color })}
        onError={onError}
      />
    </>
  );
}

const HUES = "linear-gradient(90deg,#0ff,#00f,#f0f,#f00,#ff0,#0f0,#0ff)";
const SCALES: readonly [keyof Adjustments, string, number, number][] = [
  ["brightness", "Brightness", 1, 200],
  ["contrast", "Contrast", 1, 200],
  ["saturate", "Saturation", 1, 200],
  ["grayscale", "Greyscale", 0, 100],
];

function AdjustEditor({
  value,
  onChange,
}: {
  value: Adjustments;
  onChange: (value: Adjustments) => void;
}) {
  const { dna } = useStyleCtx();
  const [a = "#3d5afe", b = "#ff9f0a"] = brandColours(dna).map((c) => solidOf(dna, c));
  return (
    <>
      <fieldset className="fx-tiles" aria-label="Looks">
        {LOOKS.map((l) => (
          <Tile
            key={l.name}
            name={l.name}
            isOn={alike(l.value, value)}
            look={{
              background: `linear-gradient(120deg, ${a}, ${b})`,
              filter: adjustCss(l.value),
            }}
            onPick={() => onChange(l.value)}
          />
        ))}
      </fieldset>
      {SCALES.map(([key, label, neutral, max]) => (
        <SliderAmount
          key={key}
          label={label}
          unit="%"
          value={Math.round((value[key] ?? neutral) * 100)}
          min={0}
          max={max}
          most={key === "grayscale" ? 100 : 300}
          onChange={(v) => onChange({ ...value, [key]: v / 100 })}
        />
      ))}
      <SliderAmount
        label="Hue shift"
        unit="°"
        value={value.hueRotate ?? 0}
        min={-180}
        max={180}
        track={HUES}
        onChange={(hueRotate) => onChange({ ...value, hueRotate })}
      />
    </>
  );
}

const MASK_FIELDS: Partial<Record<Clip["type"], readonly [string, string][]>> = {
  circle: [
    ["radius", "Radius"],
    ["x", "X"],
    ["y", "Y"],
  ],
  ellipse: [
    ["radiusX", "Width"],
    ["radiusY", "Height"],
    ["x", "X"],
    ["y", "Y"],
  ],
  inset: [
    ["top", "Top"],
    ["right", "Right"],
    ["bottom", "Bottom"],
    ["left", "Left"],
    ["round", "Rounding"],
  ],
};

function MaskEditor({ value, onChange }: { value: Clip; onChange: (value: Clip) => void }) {
  const fields = MASK_FIELDS[value.type] ?? [];
  const now = value as unknown as Record<string, number>;
  return (
    <>
      <fieldset className="fx-tiles" aria-label="Mask shapes">
        {MASKS.map((m) => (
          <Tile
            key={m.name}
            name={m.name}
            isOn={alike(m.value, value)}
            look={{ background: "var(--text-muted)", clipPath: maskCss(m.value) }}
            onPick={() => onChange(m.value)}
          />
        ))}
      </fieldset>
      {fields.map(([key, label]) => (
        <SliderAmount
          key={key}
          label={label}
          unit={key === "round" ? "px" : "%"}
          value={now[key] ?? 0}
          min={0}
          max={100}
          most={key === "round" ? 1000 : 200}
          onChange={(v) => onChange({ ...value, [key]: v } as Clip)}
        />
      ))}
    </>
  );
}

const copyOf = (ctx: ReturnType<typeof useStyleCtx>): StyleProps =>
  Object.fromEntries(
    COPIED_KEYS.flatMap((k) => {
      const { value } = ctx.resolve(k);
      return value === undefined ? [] : [[k, value]];
    }),
  ) as StyleProps;
