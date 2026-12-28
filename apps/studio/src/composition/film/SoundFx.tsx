import {
  type Composition,
  EQ_KINDS,
  type EqBand,
  type EqKind,
  type LayerOf,
  SOUND_FX_DEFAULTS,
  type SoundFx,
} from "@rune/document";
import { activeBands, design, gainOf } from "@rune/render/eq";
import { Plus, Trash2 } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useMemo, useRef, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { IconButton } from "../../ui/primitives.tsx";
import { useSession } from "../context.tsx";
import { setOp } from "../edits.ts";
import { drag } from "../gesture.ts";
import { Line, Section, Select, Toggle } from "../inspector/parts.tsx";
import { NumberField } from "../ValueFields.tsx";

const KINDS: Record<EqKind, string> = {
  lowcut: "Low cut",
  lowshelf: "Low shelf",
  bell: "Bell",
  highshelf: "High shelf",
  highcut: "High cut",
};
/** Clear and near: rumble out, less boom, a little more presence. */
const VOICE: SoundFx = {
  noise: SOUND_FX_DEFAULTS.noise,
  eq: {
    bands: [
      { kind: "lowcut", freq: 80, gain: 0, q: 0.707 },
      { kind: "bell", freq: 250, gain: -2.5, q: 1 },
      { kind: "bell", freq: 3500, gain: 2.5, q: 0.8 },
      { kind: "highshelf", freq: 9000, gain: 1.5, q: 0.707 },
    ],
  },
  comp: SOUND_FX_DEFAULTS.comp,
};

const W = 240;
const H = 96;
const RANGE = 18;
const xOf = (freq: number) => (Math.log10(freq / 20) / 3) * W;
const freqOf = (x: number) => 20 * 10 ** ((x / W) * 3);
const yOf = (gain: number) => H / 2 - (gain / RANGE) * (H / 2);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const cuts = (b: EqBand) => b.kind === "lowcut" || b.kind === "highcut";
const RATE = 48000;

/** What the equaliser does, drawn from the filters that are heard. Drag a point to change it. */
function Response({
  bands,
  picked,
  onPick,
  onDrag,
  locked,
}: {
  bands: readonly EqBand[];
  picked: number;
  onPick(i: number): void;
  onDrag(e: ReactPointerEvent, i: number): void;
  locked: boolean;
}) {
  const path = useMemo(() => {
    const filters = activeBands(bands).map((b) => design(b, RATE));
    let d = "";
    for (let x = 0; x <= W; x += 2) {
      const gain = filters.reduce((sum, f) => sum + gainOf(f, Math.min(20000, freqOf(x)), RATE), 0);
      d += `${x ? "L" : "M"}${x} ${clamp(yOf(gain), -2, H + 2).toFixed(1)}`;
    }
    return d;
  }, [bands]);
  return (
    <svg className="eq" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Equaliser curve">
      <path
        className="eq-grid"
        d={`M0 ${H / 2}H${W}M${xOf(100)} 0V${H}M${xOf(1000)} 0V${H}M${xOf(10000)} 0V${H}`}
      />
      <path className="eq-line" d={path} />
      {bands.map((b, i) =>
        b.off ? null : (
          <circle
            // biome-ignore lint/suspicious/noArrayIndexKey: a band is known by its place
            key={i}
            className="eq-dot"
            data-active={picked === i || undefined}
            cx={xOf(b.freq)}
            cy={yOf(cuts(b) ? 0 : clamp(b.gain, -RANGE, RANGE))}
            r={5}
            onPointerDown={(e) => {
              onPick(i);
              if (!locked) onDrag(e, i);
            }}
          />
        ),
      )}
    </svg>
  );
}

