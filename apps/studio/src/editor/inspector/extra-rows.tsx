import {
  ALIGN_CONTENT_VALUES,
  BLEND_MODE_VALUES,
  BORDER_STYLE_VALUES,
  JUSTIFY_ITEMS_VALUES,
  JUSTIFY_SELF_VALUES,
  LIST_STYLE_POSITION_VALUES,
  LIST_STYLE_TYPE_VALUES,
  OVERFLOW_WRAP_VALUES,
  type StyleKey,
  type StyleProps,
  StylePropsSchema,
  TEXT_WRAP_VALUES,
  TRANSITION_PROPERTIES,
  WHITE_SPACE_VALUES,
  WORD_BREAK_VALUES,
} from "@rune/document";
import { useState } from "react";
import { IMAGE_ACCEPT, importImage } from "../../features/assets/import.ts";
import { getPlatform } from "../../platform/index.ts";
import { Button } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { DraftInput } from "./DraftInput.tsx";
import { ColorRow, EnumRow, LengthRow, NumberRow, opts, PropRow, RADIUS_RULES } from "./fields.tsx";
import { useStyleCtx } from "./style-context.tsx";
import { formatTracks, parseTracks } from "./tracks.ts";
import { type NumberRules, parseNumber, stepNumber } from "./units.ts";

export function TextFlowRows() {
  return (
    <>
      <EnumRow label="Text wrap" prop="textWrap" options={opts([...TEXT_WRAP_VALUES])} />
      <EnumRow label="White space" prop="whiteSpace" options={opts([...WHITE_SPACE_VALUES])} />
      <EnumRow label="Long words" prop="overflowWrap" options={opts([...OVERFLOW_WRAP_VALUES])} />
      <EnumRow label="Word break" prop="wordBreak" options={opts([...WORD_BREAK_VALUES])} />
      <EnumRow
        label="List marker"
        prop="listStyleType"
        options={opts([...LIST_STYLE_TYPE_VALUES])}
      />
      <EnumRow
        label="Marker position"
        prop="listStylePosition"
        options={opts([...LIST_STYLE_POSITION_VALUES])}
      />
    </>
  );
}

export function FlowAlignRows() {
  const ctx = useStyleCtx();
  const tracks = ctx.resolve("gridTemplateColumns");
  const isGrid = ctx.resolve("display").value === "grid";
  return (
    <>
      <NumberRow label="Order" prop="order" rules={{ min: -99, max: 99, int: true }} />
      <EnumRow
        label="Align content"
        prop="alignContent"
        options={opts([...ALIGN_CONTENT_VALUES])}
      />
      <EnumRow
        label="Justify items"
        prop="justifyItems"
        options={opts([...JUSTIFY_ITEMS_VALUES])}
      />
      <EnumRow label="Justify self" prop="justifySelf" options={opts([...JUSTIFY_SELF_VALUES])} />
      {isGrid ? (
        <PropRow label="Column tracks" keys={["gridTemplateColumns"]} wide>
          {(h) => (
            <DraftInput<NonNullable<StyleProps["gridTemplateColumns"]>>
              label="Column tracks"
              placeholder="1fr 2fr 240px"
              value={tracks.state === "set" ? (tracks.value as never) : undefined}
              toText={formatTracks}
              parse={parseTracks}
              onCommit={(v) =>
                h.run(
                  v === undefined
                    ? { unset: ["gridTemplateColumns"] }
                    : { set: { gridTemplateColumns: v } },
                )
              }
              onError={h.setError}
            />
          )}
        </PropRow>
      ) : null}
    </>
  );
}

