/** Small controls shared by the photo editor's panels. */
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Button as RacButton, ToggleButton } from "react-aria-components";
import { ColourPanel, type ColourValue, Swatch } from "../editor/colour/ColourPanel.tsx";
import { PopoverButton } from "../editor/controls/index.tsx";
import { listTokens } from "../editor/inspector/tokens-list.ts";
import { useEditor } from "../editor/store-context.tsx";
import { Amount } from "../editor/vector/Amount.tsx";
import { Menu, MenuItem } from "../ui/primitives.tsx";
import { gestureKey } from "./session.ts";

/** A colour without transparency. A brand colour is taken as it is now. */
export function InkField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (colour: string) => void;
}) {
  const dna = useEditor((s) => s.doc.dna);
  const plain = (v: ColourValue): string | null => {
    const found =
      typeof v === "string" ? v : listTokens(dna, "color").find((t) => t.path === v.token)?.swatch;
    return (found && /^#[0-9a-f]{6}/i.exec(found)?.[0]) || null;
  };
  return (
    <PopoverButton
      label={label}
      shows={value}
      className="ph-ink"
      width={280}
      button={<Swatch colour={value} />}
    >
      <ColourPanel
        label={label}
        value={value}
        none={false}
        onPick={(v) => {
          const hex = plain(v);
          if (hex) onChange(hex.toLowerCase());
        }}
        onError={() => {}}
      />
    </PopoverButton>
  );
}

/** One of several, by name. */
export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { id: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const now = options.find((o) => o.id === value)?.label ?? value;
  return (
    <div className="ph-choice">
      <span aria-hidden>{label}</span>
      <Menu
        trigger={
          <RacButton className="ph-choose" aria-label={`${label}: ${now}`}>
            {now}
            <ChevronDown size={12} aria-hidden />
          </RacButton>
        }
      >
        {options.map((o) => (
          <MenuItem key={o.id} id={o.id} onAction={() => onChange(o.id)}>
            {o.label}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}

export function Switch({
  label,
  isOn,
  onChange,
}: {
  label: string;
  isOn: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <ToggleButton className="ph-switch" isSelected={isOn} onChange={onChange}>
      <span>{label}</span>
      <span className="switch" aria-hidden />
    </ToggleButton>
  );
}

const keys = new Map<string, string>();
/**
 * A slider whose whole drag is one step in the history. `by`: what one of the stored value is on
 * the slider, 100 for shares.
 */
export function Slide({
  name,
  label,
  value,
  min,
  max,
  by = 1,
  step = 1,
  unit = "",
  neutral = 0,
  track,
  onChange,
}: {
  /** Names the value, so that a new drag starts a new step. */
  name: string;
  label: string;
  value: number;
  min: number;
  max: number;
  by?: number;
  step?: number;
  unit?: string;
  neutral?: number;
  track?: string;
  onChange: (value: number, key: string) => void;
}) {
  return (
    <Amount
      label={label}
      value={value * by}
      min={min}
      max={max}
      step={step}
      unit={unit}
      neutral={neutral}
      {...(track && { track })}
      onChange={(v) => {
        let key = keys.get(name);
        if (!key) {
          key = gestureKey(name);
          keys.set(name, key);
        }
        onChange(v / by, key);
      }}
      onRelease={() => keys.delete(name)}
    />
  );
}

export const Actions = ({ children }: { children: ReactNode }) => (
  <div className="ph-actions">{children}</div>
);
