import {
  type Composition,
  type Layer,
  type LayerOf,
  type ParticlesProps,
  type RuneDocument,
  sourceLayers,
} from "@rune/document";
import { RefreshCw } from "lucide-react";
import { IconButton } from "../../ui/primitives.tsx";
import { rectPath } from "../geometry.ts";
import { Line, Section, Select, Toggle } from "../inspector/parts.tsx";
import { newSeed } from "../type-edits.ts";
import { NumberField } from "../ValueFields.tsx";
import { useLayerFields } from "./fields.tsx";
import { ColorRamp, CurveRamp } from "./RampFields.tsx";

type Shape = ParticlesProps["emitter"]["shape"];
type Look = ParticlesProps["look"];

const LOOKS = [
  ["circle", "Dots"],
  ["square", "Squares"],
  ["streak", "Streaks"],
  ["liquid", "Drops"],
  ["asset", "Pictures"],
] as const;

/** Layers something can come off. */
export const givers = (comp: Composition, layer: Layer): Layer[] =>
  Object.values(comp.layers).filter(
    (l) =>
      l.id !== layer.id &&
      !["audio", "video", "adjustment", "null", "fluid"].includes(l.type) &&
      !(layer.type === "particles" && l.type === "particles"),
  );

export function ParticlesSection({
  doc,
  comp,
  layer,
}: {
  doc: RuneDocument;
  comp: Composition;
  layer: LayerOf<"particles">;
}) {
  const p = layer.props;
  const { shape } = p.emitter;
  const { look } = p;
  const { set, op, rows, range, number, disabled } = useLayerFields(comp, layer);
  const sources = givers(comp, layer);
  const pictures = Object.values(doc.assets).filter(
    (a) => a.kind === "image" || a.kind === "vector",
  );
  const size = { v: [comp.width / 2, comp.height / 4] as [number, number] };

  const changeShape = (kind: string) => {
    const from = sources[0];
    const next: Record<Shape["kind"], Shape | null> = {
      point: { kind: "point" },
      box: { kind: "box", size: "size" in shape ? shape.size : size },
      ellipse: { kind: "ellipse", size: "size" in shape ? shape.size : size },
      path: {
        kind: "path",
        path: { v: rectPath({ x: -200, y: -200, width: 400, height: 400 }) },
      },
      layer: from ? { kind: "layer", layerId: from.id, from: "area", color: true } : null,
    };
    set("emitter.shape", next[kind as Shape["kind"]], "Emitter");
  };
  const changeLook = (kind: string) => {
    const picture = pictures[0];
    const next: Record<Look["kind"], Look | null> = {
      circle: { kind: "circle", softness: 0.5 },
      square: { kind: "square" },
      streak: { kind: "streak", length: 0.08 },
      liquid: { kind: "liquid", merge: 0.5 },
      asset: picture ? { kind: "asset", assetIds: [picture.id] } : null,
    };
    set("look", next[kind as Look["kind"]], "Look");
  };

  return (
    <>
      <Section label="Emitter" title="Emitter">
        <Select
          label="From"
          name="Emitter shape"
          value={shape.kind}
          options={[
            ["point", "Point"],
            ["box", "Rectangle"],
            ["ellipse", "Ellipse"],
            ["path", "Path"],
            ...(sources.length ? [["layer", "Layer"] as const] : []),
          ]}
          onChange={changeShape}
          disabled={disabled}
        />
        {shape.kind === "layer" ? (
          <>
            <Select
              label="Layer"
              name="Emitter layer"
              value={sourceLayers(layer)[0]?.layerId ?? ""}
              options={sources.map((l) => [l.id, l.name] as const)}
              onChange={(id) => set("emitter.shape.layerId", id, "Emitter layer")}
              disabled={disabled}
            />
            <Select
              label="Part"
              name="Part of the layer"
              value={shape.from}
              options={[
                ["area", "All of it"],
                ["edge", "Outline"],
              ]}
              onChange={(v) => set("emitter.shape.from", v, "Emitter")}
              disabled={disabled}
            />
            <Line label="Its colours">
              <Toggle
                label="Its colours"
                value={Boolean(shape.color)}
                onChange={(v) => set("emitter.shape.color", v || undefined, "Emitter colours")}
                disabled={disabled}
              />
            </Line>
            <Line label="Sweep">
              <Toggle
                label="Sweep"
                value={Boolean(shape.sweep)}
                onChange={(v) =>
                  set(
                    "emitter.shape.sweep",
                    v
                      ? {
                          direction: 0,
                          width: 0.08,
                          progress: {
                            v: 0,
                            keys: [
                              { t: layer.start, v: 0 },
                              { t: Math.min(layer.end, layer.start + 2), v: 1 },
                            ],
                          },
                        }
                      : undefined,
                    "Sweep",
                  )
                }
                disabled={disabled}
              />
            </Line>
            {rows("emitter.shape.sweep.progress")}
            {shape.sweep
              ? number("emitter.shape.sweep.direction", "Sweep direction", shape.sweep.direction, {
                  min: -36000,
                  max: 36000,
                  unit: "°",
                })
              : null}
            {shape.sweep
              ? number("emitter.shape.sweep.width", "Sweep width", shape.sweep.width, {
                  min: 0.001,
                  max: 1,
                  scale: 100,
                  unit: "%",
                })
              : null}
          </>
        ) : null}
        {shape.kind === "ellipse" ? (
          <Line label="Edge only">
            <Toggle
              label="Edge only"
              value={Boolean(shape.edge)}
              onChange={(v) => set("emitter.shape.edge", v || undefined, "Edge only")}
              disabled={disabled}
            />
          </Line>
        ) : null}
        {rows("emitter.shape.size", "emitter.shape.path", "emitter.position", "rate")}
        {number("prewarm", "Run before", p.prewarm ?? 0, {
          min: 0,
          max: 36000,
          step: 0.1,
          unit: "s",
        })}
        <Line label="Burst">
          <Toggle
            label="Burst"
            value={Boolean(p.bursts?.length)}
            onChange={(v) => set("bursts", v ? [{ t: 0, count: 200 }] : undefined, "Burst")}
            disabled={disabled}
          />
        </Line>
        {(p.bursts ?? []).map((_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a burst is its place in the list
          <Burst key={i} index={i} layer={layer} comp={comp} />
        ))}
      </Section>

      <Section
        label="Particle motion"
        title="Motion"
        actions={
          <IconButton
            icon={RefreshCw}
            label="New pattern"
            isDisabled={disabled}
            onPress={() => set("seed", newSeed(p.seed), "New pattern")}
          />
        }
      >
        {range("life", "Life", p.life, { min: 0.01, max: 600, step: 0.1, unit: "s" })}
        {range("speed", "Speed", p.speed, { min: 0, max: 100000 })}
        {rows("direction", "spread")}
        <Line label="Gravity">
          <GravityFields comp={comp} layer={layer} />
        </Line>
        {number("drag", "Air drag", p.drag ?? 0, { min: 0, max: 100, step: 0.1 })}
        {number("emitter.inherit", "Follow", p.emitter.inherit ?? 0, {
          min: -10,
          max: 10,
          scale: 100,
          unit: "%",
        })}
        <Line label="Turbulence">
          <Toggle
            label="Turbulence"
            value={Boolean(p.turbulence)}
            onChange={(v) =>
              set(
                "turbulence",
                v ? { amount: { v: 60 }, scale: 300, speed: 0.4 } : undefined,
                "Turbulence",
              )
            }
            disabled={disabled}
          />
        </Line>
        {rows("turbulence.amount")}
        {p.turbulence
          ? number("turbulence.scale", "Swirl size", p.turbulence.scale, {
              min: 1,
              max: 10000,
            })
          : null}
        {p.turbulence
          ? number("turbulence.speed", "Swirl speed", p.turbulence.speed, {
              min: 0,
              max: 100,
              step: 0.1,
            })
          : null}
        {number("depth", "Depth", p.depth ?? 0, { min: 0, max: 1, scale: 100, unit: "%" })}
      </Section>

      <Section label="Particle look" title="Look">
        <Select
          label="Shape"
          name="Particle shape"
          value={look.kind}
          options={LOOKS.filter(([kind]) => kind !== "asset" || pictures.length > 0)}
          onChange={changeLook}
          disabled={disabled}
        />
        {look.kind === "asset" ? (
          <Select
            label="Picture"
            name="Particle picture"
            value={look.assetIds[0] ?? ""}
            options={pictures.map((a) => [a.id, a.name] as const)}
            onChange={(id) => set("look.assetIds", [id], "Particle picture")}
            disabled={disabled}
          />
        ) : null}
        {look.kind === "circle"
          ? number("look.softness", "Softness", look.softness, {
              min: 0,
              max: 1,
              scale: 100,
              unit: "%",
            })
          : null}
        {look.kind === "streak"
          ? number("look.length", "Length", look.length, { min: 0, max: 10, step: 0.01, unit: "s" })
          : null}
        {look.kind === "liquid"
          ? number("look.merge", "Merge", look.merge, { min: 0, max: 1, scale: 100, unit: "%" })
          : null}
        {range("size", "Size", p.size, { min: 0, max: 10000 })}
        <OverLife
          label="Size curve"
          stops={p.sizeOverLife}
          disabled={disabled}
          set={(v) => op("sizeOverLife", v)}
          run={(v, label) => set("sizeOverLife", v, label)}
        />
        <OverLife
          label="Fade curve"
          stops={p.opacityOverLife}
          disabled={disabled}
          set={(v) => op("opacityOverLife", v)}
          run={(v, label) => set("opacityOverLife", v, label)}
        />
        <ColorRamp
          label="Colours"
          stops={p.colorOverLife}
          disabled={disabled}
          onValue={(v) => [op("colorOverLife", v)]}
        />
        {p.colorOverLife.length > 1 ? (
          <Line label="One each">
            <Toggle
              label="One colour each"
              value={Boolean(p.oneColor)}
              onChange={(v) => set("oneColor", v || undefined, "One colour each")}
              disabled={disabled}
            />
          </Line>
        ) : null}
        {look.kind === "circle" || look.kind === "liquid" ? null : (
          <>
            {range("rotation", "Rotation", p.rotation ?? [0, 0], {
              min: -36000,
              max: 36000,
              unit: "°",
            })}
            {range("spin", "Spin", p.spin ?? [0, 0], { min: -36000, max: 36000, unit: "°" })}
          </>
        )}
        <Line label="Add light">
          <Toggle
            label="Add light"
            value={p.overlap === "add"}
            onChange={(v) => set("overlap", v ? "add" : "normal", "Add light")}
            disabled={disabled}
          />
        </Line>
        {number("max", "At most", p.max, { min: 1, max: 100000, whole: true })}
      </Section>
    </>
  );
}

