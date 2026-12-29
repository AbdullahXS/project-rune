/** Settings > Appearance: what makes the interface easier to see and to hit. */
import { useState } from "react";
import {
  Label,
  Slider,
  SliderOutput,
  SliderThumb,
  SliderTrack,
  Switch,
} from "react-aria-components";
import { panelView, usePanelView } from "../editor/panels/view.ts";
import { type Appearance, appearance, SIZE, useAppearance } from "./appearance.ts";
import { Segmented } from "./primitives.tsx";
import "../editor/controls/controls.css";

type Flag = {
  [K in keyof Appearance]: Appearance[K] extends boolean ? K : never;
}[keyof Appearance];

const FLAGS: { id: Flag; label: string; note: string }[] = [
  { id: "contrast", label: "Higher contrast", note: "Stronger text, lines and edges" },
  { id: "still", label: "Reduced motion", note: "The interface changes without moving" },
  {
    id: "safeHues",
    label: "Colour-blind-safe hues",
    note: "Section marks differ in lightness too",
  },
  { id: "largeTargets", label: "Large targets", note: "Taller fields and bigger buttons" },
  { id: "names", label: "Show names on icons", note: "Every icon button says what it does" },
];

export function AppearanceSettings() {
  const look = useAppearance((l) => l);
  const density = usePanelView((v) => v.density);
  const spelling = usePanelView((v) => v.spelling);
  const [size, setSize] = useState(look.size);
  const share = ((size - SIZE.min) / (SIZE.max - SIZE.min)) * 100;
  return (
    <section className="settings-group" aria-labelledby="settings-appearance">
      <h3 id="settings-appearance">Appearance</h3>
      <Slider
        className="settings-size"
        value={size}
        minValue={SIZE.min}
        maxValue={SIZE.max}
        step={SIZE.step}
        onChange={(next) => setSize(next as number)}
        // Applied on release: the slider would otherwise move away under the pointer.
        onChangeEnd={(next) => appearance.setState({ size: next as number })}
      >
        <Label>Interface size</Label>
        <SliderOutput>{`${size}%`}</SliderOutput>
        <SliderTrack className="ct-track">
          <span className="ct-track-fill" style={{ width: `${share}%` }} />
          <SliderThumb className="ct-thumb" />
        </SliderTrack>
      </Slider>
      <div className="settings-row">
        <span>Density</span>
        <Segmented
          label="Density"
          value={density}
          onChange={(next) => panelView.setState({ density: next })}
          options={[
            { id: "comfortable", label: "Comfortable" },
            { id: "compact", label: "Compact" },
          ]}
        />
      </div>
      {FLAGS.map(({ id, label, note }) => (
        <Switch
          key={id}
          className="settings-row switch-row"
          isSelected={look[id]}
          onChange={(on) => appearance.setState({ [id]: on })}
        >
          <span>
            {label}
            <small>{note}</small>
          </span>
          <span className="switch" aria-hidden />
        </Switch>
      ))}
      <Switch
        className="settings-row switch-row"
        isSelected={spelling}
        onChange={(on) => panelView.setState({ spelling: on })}
      >
        <span>
          Check spelling
          <small>While you write on the canvas</small>
        </span>
        <span className="switch" aria-hidden />
      </Switch>
    </section>
  );
}
