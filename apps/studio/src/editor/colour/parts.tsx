/** Small controls shared by fill, stroke and effects. */
import type { StyleKey, StyleProps } from "@rune/document";
import { GripVertical } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { Slider, SliderThumb, SliderTrack } from "react-aria-components";
import { NumberField } from "../controls/index.tsx";
import { type StyleCtx, useStyleCtx } from "../inspector/style-context.tsx";
import { mergedStyle } from "../inspector/style-target.ts";
import { type NumberRules, parseNumber, stepNumber } from "../inspector/units.ts";

/** What the selection has at the size and state being edited, and what it takes over. */
export function useLayered(keys: readonly StyleKey[]) {
  const ctx = useStyleCtx();
  return {
    ctx,
    style: mergedStyle(ctx.node.style, ctx.viewport, ctx.state),
    mixed: keys.some((k) => ctx.mixed(k)),
    ...widerOf(ctx),
    /** Written at this size or state itself. */
    own: ctx.nodes.some((n) => keys.some((k) => n.style[ctx.target]?.[k] !== undefined)),
  };
}

function widerOf(ctx: StyleCtx): { wider: StyleProps | null; explicit: boolean } {
  if (ctx.target === "base") return { wider: null, explicit: false };
  const all = ctx.nodes.map((n) =>
    mergedStyle({ ...n.style, [ctx.target]: {} }, ctx.viewport, ctx.state),
  );
  return { wider: Object.assign({}, ...all) as StyleProps, explicit: all.length > 1 };
}

