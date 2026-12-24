/** The settings of an adjustment layer. Every one of them stays editable. */
import {
  type Adjust,
  type AdjustOf,
  COLOUR_RANGES,
  HUE_RANGES,
  neutral,
} from "@rune/raster/settings";
import { useRef, useState } from "react";
import { Button } from "../ui/primitives.tsx";
import { Actions, Choice, InkField, Slide, Switch } from "./fields.tsx";
import { type Channel, ChannelChoice, CurveGraph, HistogramGraph } from "./Graphs.tsx";
import { gestureKey, usePhotoSession } from "./session.ts";
import { Stops } from "./ToolSettings.tsx";

type Set<A> = (adjust: A, key?: string) => void;
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const HUES = "linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)";
const between = (a: string, b: string) => `linear-gradient(90deg,${a},#808080,${b})`;

export function AdjustFields({ id, adjust }: { id: string; adjust: Adjust }) {
  const { client } = usePhotoSession();
  const set = (next: Adjust, key?: string) =>
    client.live(`adjust:${id}`, "setAdjust", id, next, key && `${id}:${key}`);
  return (
    <>
      <Fields a={adjust} set={set} />
      {adjust.type === "invert" || adjust.type === "lut" ? null : (
        <Actions>
          <Button onPress={() => set(neutral(adjust.type as Exclude<Adjust["type"], "lut">))}>
            Reset
          </Button>
        </Actions>
      )}
    </>
  );
}

function Fields({ a, set }: { a: Adjust; set: Set<Adjust> }) {
  switch (a.type) {
    case "levels":
      return <Levels a={a} set={set} />;
    case "curves":
      return <Curves a={a} set={set} />;
    case "brightness":
      return (
        <>
          <Share a={a} set={set} of="brightness" label="Brightness" />
          <Share a={a} set={set} of="contrast" label="Contrast" />
        </>
      );
    case "exposure":
      return (
        <>
          <Slide
            name="exposure"
            label="Exposure"
            value={a.exposure}
            min={-5}
            max={5}
            step={0.05}
            unit=" EV"
            onChange={(exposure, k) => set({ ...a, exposure }, k)}
          />
          <Slide
            name="offset"
            label="Offset"
            value={a.offset}
            min={-0.5}
            max={0.5}
            step={0.001}
            onChange={(offset, k) => set({ ...a, offset }, k)}
          />
          <Slide
            name="gamma"
            label="Gamma"
            value={a.gamma}
            min={0.1}
            max={4}
            step={0.01}
            neutral={1}
            onChange={(gamma, k) => set({ ...a, gamma }, k)}
          />
        </>
      );
    case "balance":
      return (
        <>
          <Share
            a={a}
            set={set}
            of="temperature"
            label="Temperature"
            track={between("#4b8dff", "#ffb02e")}
          />
          <Share a={a} set={set} of="tint" label="Tint" track={between("#3cc45a", "#e052d0")} />
        </>
      );
    case "hue":
      return <Hue a={a} set={set} />;
    case "vibrance":
      return (
        <>
          <Share a={a} set={set} of="vibrance" label="Vibrance" />
          <Share a={a} set={set} of="saturation" label="Saturation" />
        </>
      );
    case "colour-balance":
      return <Balance a={a} set={set} />;
    case "mono":
      return (
        <>
          {HUE_RANGES.map((n) => (
            <Slide
              key={n}
              name={n}
              label={title(n)}
              value={a[n]}
              by={100}
              min={-200}
              max={300}
              unit="%"
              onChange={(v, k) => set({ ...a, [n]: v }, k)}
            />
          ))}
          <Switch
            label="Tint"
            isOn={a.tint !== null}
            onChange={(on) => set({ ...a, tint: on ? "#8a6a3c" : null })}
          />
          {a.tint ? (
            <div className="ph-stop">
              <InkField
                label="Tint colour"
                value={a.tint}
                onChange={(tint) => set({ ...a, tint })}
              />
              <Share a={a} set={set} of="tintAmount" label="Strength" min={0} />
            </div>
          ) : null}
        </>
      );
    case "gradient-map":
      return (
        <>
          <Stops stops={a.stops} onChange={(stops, k) => set({ ...a, stops }, k)} />
          <Switch label="Reverse" isOn={a.reverse} onChange={(reverse) => set({ ...a, reverse })} />
        </>
      );
    case "mixer":
      return <Mixer a={a} set={set} />;
    case "selective":
      return <Selective a={a} set={set} />;
    case "posterise":
      return (
        <Slide
          name="levels"
          label="Steps"
          value={a.levels}
          min={2}
          max={32}
          neutral={4}
          onChange={(levels, k) => set({ ...a, levels: Math.round(levels) }, k)}
        />
      );
    case "threshold":
      return (
        <>
          <HistogramGraph />
          <Slide
            name="level"
            label="Level"
            value={a.level}
            by={255}
            min={0}
            max={255}
            neutral={128}
            onChange={(level, k) => set({ ...a, level }, k)}
          />
        </>
      );
    case "invert":
      return null;
    case "lut":
      return (
        <>
          <output className="ph-value">{a.name}</output>
          <Share a={a} set={set} of="amount" label="Strength" min={0} />
        </>
      );
  }
}