/** One number inside an object-valued property (filter, transform, focal point, mask). */
function FieldRow({
  label,
  prop,
  field,
  rules,
  base,
  step = 1,
  scale = 1,
  unit,
}: {
  label: string;
  prop: StyleKey;
  field: string;
  rules: NumberRules;
  /** Fields the object needs alongside this one; clearing then removes the whole value. */
  base?: object;
  step?: number;
  scale?: number;
  unit?: string;
}) {
  const ctx = useStyleCtx();
  const r = ctx.resolve(prop);
  const object = (r.value ?? {}) as Record<string, unknown>;
  const current = typeof object[field] === "number" ? (object[field] as number) : undefined;
  const show = (n: number) => String(Number((n * scale).toFixed(4)));
  const toStored = (v: number) => Number((v / scale).toFixed(4));
  return (
    <PropRow label={label} keys={[prop]}>
      {(h) => (
        <div className="si-pair">
          <DraftInput<number>
            label={label}
            value={r.state === "set" ? current : undefined}
            placeholder={r.state === "inherited" && current !== undefined ? show(current) : ""}
            inputMode="decimal"
            toText={show}
            parse={(t) => {
              const p = parseNumber(t, rules);
              return p.ok ? { ok: true, value: toStored(p.value) } : p;
            }}
            step={(t, d, s) => {
              const p = stepNumber(t || show(current ?? 0), d, s, step, rules);
              return p.ok ? { ok: true, value: toStored(p.value) } : p;
            }}
            onCommit={(v) => {
              const next: Record<string, unknown> = { ...base, ...object };
              if (v === undefined) delete next[field];
              else next[field] = v;
              const empty = Object.keys(next).length === 0 || (v === undefined && base);
              h.run(empty ? { unset: [prop] } : { set: { [prop]: next } as StyleProps });
            }}
            onError={h.setError}
          />
          {unit ? <span className="si-unit">{unit}</span> : null}
        </div>
      )}
    </PropRow>
  );
}

const CENTRE = { x: 50, y: 50 };
const PERCENT = { min: 0, max: 100 };

export function FocalPointRows() {
  return (
    <>
      <FieldRow
        label="Focal point X"
        prop="objectPosition"
        field="x"
        rules={PERCENT}
        base={CENTRE}
        unit="%"
      />
      <FieldRow
        label="Focal point Y"
        prop="objectPosition"
        field="y"
        rules={PERCENT}
        base={CENTRE}
        unit="%"
      />
    </>
  );
}

const OFFSET = { min: -10000, max: 10000 };

export function TransformRows() {
  return (
    <>
      <FieldRow
        label="Rotation"
        prop="transform"
        field="rotate"
        rules={{ min: -360, max: 360 }}
        unit="°"
      />
      <FieldRow
        label="Scale"
        prop="transform"
        field="scale"
        rules={{ min: 10, max: 400 }}
        scale={100}
        unit="%"
      />
      <FieldRow label="Offset X" prop="transform" field="translateX" rules={OFFSET} unit="px" />
      <FieldRow label="Offset Y" prop="transform" field="translateY" rules={OFFSET} unit="px" />
    </>
  );
}

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;
const CORNERS = [
  ["TopLeft", "Top left radius"],
  ["TopRight", "Top right radius"],
  ["BottomRight", "Bottom right radius"],
  ["BottomLeft", "Bottom left radius"],
] as const;

export function PerSideRows() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="btn si-add"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide sides and corners" : "Sides and corners"}
      </button>
      {open ? (
        <>
          {SIDES.map((side) => (
            <div key={side} className="si-group">
              <NumberRow
                label={`${side} border width`}
                prop={`border${side}Width`}
                rules={{ min: 0, max: 64 }}
                unit="px"
              />
              <EnumRow
                label={`${side} border style`}
                prop={`border${side}Style`}
                options={opts([...BORDER_STYLE_VALUES])}
              />
              <ColorRow label={`${side} border colour`} prop={`border${side}Color`} />
            </div>
          ))}
          {CORNERS.map(([corner, label]) => (
            <LengthRow
              key={corner}
              label={label}
              prop={`border${corner}Radius`}
              rules={RADIUS_RULES}
              tokenGroup="radius"
            />
          ))}
        </>
      ) : null}
    </>
  );
}

