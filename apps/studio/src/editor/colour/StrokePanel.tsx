/** Stroke and corners. Sides and corners are chosen on a picture of the box. */
import { createLucideIcon, Minus, Plus, RotateCcw, Scan, Square } from "lucide-react";
import { useState } from "react";
import { IconAction, IconChoice, Named, NumberField, PanelSection } from "../controls/index.tsx";
import { RADIUS_RULES } from "../inspector/fields.tsx";
import type { StyleChange } from "../inspector/style-context.tsx";
import { listTokens, tokenName } from "../inspector/tokens-list.ts";
import { formatLength, type LengthValue, parseLength, stepLength } from "../inspector/units.ts";
import { alike } from "./alike.ts";
import { ColourField } from "./ColourField.tsx";
import { Amount, useLayered } from "./parts.tsx";
import {
  CORNER_KEYS,
  CORNERS,
  type Corner,
  cornerKey,
  editStroke,
  hasStroke,
  type Line,
  type LineStyle,
  noStroke,
  type Place,
  partOf,
  readStroke,
  SIDES,
  type Side,
  STROKE_KEYS,
  shared,
} from "./stroke.ts";

const icon = (name: string, ...paths: string[]) =>
  createLucideIcon(
    name,
    paths.map((d, i) => ["path", { d, key: String(i) }] as [string, Record<string, string>]),
  );
const Solid = icon("line-solid", "M3 12h18");
const Dashed = icon("line-dashed", "M3 12h4", "M10 12h4", "M17 12h4");
const Dotted = icon("line-dotted", "M4 12h.01", "M9.3 12h.01", "M14.6 12h.01", "M20 12h.01");

const STYLES = [
  { id: "solid" as LineStyle, label: "Solid", icon: Solid },
  { id: "dashed" as LineStyle, label: "Dashed", icon: Dashed },
  { id: "dotted" as LineStyle, label: "Dotted", icon: Dotted },
];
const PLACES = [
  {
    id: "inside" as Place,
    label: "Inside",
    icon: icon("stroke-in", "M4 4h16v16H4z", "M8 8h8v8H8z"),
  },
  { id: "centre" as Place, label: "Centre", icon: Square },
  { id: "outside" as Place, label: "Outside", icon: Scan },
];

const SIDE_NAME: Record<Side, string> = {
  Top: "Top",
  Right: "Right",
  Bottom: "Bottom",
  Left: "Left",
};
const CORNER_NAME: Record<Corner, string> = {
  TopLeft: "Top left",
  TopRight: "Top right",
  BottomRight: "Bottom right",
  BottomLeft: "Bottom left",
};

/** A box whose edges or corners can be chosen; the middle means all of them. */
function BoxPicker<T extends string>({
  label,
  parts,
  names,
  value,
  uneven,
  onChange,
}: {
  label: string;
  parts: readonly T[];
  names: Record<T, string>;
  value: T | null;
  /** They differ, which the middle shows. */
  uneven: boolean;
  onChange: (part: T | null) => void;
}) {
  return (
    <div
      className="bp"
      role="radiogroup"
      aria-label={label}
      data-uneven={uneven ? "" : undefined}
      data-corners={"TopLeft" in names ? "" : undefined}
    >
      {[null, ...parts].map((p) => (
        // biome-ignore lint/a11y/useSemanticElements: a part of a drawn box in a single choice
        <button
          key={p ?? "all"}
          type="button"
          role="radio"
          data-part={p ?? "all"}
          aria-checked={value === p}
          aria-label={p ? names[p] : "All"}
          title={p ? names[p] : "All"}
          onClick={() => onChange(p === value ? null : p)}
        />
      ))}
    </div>
  );
}