/** A share of one, shown as a percentage. */
function Share<A extends Adjust, K extends keyof A & string>({
  a,
  set,
  of,
  label,
  min = -100,
  track,
}: {
  a: A;
  set: Set<Adjust>;
  of: K;
  label: string;
  min?: number;
  track?: string;
}) {
  return (
    <Slide
      name={of}
      label={label}
      value={a[of] as number}
      by={100}
      min={min}
      max={100}
      {...(track && { track })}
      onChange={(v, k) => set({ ...a, [of]: v } as Adjust, k)}
    />
  );
}

function Levels({ a, set }: { a: AdjustOf<"levels">; set: Set<Adjust> }) {
  const [channel, setChannel] = useState<Channel>("rgb");
  const l = a[channel];
  const patch = (p: Partial<typeof l>, k?: string) => set({ ...a, [channel]: { ...l, ...p } }, k);
  const field = (
    of: "inBlack" | "inWhite" | "outBlack" | "outWhite",
    label: string,
    neutral: number,
    fit: (v: number) => number,
  ) => (
    <Slide
      name={`${channel}-${of}`}
      label={label}
      value={l[of]}
      by={255}
      min={0}
      max={255}
      neutral={neutral}
      onChange={(v, k) => patch({ [of]: fit(v) }, k)}
    />
  );
  return (
    <>
      <ChannelChoice value={channel} onChange={setChannel} />
      <HistogramGraph channel={channel} />
      {field("inBlack", "Black", 0, (v) => Math.min(v, l.inWhite - 1 / 255))}
      <Slide
        name={`${channel}-gamma`}
        label="Middle"
        value={l.gamma}
        min={0.1}
        max={5}
        step={0.01}
        neutral={1}
        onChange={(gamma, k) => patch({ gamma }, k)}
      />
      {field("inWhite", "White", 255, (v) => Math.max(v, l.inBlack + 1 / 255))}
      {field("outBlack", "Darkest result", 0, (v) => v)}
      {field("outWhite", "Brightest result", 255, (v) => v)}
    </>
  );
}

function Curves({ a, set }: { a: AdjustOf<"curves">; set: Set<Adjust> }) {
  const [channel, setChannel] = useState<Channel>("rgb");
  const key = useRef<string | null>(null);
  return (
    <>
      <ChannelChoice value={channel} onChange={setChannel} />
      <CurveGraph
        key={channel}
        channel={channel}
        points={a[channel]}
        onChange={(points, done) => {
          key.current ??= gestureKey("curve");
          set({ ...a, [channel]: points }, key.current);
          if (done) key.current = null;
        }}
      />
    </>
  );
}