/** Noise reduction, equaliser and compressor of one clip. */
export function SoundFxSection({
  comp,
  layer,
}: {
  comp: Composition;
  layer: LayerOf<"video"> | LayerOf<"audio">;
}) {
  const session = useSession();
  const [band, setBand] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const fx = layer.props.sound ?? {};
  const locked = Boolean(layer.locked);
  const op = (next: SoundFx) => {
    const kept = Object.fromEntries(Object.entries(next).filter(([, v]) => v));
    return [setOp(comp, layer.id, "props.sound", Object.keys(kept).length ? kept : undefined)];
  };
  /** Switched off it keeps its settings. */
  const turn = (key: keyof SoundFx, on: boolean, label: string) => {
    const now = fx[key];
    const next = now ? { ...now, off: on ? undefined : true } : SOUND_FX_DEFAULTS[key];
    session.run(op({ ...fx, [key]: next }), label);
  };
  const number = (
    label: string,
    name: string,
    value: number,
    range: { min: number; max: number; unit?: string; step?: number },
    to: (v: number) => SoundFx,
  ) => (
    <Line label={label}>
      <NumberField
        label={name}
        value={value}
        disabled={locked}
        {...range}
        onValue={(v, edit) => edit.apply(op(to(v)), `${layer.id}:${name}`)}
      />
    </Line>
  );
  const { noise, eq, comp: press } = fx;
  const bands = eq?.bands ?? [];
  const at = Math.min(band, bands.length - 1);
  const now = bands[at];
  const withBand = (i: number, next: EqBand | null): SoundFx => ({
    ...fx,
    eq: {
      ...eq,
      bands: next ? bands.map((b, k) => (k === i ? next : b)) : bands.filter((_, k) => k !== i),
    },
  });
  const dragBand = (e: ReactPointerEvent, i: number) => {
    const b = bands[i];
    const box = root.current?.querySelector(".eq")?.getBoundingClientRect();
    if (!b || !box || e.button !== 0) return;
    e.preventDefault();
    const edit = session.begin("Equaliser");
    const x = xOf(b.freq);
    drag(e, {
      move(_, dx, dy) {
        const freq = clamp(Math.round(freqOf(x + (dx / box.width) * W)), 20, 20000);
        const gain = cuts(b)
          ? b.gain
          : clamp(Math.round((b.gain - (dy / box.height) * 2 * RANGE) * 10) / 10, -RANGE, RANGE);
        edit.update(op(withBand(i, { ...b, freq, gain })));
      },
      end: (moved) => (moved ? edit.commit() : edit.cancel()),
      cancel: () => edit.cancel(),
    });
  };
  return (
    <Section
      label="Sound effects"
      title="Sound effects"
      actions={
        <RacButton
          className="btn btn-small"
          aria-label="Set for a voice"
          isDisabled={locked}
          onPress={() => session.run(op(VOICE), "Voice sound")}
        >
          Voice
        </RacButton>
      }
    >
      <div ref={root}>
        <Line label="Noise reduction">
          <Toggle
            label="Noise reduction"
            value={Boolean(noise && !noise.off)}
            onChange={(on) => turn("noise", on, "Noise reduction")}
            disabled={locked}
          />
        </Line>
        {noise && !noise.off
          ? number(
              "Amount",
              "Noise reduction amount",
              noise.amount,
              { min: 0, max: 40, unit: "dB" },
              (amount) => ({ ...fx, noise: { ...noise, amount } }),
            )
          : null}
        <Line label="Equaliser">
          <Toggle
            label="Equaliser"
            value={Boolean(eq && !eq.off)}
            onChange={(on) => turn("eq", on, "Equaliser")}
            disabled={locked}
          />
        </Line>
        {eq && !eq.off ? (
          <>
            <Response
              bands={bands}
              picked={at}
              onPick={setBand}
              onDrag={dragBand}
              locked={locked}
            />
            <Line label="Band">
              <select
                className="input"
                aria-label="Equaliser band"
                value={at}
                onChange={(e) => setBand(Number(e.target.value))}
              >
                {bands.map((b, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a band is known by its place
                  <option key={i} value={i}>
                    {`${i + 1}. ${KINDS[b.kind]}`}
                  </option>
                ))}
              </select>
              <IconButton
                icon={Plus}
                label="Add band"
                isDisabled={locked || bands.length >= 8}
                onPress={() => {
                  const more: EqBand = { kind: "bell", freq: 1000, gain: 0, q: 1 };
                  session.run(op({ ...fx, eq: { ...eq, bands: [...bands, more] } }), "Add band");
                  setBand(bands.length);
                }}
              />
              <IconButton
                icon={Trash2}
                label="Remove band"
                isDisabled={locked || !now}
                onPress={() => session.run(op(withBand(at, null)), "Remove band")}
              />
            </Line>
            {now ? (
              <>
                <Select
                  label="Kind"
                  name="Band kind"
                  value={now.kind}
                  options={EQ_KINDS.map((k) => [k, KINDS[k]] as const)}
                  onChange={(kind) =>
                    session.run(op(withBand(at, { ...now, kind: kind as EqKind })), "Band kind")
                  }
                  disabled={locked}
                />
                {number(
                  "Frequency",
                  "Band frequency",
                  now.freq,
                  { min: 20, max: 20000, unit: "Hz" },
                  (freq) => withBand(at, { ...now, freq }),
                )}
                {cuts(now)
                  ? null
                  : number(
                      "Gain",
                      "Band gain",
                      now.gain,
                      { min: -24, max: 24, unit: "dB", step: 0.1 },
                      (gain) => withBand(at, { ...now, gain }),
                    )}
                {number(
                  "Width",
                  "Band Q",
                  now.q,
                  { min: 0.1, max: 18, unit: "Q", step: 0.1 },
                  (q) => withBand(at, { ...now, q }),
                )}
              </>
            ) : null}
          </>
        ) : null}
        <Line label="Compressor">
          <Toggle
            label="Compressor"
            value={Boolean(press && !press.off)}
            onChange={(on) => turn("comp", on, "Compressor")}
            disabled={locked}
          />
        </Line>
        {press && !press.off ? (
          <>
            {number(
              "Threshold",
              "Compressor threshold",
              press.threshold,
              { min: -60, max: 0, unit: "dB" },
              (threshold) => ({ ...fx, comp: { ...press, threshold } }),
            )}
            {number(
              "Ratio",
              "Compressor ratio",
              press.ratio,
              { min: 1, max: 20, unit: ":1", step: 0.1 },
              (ratio) => ({ ...fx, comp: { ...press, ratio } }),
            )}
            {number(
              "Attack",
              "Compressor attack",
              press.attack,
              { min: 0.1, max: 200, unit: "ms" },
              (attack) => ({ ...fx, comp: { ...press, attack } }),
            )}
            {number(
              "Release",
              "Compressor release",
              press.release,
              { min: 5, max: 3000, unit: "ms" },
              (release) => ({ ...fx, comp: { ...press, release } }),
            )}
            <Line label="Auto level">
              <Toggle
                label="Auto level"
                value={press.makeup === undefined}
                onChange={(on) =>
                  session.run(
                    op({ ...fx, comp: { ...press, makeup: on ? undefined : 0 } }),
                    "Compressor level",
                  )
                }
                disabled={locked}
              />
            </Line>
            {press.makeup === undefined
              ? null
              : number(
                  "Level",
                  "Compressor level",
                  press.makeup,
                  { min: -24, max: 24, unit: "dB", step: 0.1 },
                  (makeup) => ({ ...fx, comp: { ...press, makeup } }),
                )}
          </>
        ) : null}
      </div>
    </Section>
  );
}
