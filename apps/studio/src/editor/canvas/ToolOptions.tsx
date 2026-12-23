/** Settings of the tool in hand, or of the shapes that are selected. Floats over the canvas. */

import { SIZE_PRESETS } from "@rune/patterns/sizes";
import { ChevronDown, Lock, X } from "lucide-react";
import type { ReactNode } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { targetsOf } from "../commands.ts";
import { IconAction, NumberField } from "../controls/index.tsx";
import { DEVICES, sizeNamed } from "../frames/layout.ts";
import { typedNumber } from "../geometry/typed.ts";
import { DEFAULT_SIZE } from "../insert.ts";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { repeatNodes } from "./duplicates.ts";
import { scaleBy } from "./handle-gestures.ts";
import { PaintButton } from "./PaintButton.tsx";
import { lookOf, type Repeat, toolState, useToolState } from "./tool-state.ts";
import { TOOLS } from "./tools.ts";
import { getView } from "./view.ts";

/** A whole number with limits. */
export function Amount({
  label,
  value,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number | undefined;
  min: number;
  max: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const read = (text: string) => {
    const n = typedNumber(text, value ?? min);
    return n === null
      ? { ok: false as const, error: "Type a number." }
      : { ok: true as const, value: Math.min(max, Math.max(min, Math.round(n))) };
  };
  return (
    <span className="opt-amount">
      <span aria-hidden>{label}</span>
      <NumberField<number>
        label={label}
        value={value}
        toText={String}
        parse={read}
        step={(text, dir, shift) => read(String((Number(text) || 0) + dir * (shift ? 10 : 1)))}
        onCommit={(v) => v !== undefined && onChange(v)}
        inputMode="decimal"
        {...(unit && { unit })}
      />
    </span>
  );
}

const TEXT_SIZES = [12, 14, 16, 20, 24, 32, 48, 64, 96];

export function ToolOptions() {
  const store = useEditorStore();
  const tool = useEditor((s) => s.tool);
  const locked = useEditor((s) => s.toolLocked);
  const doc = useEditor((s) => s.doc);
  const device = useEditor((s) => s.device);
  const count = useEditor((s) => s.selected.length);
  const s = useToolState((x) => x);
  const set = toolState.setState;

  const bar = (name: string, children: ReactNode, close?: () => void) => (
    <div
      className="tool-options"
      role="toolbar"
      aria-label={`${name} options`}
      data-testid="tool-options"
    >
      <strong>
        {name}
        {locked ? <Lock size={11} aria-label="Kept" /> : null}
      </strong>
      {children}
      {close ? <IconAction label="Close" hint="Esc" icon={X} onPress={close} /> : null}
    </div>
  );

  if (s.repeat && count > 0) {
    const { repeat } = s;
    const change = (next: Partial<Repeat>) => set({ repeat: { ...repeat, ...next } });
    const apply = () => {
      if (repeatNodes(store, targetsOf(store), repeat)) set({ repeat: null });
    };
    return bar(
      "Repeat",
      <>
        <Amount
          label="Columns"
          value={repeat.columns}
          min={1}
          max={50}
          onChange={(columns) => change({ columns })}
        />
        <Amount
          label="Rows"
          value={repeat.rows}
          min={1}
          max={50}
          onChange={(rows) => change({ rows })}
        />
        <Amount
          label="Gap"
          value={repeat.gap}
          min={0}
          max={2000}
          onChange={(gap) => change({ gap })}
        />
        <RacButton
          className="btn btn-primary opt-go"
          isDisabled={repeat.columns * repeat.rows < 2 || repeat.columns * repeat.rows > 200}
          onPress={apply}
        >
          Repeat
        </RacButton>
      </>,
      () => set({ repeat: null }),
    );
  }

  const info = TOOLS.find((t) => t.id === tool);
  const look = lookOf(doc, tool);
  const fill = (
    <PaintButton label="Fill" value={look.fill} onChange={(paint) => set({ fill: paint })} />
  );
  const stroke = (
    <PaintButton
      label="Stroke"
      outline
      value={look.strokeWidth > 0 ? look.stroke : "none"}
      onChange={(paint) =>
        set(
          paint === "none"
            ? { strokeWidth: 0 }
            : { stroke: paint, strokeWidth: s.strokeWidth || 2 },
        )
      }
    />
  );
  const width = (
    <Amount
      label="Stroke"
      value={s.strokeWidth}
      min={0}
      max={200}
      onChange={(strokeWidth) => set({ strokeWidth })}
    />
  );
  const shape = (
    <>
      {fill}
      {stroke}
      {width}
    </>
  );
  switch (tool) {
    case "rectangle":
      return bar(
        info!.label,
        <>
          {shape}
          <Amount
            label="Corner"
            value={s.radius}
            min={0}
            max={500}
            onChange={(radius) => set({ radius })}
          />
        </>,
      );
    case "ellipse":
      return bar(info!.label, shape);
    case "shape":
      return bar("Shape", fill);
    case "polygon":
      return bar(
        info!.label,
        <>
          {shape}
          <Amount
            label="Sides"
            value={s.sides}
            min={3}
            max={64}
            onChange={(sides) => set({ sides })}
          />
        </>,
      );
    case "star":
      return bar(
        info!.label,
        <>
          {shape}
          <Amount
            label="Points"
            value={s.points}
            min={3}
            max={64}
            onChange={(points) => set({ points })}
          />
          <Amount
            label="Inner"
            unit="%"
            value={s.inner}
            min={5}
            max={98}
            onChange={(inner) => set({ inner })}
          />
        </>,
      );
    case "line":
    case "arrow":
      return bar(
        info!.label,
        <>
          <PaintButton
            label="Stroke"
            outline
            value={look.stroke}
            onChange={(paint) => paint !== "none" && set({ stroke: paint })}
          />
          <Amount
            label="Width"
            value={s.lineWidth}
            min={1}
            max={200}
            onChange={(lineWidth) => set({ lineWidth })}
          />
        </>,
      );
    case "pencil":
      return bar(
        info!.label,
        <>
          <PaintButton
            label="Stroke"
            outline
            value={look.stroke}
            onChange={(paint) => paint !== "none" && set({ stroke: paint })}
          />
          <Amount
            label="Width"
            value={s.pencilWidth}
            min={1}
            max={200}
            onChange={(pencilWidth) => set({ pencilWidth })}
          />
          <Amount
            label="Smoothing"
            unit="%"
            value={s.smoothing}
            min={0}
            max={100}
            onChange={(smoothing) => set({ smoothing })}
          />
        </>,
      );
    case "text":
      return bar(
        info!.label,
        <>
          <Amount
            label="Size"
            value={s.textSize ?? bodySize(doc)}
            min={6}
            max={400}
            onChange={(textSize) => set({ textSize })}
          />
          <Menu
            trigger={
              <RacButton className="ct-icon" aria-label="Text sizes">
                <ChevronDown size={14} aria-hidden />
              </RacButton>
            }
          >
            {TEXT_SIZES.map((n) => (
              <MenuItem key={n} id={n} onAction={() => set({ textSize: n })}>
                {String(n)}
              </MenuItem>
            ))}
          </Menu>
        </>,
      );
    case "frame": {
      const now = sizeNamed(device);
      return bar(
        info!.label,
        <Menu
          trigger={
            <RacButton
              className="btn opt-size"
              aria-label={`Frame size, ${now.label} ${now.width} × ${now.height}`}
            >
              {now.label}{" "}
              <small>
                {now.width} × {now.height}
              </small>
              <ChevronDown size={12} aria-hidden />
            </RacButton>
          }
        >
          {[...DEVICES, ...SIZE_PRESETS].map((d) => (
            <MenuItem
              key={d.id}
              id={d.id}
              hint={`${d.width} × ${d.height}`}
              onAction={() => store.getState().setDevice(d.id)}
            >
              {d.label}
            </MenuItem>
          ))}
        </Menu>,
      );
    }
    case "scale":
      return bar(
        info!.label,
        <>
          {[50, 75, 150, 200].map((percent) => (
            <RacButton
              key={percent}
              className="btn opt-step"
              isDisabled={count === 0}
              onPress={() => {
                const env = getView(store)?.env();
                if (env) scaleBy(env, targetsOf(store), percent / 100);
              }}
            >
              {percent}%
            </RacButton>
          ))}
        </>,
      );
    case "eyedropper":
      return bar(info!.label, <span className="opt-key">Shift: stroke</span>);
    case "zoom":
      return bar(info!.label, <span className="opt-key">Alt: out</span>);
    default:
      return null;
  }
}

function bodySize(doc: { dna: { text: Record<string, { size?: unknown }> } }): number {
  const size = doc.dna.text.body?.size;
  return typeof size === "number" ? size : DEFAULT_SIZE.text.h / 2;
}