function Hue({ a, set }: { a: AdjustOf<"hue">; set: Set<Adjust> }) {
  const [range, setRange] = useState<"master" | (typeof HUE_RANGES)[number]>("master");
  const of = a.colorize ? "master" : range;
  const v = a[of];
  const patch = (p: Partial<typeof v>, k: string) => set({ ...a, [of]: { ...v, ...p } }, k);
  return (
    <>
      {a.colorize ? null : (
        <Choice
          label="Colours"
          value={range}
          options={[
            { id: "master", label: "All" },
            ...HUE_RANGES.map((id) => ({ id, label: title(id) })),
          ]}
          onChange={setRange}
        />
      )}
      <Slide
        name={`${of}-h`}
        label="Hue"
        value={v.h}
        min={-180}
        max={180}
        unit="°"
        track={HUES}
        onChange={(h, k) => patch({ h }, k)}
      />
      <Slide
        name={`${of}-s`}
        label="Saturation"
        value={v.s}
        by={100}
        min={a.colorize ? 0 : -100}
        max={100}
        onChange={(s, k) => patch({ s }, k)}
      />
      <Slide
        name={`${of}-l`}
        label="Lightness"
        value={v.l}
        by={100}
        min={-100}
        max={100}
        onChange={(l, k) => patch({ l }, k)}
      />
      <Switch
        label="One colour"
        isOn={a.colorize}
        onChange={(colorize) =>
          set({
            ...a,
            colorize,
            master: colorize ? { h: 30, s: 0.4, l: 0 } : { h: 0, s: 0, l: 0 },
          })
        }
      />
    </>
  );
}

const PAIRS = [
  ["Cyan to red", "#00c8c8", "#ff3b30"],
  ["Magenta to green", "#e052d0", "#3cc45a"],
  ["Yellow to blue", "#ffd60a", "#3b6bff"],
] as const;
function Balance({ a, set }: { a: AdjustOf<"colour-balance">; set: Set<Adjust> }) {
  const [tone, setTone] = useState<"shadows" | "midtones" | "highlights">("midtones");
  return (
    <>
      <Choice
        label="Tones"
        value={tone}
        options={(["shadows", "midtones", "highlights"] as const).map((id) => ({
          id,
          label: title(id),
        }))}
        onChange={setTone}
      />
      {PAIRS.map(([label, from, to], i) => (
        <Slide
          key={label}
          name={`${tone}-${i}`}
          label={label}
          value={a[tone][i] as number}
          by={100}
          min={-100}
          max={100}
          track={between(from, to)}
          onChange={(v, k) =>
            set({ ...a, [tone]: a[tone].map((o, n) => (n === i ? v : o)) } as Adjust, k)
          }
        />
      ))}
      <Switch
        label="Keep brightness"
        isOn={a.keepLight}
        onChange={(keepLight) => set({ ...a, keepLight })}
      />
    </>
  );
}

function Mixer({ a, set }: { a: AdjustOf<"mixer">; set: Set<Adjust> }) {
  const [out, setOut] = useState<"red" | "green" | "blue">("red");
  const of = a.mono ? "red" : out;
  return (
    <>
      <Switch label="Black and white" isOn={a.mono} onChange={(mono) => set({ ...a, mono })} />
      {a.mono ? null : (
        <Choice
          label="Result"
          value={out}
          options={(["red", "green", "blue"] as const).map((id) => ({ id, label: title(id) }))}
          onChange={setOut}
        />
      )}
      {["Red", "Green", "Blue", "Constant"].map((label, i) => (
        <Slide
          key={label}
          name={`${of}-${i}`}
          label={label}
          value={a[of][i] as number}
          by={100}
          min={-200}
          max={200}
          unit="%"
          onChange={(v, k) =>
            set({ ...a, [of]: a[of].map((o, n) => (n === i ? v : o)) } as Adjust, k)
          }
        />
      ))}
    </>
  );
}

function Selective({ a, set }: { a: AdjustOf<"selective">; set: Set<Adjust> }) {
  const [range, setRange] = useState<(typeof COLOUR_RANGES)[number]>("reds");
  return (
    <>
      <Choice
        label="Colours"
        value={range}
        options={COLOUR_RANGES.map((id) => ({ id, label: title(id) }))}
        onChange={setRange}
      />
      {["Cyan", "Magenta", "Yellow", "Black"].map((label, i) => (
        <Slide
          key={label}
          name={`${range}-${i}`}
          label={label}
          value={a[range][i] as number}
          by={100}
          min={-100}
          max={100}
          unit="%"
          onChange={(v, k) =>
            set({ ...a, [range]: a[range].map((o, n) => (n === i ? v : o)) } as Adjust, k)
          }
        />
      ))}
      <Switch label="Absolute" isOn={a.absolute} onChange={(absolute) => set({ ...a, absolute })} />
    </>
  );
}
