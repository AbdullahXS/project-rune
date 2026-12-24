/** A gradient as a bar of stops: click to add, drag to move, double-click or Delete to remove. */
import type { FillGradient } from "@rune/document";
import { ArrowLeftRight, Plus, RotateCw } from "lucide-react";
import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from "react";
import { IconAction } from "../controls/index.tsx";
import { useEditor } from "../store-context.tsx";
import { ColourPanel } from "./ColourPanel.tsx";
import {
  colourAt,
  gradientImage,
  gradientPresets,
  MAX_STOPS,
  reversed,
  type Stop,
  sorted,
} from "./fills.ts";
import { Amount, AngleDial } from "./parts.tsx";

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

export function GradientBar({
  value,
  centred = false,
  selected,
  onSelect,
  onChange,
  onError,
}: {
  value: FillGradient;
  /** The centre is fixed, as for gradients inside letters. */
  centred?: boolean;
  selected: number;
  onSelect: (index: number) => void;
  onChange: (value: FillGradient) => void;
  onError: (message: string | null) => void;
}) {
  const dna = useEditor((s) => s.doc.dna);
  const bar = useRef<HTMLDivElement>(null);
  const focus = useRef(false);
  const stops = sorted(value.stops);
  const at = Math.min(selected, stops.length - 1);
  const stop = stops[at];
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  // Stops trade places when one passes another; the keyboard stays with the one it moves.
  useEffect(() => {
    if (!focus.current) return;
    focus.current = false;
    bar.current?.querySelectorAll<HTMLElement>(".gb-stop")[at]?.focus();
  });

  const write = (next: Stop[]) => {
    const { value: now, onChange: change } = latest.current;
    change({ ...now, stops: next });
  };
  /** Puts a stop back among the others and selects it. */
  const place = (others: Stop[], own: Stop) => {
    const next = sorted([...others, own]);
    onSelect(next.indexOf(own));
    write(next);
  };
  const remove = (index: number) => {
    if (stops.length <= 2) return;
    focus.current = true;
    onSelect(Math.max(0, index - 1));
    write(stops.filter((_, i) => i !== index));
  };
  const add = (where: number): Stop | null => {
    if (stops.length >= MAX_STOPS) return null;
    const made = { color: colourAt(dna, stops, where), at: where };
    place(stops, made);
    return made;
  };
  const position = (x: number) => {
    const box = bar.current?.getBoundingClientRect();
    return box ? clamp(((x - box.left) / box.width) * 100) : 0;
  };
  const drag = (own: Stop, others: Stop[], startX: number) => {
    let last = own.at;
    let going = false;
    const move = (e: PointerEvent) => {
      if (!going && Math.abs(e.clientX - startX) < 3) return;
      going = true;
      const to = position(e.clientX);
      if (to === last) return;
      last = to;
      place(others, { ...own, at: to });
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const grab = (e: ReactPointerEvent, index: number) => {
    const own = stops[index];
    if (e.button !== 0 || !own) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    onSelect(index);
    drag(
      own,
      stops.filter((_, i) => i !== index),
      e.clientX,
    );
  };
  const middle = () => {
    const next = stops[at + 1] ?? stops[at - 1];
    return clamp(((stop?.at ?? 0) + (next?.at ?? 100)) / 2);
  };
  const angle = value.angle ?? (value.type === "linear" ? 180 : 0);

  return (
    <div className="gb">
      {/* biome-ignore lint/a11y/useSemanticElements: a bar to place stops on, not a form */}
      <div
        ref={bar}
        className="gb-bar"
        role="group"
        aria-label="Colour stops"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const made = add(position(e.clientX));
          if (made) drag(made, stops, e.clientX);
        }}
      >
        <span
          className="gb-paint"
          style={{
            background: `${gradientImage(dna, { type: "linear", angle: 90, stops })}, var(--chequer)`,
          }}
        />
        {stops.map((s, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: stops have no identity but their place
            key={i}
            type="button"
            className="gb-stop"
            role="slider"
            aria-label={`Stop ${i + 1}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={s.at}
            data-on={i === at ? "" : undefined}
            style={{ left: `${s.at}%`, "--chip": colourAt(dna, [s], s.at) } as React.CSSProperties}
            onPointerDown={(e) => grab(e, i)}
            onDoubleClick={() => remove(i)}
            onFocus={() => i !== at && onSelect(i)}
            onKeyDown={(e) => {
              if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                e.stopPropagation();
                return remove(i);
              }
              const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
              if (!by) return;
              e.preventDefault();
              e.stopPropagation();
              focus.current = true;
              place(
                stops.filter((_, j) => j !== i),
                { ...s, at: clamp(s.at + by * (e.shiftKey ? 10 : 1)) },
              );
            }}
          />
        ))}
      </div>
      <div className="gb-tools">
        {value.type === "radial" ? null : (
          <>
            <AngleDial
              label="Gradient direction"
              value={angle}
              onChange={(next) => onChange({ ...value, angle: next })}
            />
            <Amount
              label="Gradient angle"
              unit="°"
              value={angle}
              min={0}
              max={360}
              onChange={(next) => onChange({ ...value, angle: next })}
            />
          </>
        )}
        {value.type === "linear" || centred ? null : (
          <>
            <Amount
              label="Centre X"
              caption="Centre across"
              unit="%"
              value={value.x ?? 50}
              min={0}
              max={100}
              onChange={(x) => onChange({ ...value, x })}
            />
            <Amount
              label="Centre Y"
              caption="Centre down"
              unit="%"
              value={value.y ?? 50}
              min={0}
              max={100}
              onChange={(y) => onChange({ ...value, y })}
            />
          </>
        )}
      </div>
      <div className="gb-tools">
        {stop ? (
          <Amount
            label={`Stop ${at + 1} position`}
            unit="%"
            value={stop.at}
            min={0}
            max={100}
            onChange={(next) =>
              place(
                stops.filter((_, i) => i !== at),
                { ...stop, at: next },
              )
            }
          />
        ) : null}
        <IconAction
          label="Add stop"
          icon={Plus}
          isDisabled={stops.length >= MAX_STOPS}
          onPress={() => add(middle())}
        />
        <IconAction
          label="Reverse"
          icon={ArrowLeftRight}
          onPress={() => {
            onSelect(stops.length - 1 - at);
            write(reversed(stops));
          }}
        />
        {value.type === "radial" ? null : (
          <IconAction
            label="Rotate"
            hint="90°"
            icon={RotateCw}
            onPress={() => onChange({ ...value, angle: (angle + 90) % 360 })}
          />
        )}
      </div>
      <fieldset className="gb-presets" aria-label="Gradients in your colours">
        {gradientPresets(dna).map((preset, i) => (
          <button
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
            key={i}
            type="button"
            aria-label={`Gradient ${i + 1}`}
            style={{
              background: `${gradientImage(dna, { type: "linear", angle: 90, stops: preset })}, var(--chequer)`,
            }}
            onClick={() => {
              onSelect(0);
              write(preset);
            }}
          />
        ))}
      </fieldset>
      {stop ? (
        <ColourPanel
          key={at}
          label={`Stop ${at + 1}`}
          focus={false}
          value={stop.color}
          onPick={(color) => write(stops.map((s, i) => (i === at ? { ...s, color } : s)))}
          onError={onError}
        />
      ) : null}
    </div>
  );
}