export function BorderPanel() {
  const { ctx, mixed, own } = useLayered(STROKE_KEYS);
  const [error, setError] = useState<string | null>(null);
  const [side, setSide] = useState<Side | null>(null);
  const base = ctx.target === "base";
  const stroke = readStroke(ctx.node.style, ctx.target, ctx.viewport);
  const drawn = mixed || hasStroke(stroke);
  const lines = side ? [stroke.sides[SIDES.indexOf(side)] as Line] : stroke.sides;
  const apply = (change: StyleChange, label = "Stroke", group = "stroke") =>
    setError(ctx.apply(change, label, group));
  const edit = (patch: Partial<Line> & { place?: Place }) =>
    apply(editStroke(stroke, patch.place ? null : side, patch, base));
  const width = mixed ? undefined : shared(lines, "width");
  const colour = shared(lines, "colour");
  const style = mixed ? undefined : shared(lines, "style");
  const uneven =
    !alike(stroke.sides[0], stroke.sides[1]) ||
    (["width", "style", "colour"] as const).some(
      (k) => shared(stroke.sides, k) === undefined && stroke.sides.some((l) => l[k] !== undefined),
    );
  const live = ctx.effective(stroke.place === "inside" ? "borderTopColor" : "outlineColor");

  const add = () => {
    const line = Object.keys(ctx.dna.color).find((k) => ctx.dna.color[k]?.role === "border");
    setSide(null);
    apply(
      editStroke(
        { place: "inside", sides: stroke.sides },
        null,
        { width: 1, style: "solid", ...(line && { colour: { token: `color.${line}` } }) },
        base,
      ),
      "Add stroke",
    );
  };

  return (
    <PanelSection
      id="stroke"
      title="Stroke"
      summary={mixed ? "Mixed" : drawn ? `${width ?? "Mixed"} px` : ""}
      actions={
        <>
          {own && !base ? (
            <IconAction
              label="Reset stroke"
              icon={RotateCcw}
              onPress={() => apply({ unset: [...STROKE_KEYS] }, "Reset stroke")}
            />
          ) : null}
          {drawn ? (
            <IconAction
              label="Remove stroke"
              icon={Minus}
              onPress={() => apply(noStroke(base), "Remove stroke")}
            />
          ) : (
            <IconAction label="Add stroke" icon={Plus} onPress={add} />
          )}
        </>
      }
    >
      {drawn ? (
        <div className="st">
          {stroke.place === "inside" || mixed ? (
            <BoxPicker
              label="Sides"
              parts={SIDES}
              names={SIDE_NAME}
              value={side}
              uneven={uneven}
              onChange={setSide}
            />
          ) : null}
          <div className="st-fields">
            <Named label={side ? `${SIDE_NAME[side]} colour` : "Colour"}>
              <ColourField
                label={side ? `${SIDE_NAME[side]} stroke colour` : "Stroke colour"}
                value={mixed ? undefined : colour}
                effective={
                  mixed || (colour === undefined && lines.some((l) => l.colour !== undefined))
                    ? "Mixed"
                    : live
                }
                none={false}
                onPick={(v) => edit({ colour: v })}
                onError={setError}
              />
            </Named>
            <div className="ct-cells">
              <Amount
                label={side ? `${SIDE_NAME[side]} stroke width` : "Stroke width"}
                caption={side ? `${SIDE_NAME[side]} width` : "Width"}
                unit="px"
                value={width}
                effective="Mixed"
                min={0}
                max={64}
                onChange={(v) => edit({ width: v })}
              />
              <Named label="Line">
                <IconChoice<LineStyle>
                  label="Stroke style"
                  value={style ?? null}
                  options={STYLES}
                  onChange={(v) => edit({ style: v })}
                />
              </Named>
            </div>
          </div>
        </div>
      ) : null}
      {drawn ? (
        <Named label="Position">
          <IconChoice<Place>
            words
            label="Stroke position"
            value={mixed ? null : stroke.place}
            options={PLACES}
            onChange={(place) => {
              setSide(null);
              edit({ place });
            }}
          />
        </Named>
      ) : null}
      <Corners />
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
    </PanelSection>
  );
}

type Radius = LengthValue | { token: string };

export function Corners() {
  const { ctx, mixed } = useLayered(["borderRadius", ...CORNER_KEYS]);
  const [corner, setCorner] = useState<Corner | null>(null);
  const [error, setError] = useState<string | null>(null);
  const values = CORNERS.map((c) =>
    partOf(ctx.node.style, ctx.target, ctx.viewport, cornerKey(c), "borderRadius"),
  ) as (Radius | undefined)[];
  const uneven = values.some((v) => !alike(v, values[0]));
  const value = mixed ? undefined : corner ? values[CORNERS.indexOf(corner)] : values[0];
  const seen =
    mixed || (!corner && uneven) ? "Mixed" : ctx.effective(cornerKey(corner ?? "TopLeft"));
  const tokens = listTokens(ctx.dna, "radius");
  const plain = (text: string) => tokens.find((t) => t.key === text.trim())?.detail ?? text;
  return (
    <div className="st">
      <BoxPicker
        label="Corners"
        parts={CORNERS}
        names={CORNER_NAME}
        value={corner}
        uneven={uneven}
        onChange={setCorner}
      />
      <div className="st-fields">
        <NumberField<Radius>
          label={corner ? `${CORNER_NAME[corner]} radius` : "Radius"}
          value={!corner && uneven ? undefined : value}
          effective={seen}
          error={error}
          toText={(v) => (typeof v === "object" ? (tokenName(v) ?? "") : formatLength(v))}
          parse={(text) => {
            const token = tokens.find((t) => t.key === text.trim());
            return token
              ? { ok: true, value: { token: token.path } }
              : parseLength(text, RADIUS_RULES);
          }}
          step={(text, dir, shift) =>
            stepLength(
              plain(text || (seen === "Mixed" ? "0" : (seen ?? "0"))),
              dir,
              shift,
              RADIUS_RULES,
            )
          }
          presets={[
            { id: "square", label: "Square", hint: "0", value: 0 },
            ...tokens.map((t) => ({
              id: t.path,
              label: t.key,
              hint: t.detail,
              value: { token: t.path },
            })),
            { id: "round", label: "Round", hint: "9999", value: 9999 },
          ]}
          onReset={() =>
            setError(
              ctx.apply({ unset: ["borderRadius", ...CORNER_KEYS] }, "Reset radius", "radius"),
            )
          }
          onCommit={(v) =>
            setError(
              ctx.apply(
                v === undefined
                  ? { unset: corner ? [cornerKey(corner)] : ["borderRadius", ...CORNER_KEYS] }
                  : {
                      set: { [cornerKey(corner)]: v },
                      ...(!corner && { unset: CORNER_KEYS }),
                    },
                "Radius",
                "radius",
              ),
            )
          }
        />
      </div>
    </div>
  );
}