/** A list whose rows are put in order by dragging the grip or with its arrow keys. */
export function SortList({
  label,
  names,
  canMove = () => true,
  onMove,
  children,
}: {
  label: string;
  names: readonly string[];
  canMove?: (index: number) => boolean;
  onMove: (from: number, to: number) => void;
  children: (index: number) => ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [held, setHeld] = useState<number | null>(null);
  const latest = useRef(onMove);
  latest.current = onMove;
  const rows = () => [...(list.current?.children ?? [])] as HTMLElement[];
  const sortable = names.filter((_, i) => canMove(i)).length > 1;
  const allowed = (from: number, to: number) =>
    to >= 0 && to < names.length && to !== from && canMove(to);

  const grab = (index: number) => {
    let at = index;
    setHeld(at);
    const move = (e: PointerEvent) => {
      const to = rows().findIndex((row) => {
        const box = row.getBoundingClientRect();
        return e.clientY >= box.top && e.clientY < box.bottom;
      });
      if (!allowed(at, to)) return;
      latest.current(at, to);
      at = to;
      setHeld(to);
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      setHeld(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };
  const key = (e: KeyboardEvent, index: number) => {
    const to = index + (e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0);
    if (to === index) return;
    e.preventDefault();
    if (!allowed(index, to)) return;
    onMove(index, to);
    requestAnimationFrame(() => rows()[to]?.querySelector<HTMLElement>(".pl-grip")?.focus());
  };
  return (
    <ul className="pl" aria-label={label} ref={list}>
      {names.map((name, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: layers have no identity but their place
        <li key={i} className="pl-row" data-held={held === i ? "" : undefined}>
          {sortable ? (
            canMove(i) ? (
              <button
                type="button"
                className="pl-grip"
                aria-label={`Move ${name}`}
                title="Drag, or arrow keys"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.currentTarget.focus();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  grab(i);
                }}
                onKeyDown={(e) => key(e, i)}
              >
                <GripVertical size={12} strokeWidth={1.5} aria-hidden />
              </button>
            ) : (
              <span className="pl-grip" />
            )
          ) : null}
          {children(i)}
        </li>
      ))}
    </ul>
  );
}

export const moved = <T,>(list: readonly T[], from: number, to: number): T[] => {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

/** Turn it by dragging; Shift stops at every 15 degrees. 0 points up. */
export function AngleDial({
  label,
  value,
  onChange,
  light = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  /** Shows a lamp on the rim in place of a hand. */
  light?: boolean;
}) {
  const dial = useRef<HTMLDivElement>(null);
  const turn = (x: number, y: number, snap: boolean) => {
    const box = dial.current?.getBoundingClientRect();
    if (!box) return;
    const dx = x - (box.left + box.width / 2);
    const dy = y - (box.top + box.height / 2);
    if (Math.hypot(dx, dy) < 2) return;
    const step = snap ? 15 : 1;
    const deg = (Math.atan2(dx, -dy) * 180) / Math.PI;
    onChange((Math.round(deg / step) * step + 360) % 360);
  };
  return (
    <div
      ref={dial}
      className="ad"
      data-light={light ? "" : undefined}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={359}
      aria-valuenow={value}
      aria-valuetext={`${value}°`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        turn(e.clientX, e.clientY, e.shiftKey);
        const move = (ev: PointerEvent) => turn(ev.clientX, ev.clientY, ev.shiftKey);
        const stop = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", stop);
          window.removeEventListener("pointercancel", stop);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
      }}
      onKeyDown={(e) => {
        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        onChange((value + by * (e.shiftKey ? 15 : 1) + 360) % 360);
      }}
    >
      <i style={{ rotate: `${value}deg` }} />
    </div>
  );
}

/** A plain number bound to a callback instead of a style property. */
export function Amount({
  label,
  caption,
  unit,
  value,
  effective,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  caption?: string | false;
  unit?: string;
  value: number | undefined;
  effective?: string | undefined;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const rules: NumberRules = { min, max };
  const strip = (t: string) => (unit && t.endsWith(unit) ? t.slice(0, -unit.length) : t);
  return (
    <NumberField<number>
      label={label}
      {...(caption !== undefined && { caption })}
      {...(unit ? { unit } : {})}
      value={value}
      effective={effective}
      inputMode="decimal"
      toText={(v) => String(Number(v.toFixed(2)))}
      parse={(t) => parseNumber(strip(t), rules)}
      step={(t, d, s) =>
        stepNumber(strip(t) || String(Number.parseFloat(effective ?? "") || 0), d, s, step, rules)
      }
      onCommit={(v) => v !== undefined && onChange(v)}
    />
  );
}

/** A slider with its exact number beside it. */
export function SliderAmount({
  label,
  value,
  min,
  max,
  most = max,
  step = 1,
  unit = "",
  track,
  ends,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  /** The end of the slider. */
  max: number;
  /** The largest number that can be typed. */
  most?: number;
  step?: number;
  unit?: string;
  track?: string;
  /** Words at both ends. */
  ends?: readonly [string, string];
  onChange: (value: number) => void;
}) {
  const at = Math.min(max, Math.max(min, value));
  return (
    <div className="sa" data-words={ends ? "" : undefined}>
      <Slider
        className="ct-slider"
        aria-label={label}
        value={at}
        minValue={min}
        maxValue={max}
        step={step}
        onChange={(v) => onChange(v as number)}
      >
        <span className="ct-slider-name" data-whole={ends ? "" : undefined}>
          {label}
        </span>
        {ends ? (
          <>
            <span className="ct-slider-end">{ends[0]}</span>
            <span className="ct-slider-end">{ends[1]}</span>
          </>
        ) : null}
        <SliderTrack
          className="ct-track"
          {...(track && { "data-scale": "" })}
          style={track ? { background: track } : undefined}
        >
          <div
            className="ct-track-fill"
            hidden={Boolean(track)}
            style={{ width: `${((at - min) / (max - min)) * 100}%` }}
          />
          <SliderThumb className="ct-thumb" />
        </SliderTrack>
      </Slider>
      <Amount
        label={`${label} value`}
        caption={false}
        value={value}
        min={min}
        max={most}
        step={step}
        {...(unit ? { unit } : {})}
        onChange={onChange}
      />
    </div>
  );
}
