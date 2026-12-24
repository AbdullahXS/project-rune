/** A slider with words at its ends. Marks on its track pull a drag that comes close. */
import type { KeyboardEvent } from "react";
import { Slider, SliderThumb, SliderTrack } from "react-aria-components";
import { useSpoken } from "../controls/spoken.ts";

export function WordSlider({
  label,
  ends,
  value,
  min,
  max,
  shown,
  marks = [],
  origin,
  isDisabled = false,
  onChange,
  onNudge,
}: {
  label: string;
  ends: [string, string];
  value: number;
  min: number;
  max: number;
  /** What the value means, for screen readers. */
  shown: string;
  marks?: readonly number[];
  /** Where the filled part begins. */
  origin?: number;
  isDisabled?: boolean;
  onChange: (value: number) => void;
  /** Arrow keys, when they mean something finer than a step of the track. */
  onNudge?: (direction: 1 | -1, large: boolean) => void;
}) {
  const spoken = useSpoken(shown);
  const at = (n: number) => ((n - min) / (max - min)) * 100;
  const from = origin === undefined ? 0 : at(origin);
  const to = at(value);
  const onKeyDownCapture = (e: KeyboardEvent) => {
    const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!direction || !onNudge) return;
    e.preventDefault();
    e.stopPropagation();
    onNudge(direction as 1 | -1, e.shiftKey);
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: keys of the slider inside it
    <div className="tx-slide" onKeyDownCapture={onKeyDownCapture}>
      <span className="tx-name" aria-hidden>
        {label}
        <b>{shown}</b>
      </span>
      <Slider
        aria-label={label}
        value={value}
        minValue={min}
        maxValue={max}
        step={1}
        isDisabled={isDisabled}
        onChange={(v) => {
          const near = marks.find((m) => Math.abs(at(m) - at(v as number)) < 1.6);
          onChange(near ?? (v as number));
        }}
      >
        <SliderTrack className="tx-track">
          <div
            className="tx-fill"
            style={{ left: `${Math.min(from, to)}%`, width: `${Math.abs(to - from)}%` }}
          />
          {marks.map((m) => (
            <i key={m} style={{ left: `${at(m)}%` }} data-on={m === value ? "" : undefined} />
          ))}
          <SliderThumb className="ct-thumb" inputRef={spoken} />
        </SliderTrack>
      </Slider>
      <span className="tx-ends" aria-hidden>
        <span>{ends[0]}</span>
        <span>{ends[1]}</span>
      </span>
    </div>
  );
}
