/** Fill: a stack of colours, gradients, pictures and patterns, the top one first. */
import {
  type BackgroundLayer,
  BLEND_MODE_VALUES,
  type FillGradient,
  type PATTERN_VALUES,
  StylePropsSchema,
} from "@rune/document";
import { Eye, EyeOff, Minus, Plus, Repeat, RotateCcw, Upload } from "lucide-react";
import { type ReactNode, useState } from "react";
import { type AssetUrls, useAssetUrls } from "../../features/assets/asset-urls.ts";
import { IMAGE_ACCEPT, importImage } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { Segmented } from "../../ui/primitives.tsx";
import { IconAction, IconToggle, PanelSection, PopoverButton } from "../controls/index.tsx";
import { splitAlpha, withAlpha } from "../inspector/colour-value.ts";
import { DraftInput } from "../inspector/DraftInput.tsx";
import { useStyleCtx } from "../inspector/style-context.tsx";
import { tokenName } from "../inspector/tokens-list.ts";
import { PickField } from "../inspector/value-fields.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { useAgainst } from "./behind.ts";
import { ColourField } from "./ColourField.tsx";
import { ColourPanel, percentInput, Swatch } from "./ColourPanel.tsx";
import {
  brandColours,
  convertFill,
  FILL_KEYS,
  type Fill,
  fillImage,
  fillName,
  readFills,
  solidOf,
  writeFills,
} from "./fills.ts";
import { GradientBar } from "./GradientBar.tsx";
import { GradientHandles } from "./GradientHandles.tsx";
import { moved, SliderAmount, SortList, useLayered } from "./parts.tsx";

const MAX_FILLS = 8;

const KINDS = [
  ["solid", "Solid"],
  ["linear", "Linear"],
  ["radial", "Radial"],
  ["conic", "Conic"],
  ["image", "Picture"],
  ["pattern", "Pattern"],
] as const;
type Kind = (typeof KINDS)[number][0];

const kindOf = (f: Fill): Kind => (f.type === "gradient" ? f.gradient.type : f.type);

export const blendName = (b: string) => (b.charAt(0).toUpperCase() + b.slice(1)).replace("-", " ");
export const BLENDS = BLEND_MODE_VALUES.map((id) => ({ id, label: blendName(id) }));

/** How much of the paint shows, in percent; null where CSS cannot fade it. */
function opacityOf(fill: Fill): number | null {
  if (fill.type === "image") return null;
  const own = fill.type === "solid" ? splitAlpha(fill.color)?.opacity : undefined;
  return Math.round((own ?? 100) * (fill.opacity ?? 1));
}

function withOpacity(fill: Fill, percent: number): Fill {
  if (fill.type === "image") return fill;
  const { opacity: _opacity, ...rest } = fill;
  const colour = fill.type === "solid" ? splitAlpha(fill.color) : undefined;
  if (colour && fill.type === "solid") {
    return { ...rest, type: "solid", color: withAlpha(colour.base, percent) } as Fill;
  }
  return (percent < 100 ? { ...rest, opacity: percent / 100 } : rest) as Fill;
}

export function useFills() {
  const { ctx, style, mixed, wider, explicit, own } = useLayered(FILL_KEYS);
  const [error, setError] = useState<string | null>(null);
  return {
    ctx,
    fills: readFills(style),
    mixed,
    own,
    error,
    setError,
    write: (fills: Fill[], label = "Fill") =>
      setError(ctx.apply(writeFills(fills, wider, explicit), label, "fills")),
    reset: () => setError(ctx.apply({ unset: [...FILL_KEYS] }, "Reset fill", "fills")),
  };
}

