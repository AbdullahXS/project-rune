/** A value to feel and to type: a slider with its exact number beside the name. */
import { Slider, SliderThumb, SliderTrack } from "react-aria-components";
import { DraftInput } from "../inspector/DraftInput.tsx";
import { parseNumber, stepNumber } from "../inspector/units.ts";
import "./amount.css";

const tidy = (n: number) => Math.round(n * 100) / 100;

export function Amount({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  limits,
  neutral,
  track,
  ends,
  onChange,
  onRelease,
}: {
  label: string;
  /** Null when the selected shapes disagree. */
  value: number | null;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  /** What may be typed, where that is more than the slider covers. */
  limits?: [number, number];
  /** Double-clicking the name goes back here; the bar is drawn from here. */
  neutral?: number;
  /** CSS background of the track, for scales such as temperature. */
  track?: string;
  /** Words at both ends instead of a number. */
  ends?: [string, string];
  onChange: (value: number) => void;
  onRelease?: () => void;
}) {
  const [low, high] = limits ?? [min, max];
  const shown = Math.max(min, Math.min(max, value ?? neutral ?? min));
  const share = (n: number) => ((n - min) / (max - min)) * 100;
  const from = share(neutral !== undefined && neutral > min ? neutral : min);
  const to = share(shown);
  return (
    <Slider
      className="amount"
      aria-label={label}
      value={shown}
      minValue={min}
      maxValue={max}
      step={step}
      onChange={(v) => onChange(tidy(v as number))}
      {...(onRelease && { onChangeEnd: onRelease })}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a shortcut; the number can be typed */}
      <span
        className="amount-name"
        title={neutral === undefined ? undefined : "Double-click to reset"}
        onDoubleClick={() => {
          if (neutral === undefined) return;
          onChange(neutral);
          onRelease?.();
        }}
      >
        {label}
      </span>
      {ends ? null : (
        // Keys typed in the number belong to it, not to the slider around it.
        // biome-ignore lint/a11y/noStaticElementInteractions: only stops the events
        <span className="amount-number" onKeyDown={(e) => e.stopPropagation()}>
          <DraftInput<number>
            label={`${label} value`}
            value={value === null ? undefined : tidy(value)}
            placeholder="Mixed"
            inputMode="decimal"
            toText={(v) => `${v}${unit}`}
            parse={(text) => parseNumber(text.replace(unit || /$^/, ""), { min: low, max: high })}
            step={(text, dir, shift) =>
              stepNumber(text.replace(unit || /$^/, ""), dir, shift, step, { min: low, max: high })
            }
            onCommit={(v) => {
              if (v === undefined) return;
              onChange(v);
              onRelease?.();
            }}
            onError={() => {}}
          />
        </span>
      )}
      <SliderTrack
        className={track ? "amount-track amount-scale" : "amount-track"}
        {...(track && { style: { background: track } })}
      >
        {track ? null : (
          <span
            className="amount-fill"
            style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }}
          />
        )}
        <SliderThumb className="amount-thumb" />
      </SliderTrack>
      {ends ? (
        <span className="amount-ends" aria-hidden>
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </span>
      ) : null}
    </Slider>
  );
}