type Clip = NonNullable<StyleProps["clipShape"]>;
const CLIP_PRESETS: Record<string, Clip> = {
  circle: { type: "circle", radius: 50, x: 50, y: 50 },
  ellipse: { type: "ellipse", radiusX: 50, radiusY: 35, x: 50, y: 50 },
  inset: { type: "inset", top: 5, right: 5, bottom: 5, left: 5 },
  triangle: {
    type: "polygon",
    points: [
      [50, 0],
      [100, 100],
      [0, 100],
    ],
  },
  diamond: {
    type: "polygon",
    points: [
      [50, 0],
      [100, 50],
      [50, 100],
      [0, 50],
    ],
  },
  hexagon: {
    type: "polygon",
    points: [
      [25, 0],
      [75, 0],
      [100, 50],
      [75, 100],
      [25, 100],
      [0, 50],
    ],
  },
};
const CLIP_FIELDS: Partial<Record<Clip["type"], [string, string][]>> = {
  circle: [
    ["radius", "Mask radius"],
    ["x", "Mask centre X"],
    ["y", "Mask centre Y"],
  ],
  ellipse: [
    ["radiusX", "Mask radius X"],
    ["radiusY", "Mask radius Y"],
    ["x", "Mask centre X"],
    ["y", "Mask centre Y"],
  ],
  inset: [
    ["top", "Mask top"],
    ["right", "Mask right"],
    ["bottom", "Mask bottom"],
    ["left", "Mask left"],
    ["round", "Mask rounding"],
  ],
};

function presetName(clip: Clip | undefined): string {
  if (!clip) return "";
  if (clip.type !== "polygon") return clip.type;
  const text = JSON.stringify(clip);
  return (
    Object.keys(CLIP_PRESETS).find((k) => JSON.stringify(CLIP_PRESETS[k]) === text) ?? "custom"
  );
}