export function FillPanel() {
  const { ctx, fills, mixed, own, error, setError, write, reset } = useFills();
  const assets = useEditor((s) => s.doc.assets);
  const urls = useAssetUrls(assets);
  const names = fills.map((f) => fillName(f, f.type === "image" ? assets[f.assetId]?.name : ""));
  const replace = (index: number, next: Fill) =>
    write(fills.map((f, i) => (i === index ? next : f)));
  const add = () => {
    const [first = "#808080"] = brandColours(ctx.dna);
    // Above other paints a new one starts see-through, so nothing below is lost.
    const made: Fill =
      fills.length === 0
        ? { type: "solid", color: first }
        : { type: "solid", color: first, opacity: 0.2 };
    write(mixed ? [made] : [made, ...fills], "Add fill");
  };
  return (
    <PanelSection
      id="fill"
      title="Fill"
      summary={mixed ? "Mixed" : names.join(", ")}
      actions={
        <>
          {own && ctx.target !== "base" ? (
            <IconAction label="Reset fill" icon={RotateCcw} onPress={reset} />
          ) : null}
          <IconAction
            label="Add fill"
            icon={Plus}
            onPress={add}
            isDisabled={!mixed && fills.length >= MAX_FILLS}
          />
        </>
      }
    >
      {mixed ? (
        <ColourField
          label="Fill"
          value={undefined}
          effective="Mixed"
          onPick={(color) => write([{ type: "solid", color }])}
          onError={setError}
        />
      ) : fills.length > 0 ? (
        <SortList
          label="Fills"
          names={names}
          onMove={(from, to) => write(moved(fills, from, to), "Reorder fills")}
        >
          {(i) => {
            const fill = fills[i];
            if (!fill) return null;
            const name = names[i] ?? "";
            const opacity = opacityOf(fill);
            const { hidden, ...shown } = fill;
            return (
              <>
                <div
                  className="cf"
                  data-set={own ? "" : undefined}
                  data-off={hidden ? "" : undefined}
                >
                  <PopoverButton
                    label={fills.length > 1 ? `Fill ${i + 1}: ${name}` : `Fill: ${name}`}
                    className="ct-open cf-open"
                    width={280}
                    floating
                    button={
                      <FillFace
                        fill={fill}
                        name={name}
                        url={fill.type === "image" ? urls.get(fill.assetId) : undefined}
                      />
                    }
                  >
                    <FillEditor
                      fill={fill}
                      only={fills.length === 1}
                      urls={urls}
                      onChange={(next) => replace(i, next)}
                      onError={setError}
                    />
                  </PopoverButton>
                  {opacity === null ? null : (
                    <div className="cf-opacity">
                      <DraftInput<number>
                        label={fills.length > 1 ? `Fill ${i + 1} opacity` : "Fill opacity"}
                        value={opacity}
                        {...percentInput}
                        onCommit={(v) => v !== undefined && replace(i, withOpacity(fill, v))}
                        onError={setError}
                      />
                    </div>
                  )}
                </div>
                <IconAction
                  label={hidden ? `Show ${name}` : `Hide ${name}`}
                  icon={hidden ? EyeOff : Eye}
                  onPress={() => replace(i, (hidden ? shown : { ...fill, hidden: true }) as Fill)}
                />
                <IconAction
                  label={`Remove ${name}`}
                  icon={Minus}
                  onPress={() =>
                    write(
                      fills.filter((_, j) => j !== i),
                      "Remove fill",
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

const PATTERNS: readonly { id: (typeof PATTERN_VALUES)[number]; label: string }[] = [
  { id: "dots", label: "Dots" },
  { id: "lines", label: "Lines" },
  { id: "grid", label: "Grid" },
  { id: "checks", label: "Checks" },
];

/** Everything about one paint. Used in its popover here and by the guided panel. */
export function FillEditor({
  fill,
  only,
  urls,
  onChange,
  onError,
}: {
  fill: Fill;
  /** The element has no other paint, so contrast can be judged. */
  only: boolean;
  urls: AssetUrls;
  onChange: (fill: Fill) => void;
  onError: (message: string | null) => void;
}) {
  const { node, nodes, dna } = useStyleCtx();
  const against = useAgainst(node.id, "backgroundColor");
  const [stop, setStop] = useState(0);
  const [picking, setPicking] = useState(false);
  const kind = picking ? "image" : kindOf(fill);
  const gradient = (next: FillGradient) =>
    onChange({ ...fill, type: "gradient", gradient: next } as Fill);
  return (
    <>
      <div className="fk" role="radiogroup" aria-label="Kind of fill">
        {KINDS.map(([id, label]) => (
          // biome-ignore lint/a11y/useSemanticElements: a picture of the paint in a single choice
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={kind === id}
            aria-label={label}
            title={label}
            data-kind={id}
            onClick={() => {
              setPicking(id === "image" && fill.type !== "image");
              const next = id === kindOf(fill) ? null : convertFill(dna, fill, id);
              if (next) onChange(next);
            }}
          >
            <i />
          </button>
        ))}
      </div>
      {kind === "image" ? (
        <PictureFill
          fill={fill}
          urls={urls}
          onChange={(next) => {
            setPicking(false);
            onChange(next);
          }}
          onError={onError}
        />
      ) : fill.type === "solid" ? (
        <ColourPanel
          label="Fill"
          none={false}
          value={fill.color}
          {...(only && !fill.opacity ? { against } : {})}
          onPick={(color) => onChange({ ...fill, color })}
          onError={onError}
        />
      ) : fill.type === "gradient" ? (
        <>
          <GradientBar
            value={fill.gradient}
            selected={stop}
            onSelect={setStop}
            onChange={gradient}
            onError={onError}
          />
          {nodes.length === 1 && !fill.hidden ? (
            <GradientHandles
              nodeId={node.id}
              value={fill.gradient}
              selected={stop}
              onSelect={setStop}
              onChange={gradient}
            />
          ) : null}
        </>
      ) : fill.type === "pattern" ? (
        <>
          <div className="fp-patterns" role="radiogroup" aria-label="Pattern">
            {PATTERNS.map((p) => (
              // biome-ignore lint/a11y/useSemanticElements: a picture of the pattern in a single choice
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={fill.pattern === p.id}
                aria-label={p.label}
                style={{
                  background: fillImage(dna, {
                    type: "pattern",
                    pattern: p.id,
                    color: solidOf(dna, fill.color),
                    size: 12,
                    weight: 1,
                  }),
                }}
                onClick={() => onChange({ ...fill, pattern: p.id })}
              />
            ))}
          </div>
          <SliderAmount
            label="Spacing"
            unit="px"
            value={fill.size}
            min={2}
            max={120}
            most={400}
            onChange={(size) => onChange({ ...fill, size })}
          />
          {fill.pattern === "checks" ? null : (
            <SliderAmount
              label="Weight"
              unit="px"
              value={fill.weight}
              min={0.5}
              max={20}
              most={200}
              step={0.5}
              onChange={(weight) => onChange({ ...fill, weight })}
            />
          )}
          {fill.pattern === "lines" ? (
            <SliderAmount
              label="Angle"
              unit="°"
              value={fill.angle ?? 45}
              min={0}
              max={360}
              onChange={(angle) => onChange({ ...fill, angle })}
            />
          ) : null}
          <ColourPanel
            label="Pattern"
            none={false}
            focus={false}
            value={fill.color}
            onPick={(color) => onChange({ ...fill, color })}
            onError={onError}
          />
        </>
      ) : null}
      <PickField
        label="Fill blend"
        caption="Blend"
        value={fill.blend ?? "normal"}
        options={BLENDS}
        onChange={(blend) => {
          const { blend: _blend, ...rest } = fill;
          onChange((blend === "normal" ? rest : { ...fill, blend }) as Fill);
        }}
      />
    </>
  );
}

const BG = StylePropsSchema.shape.backgroundAsset.unwrap().shape;
const SIZES = [
  { id: "cover", label: "Fill" },
  { id: "contain", label: "Fit" },
  { id: "auto", label: "Actual" },
] as const;

export function PictureFill({
  fill,
  urls,
  onChange,
  onError,
}: {
  fill: Fill;
  urls: AssetUrls;
  onChange: (fill: Fill) => void;
  onError: (message: string | null) => void;
}) {
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const images = Object.values(assets).filter((a) => a.kind === "image");
  const now = fill.type === "image" ? fill : undefined;
  const write = (patch: Partial<Extract<BackgroundLayer, { type: "image" }>>) =>
    onChange({
      type: "image",
      size: "cover",
      position: "center",
      ...now,
      ...(fill.hidden && { hidden: true }),
      ...(fill.blend && { blend: fill.blend }),
      ...patch,
    } as Fill);
  const upload = async () => {
    const file = await getPlatform().files.open(IMAGE_ACCEPT);
    if (!file) return;
    const result = await importImage(file);
    if (!result.ok) return onError(result.message);
    const added = store
      .getState()
      .dispatch([{ type: "asset.add", params: { asset: result.asset } }], { label: "Add asset" });
    if (!added.ok) return onError(added.error.message);
    write({ assetId: result.asset.id });
    if (result.note) onError(result.note);
  };
  return (
    <>
      <div className="fp-pictures" role="radiogroup" aria-label="Pictures">
        {images.map((a) => (
          // biome-ignore lint/a11y/useSemanticElements: a picture in a single choice
          <button
            key={a.id}
            type="button"
            role="radio"
            aria-checked={now?.assetId === a.id}
            aria-label={a.name}
            title={a.name}
            style={{ backgroundImage: urls.has(a.id) ? `url("${urls.get(a.id)}")` : "none" }}
            onClick={() => write({ assetId: a.id })}
          />
        ))}
        <button type="button" className="fp-upload" onClick={() => void upload()}>
          <Upload size={16} strokeWidth={1.5} aria-hidden />
          Upload
        </button>
      </div>
      {now ? (
        <div className="fp-place">
          <div className="fp-fit">
            <Segmented
              label="Picture size"
              value={now.size ?? "auto"}
              onChange={(size) => write({ size })}
              options={[...SIZES]}
            />
            <IconToggle
              label="Tile"
              icon={Repeat}
              isOn={now.repeat ?? false}
              onChange={(repeat) => write({ repeat })}
            />
          </div>
          <div className="fp-anchor" role="radiogroup" aria-label="Picture position">
            {BG.position.unwrap().options.map((p) => (
              // biome-ignore lint/a11y/useSemanticElements: a place in a box in a single choice
              <button
                key={p}
                type="button"
                role="radio"
                data-at={p}
                aria-checked={(now.position ?? "center") === p}
                aria-label={p.charAt(0).toUpperCase() + p.slice(1)}
                onClick={() => write({ position: p })}
              />
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

/** What the closed row of a paint shows. */
export function FillFace({
  fill,
  name,
  url,
}: {
  fill: Fill;
  name: string;
  url?: string | undefined;
}) {
  const { dna } = useStyleCtx();
  const colour = fill.type === "solid" ? solidOf(dna, fill.color) : null;
  const shown = fill.type === "solid" ? (tokenName(fill.color) ?? name) : name;
  const face: ReactNode = colour ? (
    <Swatch colour={colour} />
  ) : (
    <span
      className="cp-chip"
      aria-hidden
      style={{ background: `${fillImage(dna, fill, url)}, var(--chequer), #fff` }}
    />
  );
  return (
    <>
      {face}
      <span className="cf-name">{shown}</span>
    </>
  );
}