type Own = { comp: Composition; layer: LayerOf<"particles"> };

function GravityFields({ comp, layer }: Own) {
  const { op, disabled } = useLayerFields(comp, layer);
  const [x, y] = layer.props.gravity ?? [0, 0];
  const limits = { min: -1e5, max: 1e5, disabled };
  return (
    <span className="num-pair">
      <NumberField
        label="Gravity X"
        value={x}
        {...limits}
        onValue={(v, edit) => edit.apply([op("gravity", [v, y])], `${layer.id}:gravity`)}
      />
      <NumberField
        label="Gravity Y"
        value={y}
        {...limits}
        onValue={(v, edit) => edit.apply([op("gravity", [x, v])], `${layer.id}:gravity`)}
      />
    </span>
  );
}

/** When, and how many. */
function Burst({ comp, layer, index }: Own & { index: number }) {
  const { op, disabled } = useLayerFields(comp, layer);
  const bursts = layer.props.bursts ?? [];
  const burst = bursts[index];
  if (!burst) return null;
  const change = (by: Partial<typeof burst>) =>
    op(
      "bursts",
      bursts.map((b, n) => (n === index ? { ...b, ...by } : b)),
    );
  return (
    <>
      <Line label="Burst at">
        <NumberField
          label={`Burst ${index + 1} time`}
          value={burst.t}
          min={0}
          max={36000}
          step={0.1}
          unit="s"
          disabled={disabled}
          onValue={(t, edit) => edit.apply([change({ t })], `${layer.id}:burst`)}
        />
      </Line>
      <Line label="Burst count">
        <NumberField
          label={`Burst ${index + 1} count`}
          value={burst.count}
          min={1}
          max={50000}
          disabled={disabled}
          onValue={(n, edit) => edit.apply([change({ count: Math.round(n) })], `${layer.id}:burst`)}
        />
      </Line>
    </>
  );
}

const FULL = [
  { t: 0, v: 1 },
  { t: 1, v: 0 },
];

function OverLife({
  label,
  stops,
  disabled,
  set,
  run,
}: {
  label: string;
  stops: { t: number; v: number }[] | undefined;
  disabled: boolean;
  set: (v: { t: number; v: number }[]) => ReturnType<ReturnType<typeof useLayerFields>["op"]>;
  run: (v: unknown, label: string) => void;
}) {
  return (
    <div className="sim-group">
      <Line label={label}>
        <Toggle
          label={label}
          value={Boolean(stops)}
          onChange={(v) => run(v ? FULL : undefined, label)}
          disabled={disabled}
        />
      </Line>
      {stops && !disabled ? (
        <CurveRamp label={label} stops={stops} onValue={(v) => [set(v)]} />
      ) : null}
    </div>
  );
}