function ClipRows() {
  const ctx = useStyleCtx();
  const r = ctx.resolve("clipShape");
  const clip = r.value as Clip | undefined;
  const preset = presetName(clip);
  return (
    <>
      <PropRow label="Mask shape" keys={["clipShape"]}>
        {(h) => (
          <select
            className="input si-select"
            aria-label="Mask shape"
            value={r.state === "set" ? preset : ""}
            onChange={(e) => {
              const next = CLIP_PRESETS[e.target.value];
              h.run(next ? { set: { clipShape: next } } : { unset: ["clipShape"] });
            }}
          >
            <option value="">{r.state === "inherited" ? "Inherited" : "None"}</option>
            {Object.keys(CLIP_PRESETS).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
            {preset === "custom" ? <option value="custom">custom</option> : null}
          </select>
        )}
      </PropRow>
      {clip
        ? CLIP_FIELDS[clip.type]?.map(([field, label]) => (
            <FieldRow
              key={field}
              label={label}
              prop="clipShape"
              field={field}
              rules={{ min: -100, max: 200 }}
              base={clip}
              unit="%"
            />
          ))
        : null}
    </>
  );
}

type Transition = NonNullable<StyleProps["transition"]>[number];

function TransitionRow() {
  const ctx = useStyleCtx();
  const r = ctx.resolve("transition");
  const list = (r.value ?? []) as Transition[];
  const duration = list[0]?.duration;
  return (
    <PropRow label="Transitions" keys={["transition"]} wide>
      {(h) => {
        const write = (next: Transition[]) =>
          h.run(next.length ? { set: { transition: next } } : { unset: ["transition"] });
        const toggle = (property: Transition["property"]) => {
          const has = list.some((t) => t.property === property);
          if (!has && list.length >= 4) return h.setError("Up to 4 transitions.");
          h.setError(null);
          write(
            has
              ? list.filter((t) => t.property !== property)
              : [...list, { property, duration: duration ?? 200, easing: "ease" }],
          );
        };
        return (
          <div className="stack">
            <fieldset className="si-checks" aria-label="Animated properties">
              {TRANSITION_PROPERTIES.map((p) => (
                <label key={p}>
                  <input
                    type="checkbox"
                    checked={list.some((t) => t.property === p)}
                    onChange={() => toggle(p)}
                  />
                  {p}
                </label>
              ))}
            </fieldset>
            {list.length > 0 ? (
              <DraftInput<number>
                label="Transition duration in milliseconds"
                value={typeof duration === "number" ? duration : undefined}
                inputMode="decimal"
                toText={String}
                parse={(t) => parseNumber(t, { min: 0, max: 10000, int: true })}
                onCommit={(v) => v !== undefined && write(list.map((t) => ({ ...t, duration: v })))}
                onError={h.setError}
              />
            ) : null}
          </div>
        );
      }}
    </PropRow>
  );
}

const AMOUNT = { min: 0, max: 300 };
const AMOUNTS = [
  ["Brightness", "brightness"],
  ["Contrast", "contrast"],
  ["Saturation", "saturate"],
] as const;

export function EffectRows() {
  return (
    <>
      <FieldRow label="Blur" prop="filter" field="blur" rules={{ min: 0, max: 200 }} unit="px" />
      {AMOUNTS.map(([label, field]) => (
        <FieldRow
          key={field}
          label={label}
          prop="filter"
          field={field}
          rules={AMOUNT}
          scale={100}
          unit="%"
        />
      ))}
      <FieldRow
        label="Greyscale"
        prop="filter"
        field="grayscale"
        rules={PERCENT}
        scale={100}
        unit="%"
      />
      <FieldRow
        label="Hue rotation"
        prop="filter"
        field="hueRotate"
        rules={{ min: -360, max: 360 }}
        unit="°"
      />
      <NumberRow label="Backdrop blur" prop="backdropBlur" rules={{ min: 0, max: 200 }} unit="px" />
      <EnumRow label="Blend mode" prop="mixBlendMode" options={opts([...BLEND_MODE_VALUES])} />
      <ClipRows />
      <TransitionRow />
    </>
  );
}

type Background = NonNullable<StyleProps["backgroundAsset"]>;
const BG = StylePropsSchema.shape.backgroundAsset.unwrap().shape;

export function BackgroundImageRow() {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const assets = useEditor((s) => s.doc.assets);
  const r = ctx.resolve("backgroundAsset");
  const value = r.value as Background | undefined;
  const images = Object.values(assets).filter((a) => a.kind === "image");
  return (
    <PropRow label="Background image" keys={["backgroundAsset"]} wide>
      {(h) => {
        const write = (patch: Partial<Background>) =>
          h.run({
            set: {
              backgroundAsset: {
                size: "cover",
                position: "center",
                ...value,
                ...patch,
              } as Background,
            },
          });
        const upload = async () => {
          const file = await getPlatform().files.open(IMAGE_ACCEPT);
          if (!file) return;
          const result = await importImage(file);
          if (!result.ok) return h.setError(result.message);
          const added = store
            .getState()
            .dispatch([{ type: "asset.add", params: { asset: result.asset } }], {
              label: "Add asset",
            });
          if (added.ok) write({ assetId: result.asset.id });
          else h.setError(added.error.message);
        };
        return (
          <div className="stack">
            <select
              className="input si-select"
              aria-label="Background image"
              value={r.state === "set" ? (value?.assetId ?? "") : ""}
              onChange={(e) =>
                e.target.value
                  ? write({ assetId: e.target.value })
                  : h.run({ unset: ["backgroundAsset"] })
              }
            >
              <option value="">{r.state === "inherited" ? "Inherited" : "None"}</option>
              {images.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <Button onPress={() => void upload()}>Upload background</Button>
            {value ? (
              <div className="si-pair">
                <select
                  className="input si-select"
                  aria-label="Background size"
                  value={value.size ?? "auto"}
                  onChange={(e) => write({ size: BG.size.unwrap().parse(e.target.value) })}
                >
                  {BG.size.unwrap().options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
                <select
                  className="input si-select"
                  aria-label="Background position"
                  value={value.position ?? "center"}
                  onChange={(e) => write({ position: BG.position.unwrap().parse(e.target.value) })}
                >
                  {BG.position.unwrap().options.map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
                <label className="si-check">
                  <input
                    type="checkbox"
                    checked={value.repeat ?? false}
                    onChange={(e) => write({ repeat: e.target.checked })}
                  />
                  Tile
                </label>
              </div>
            ) : null}
          </div>
        );
      }}
    </PropRow>
  );
}
