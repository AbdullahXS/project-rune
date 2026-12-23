/**
 * The editor's own controls. Every panel is built from these, so a value looks and behaves the same
 * wherever it appears. Rules: docs/design/editor-tools.md.
 */
import { ChevronDown, type LucideIcon, Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  Dialog,
  DialogTrigger,
  Popover,
  Button as RacButton,
  Slider as RacSlider,
  SliderThumb,
  SliderTrack,
  ToggleButton,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { DraftInput, type DraftInputProps } from "../inspector/DraftInput.tsx";
import "./controls.css";

/** An icon with its tooltip; the label is the accessible name. */
function Tipped({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <TooltipTrigger delay={400} closeDelay={0}>
      {children}
      <Tooltip className="tooltip" offset={6}>
        {label}
        {hint ? <span className="tooltip-key">{hint}</span> : null}
      </Tooltip>
    </TooltipTrigger>
  );
}

const openPanels = new Map<string, boolean>();

/** A titled group. `actions` sit in the title row (add, more); a closed group shows `summary`. */
export function PanelSection({
  id,
  title,
  actions,
  summary,
  startOpen = true,
  children,
}: {
  id: string;
  title: string;
  actions?: ReactNode;
  summary?: ReactNode;
  startOpen?: boolean;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(openPanels.get(id) ?? startOpen);
  return (
    <section className="ct-section" aria-label={title} data-open={open ? "" : undefined}>
      <header className="ct-head">
        <h3>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              openPanels.set(id, !open);
              setOpen(!open);
            }}
          >
            {title}
          </button>
        </h3>
        {!open && summary ? <span className="ct-summary">{summary}</span> : null}
        {actions}
      </header>
      {open && children ? <div className="ct-body">{children}</div> : null}
    </section>
  );
}

/** Up to four controls side by side, equal widths. An optional caption sits above them. */
export function Row({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <div className="ct-row">
      {label ? <span className="ct-caption">{label}</span> : null}
      <div className="ct-cells">{children}</div>
    </div>
  );
}

export interface Preset<T> {
  id: string;
  label: string;
  hint?: string;
  value: T;
}

/**
 * A number with its letter or icon inside. Drag the field to change it, type sums ("64*1.5"), use
 * the arrow keys (Shift for tens), or choose a preset. Shows the value the element really has.
 */
export function NumberField<T>({
  prefix,
  icon: Icon,
  unit,
  effective,
  presets,
  onReset,
  error,
  ...input
}: Omit<DraftInputProps<T>, "placeholder" | "onError" | "className"> & {
  /** One or two letters, such as X or W. */
  prefix?: string;
  icon?: LucideIcon;
  unit?: string;
  /** The value on the canvas while nothing is set, or "Mixed". */
  effective?: string | undefined;
  presets?: readonly Preset<T>[];
  onReset?: (() => void) | undefined;
  error?: string | null;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const problem = error ?? typed;
  return (
    <div className="ct-field" data-set={input.value !== undefined ? "" : undefined}>
      {Icon ? (
        <Icon size={14} strokeWidth={1.5} aria-hidden />
      ) : prefix ? (
        <span className="ct-prefix" aria-hidden>
          {prefix}
        </span>
      ) : null}
      <DraftInput<T> {...input} placeholder={effective ?? ""} onError={setTyped} />
      {unit ? (
        <span className="ct-unit" aria-hidden>
          {unit}
        </span>
      ) : null}
      {presets?.length || onReset ? (
        <Menu
          trigger={
            <RacButton className="ct-drop" aria-label={`${input.label} choices`}>
              <ChevronDown size={12} aria-hidden />
            </RacButton>
          }
        >
          {(presets ?? []).map((p) => (
            <MenuItem
              key={p.id}
              id={p.id}
              {...(p.hint ? { hint: p.hint } : {})}
              onAction={() => input.onCommit(p.value)}
            >
              {p.label}
            </MenuItem>
          ))}
          {onReset && input.value !== undefined ? (
            <MenuItem id="reset" onAction={onReset}>
              Reset
            </MenuItem>
          ) : null}
        </Menu>
      ) : null}
      {problem ? (
        <p className="ct-error" role="alert">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

export interface IconOption<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
  hint?: string;
}

/** One of several, as icons. `value` null: none, or the selection disagrees. */
export function IconChoice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T | null;
  options: readonly IconOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="ct-icons" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <Tipped key={o.id} label={o.label} {...(o.hint ? { hint: o.hint } : {})}>
          <RacButton
            className="ct-icon"
            // biome-ignore lint/a11y/useSemanticElements: an icon button in a single choice
            {...{ role: "radio", "aria-checked": value === o.id }}
            aria-label={o.label}
            data-on={value === o.id ? "" : undefined}
            onPress={() => onChange(o.id)}
          >
            <o.icon size={16} strokeWidth={1.5} aria-hidden />
          </RacButton>
        </Tipped>
      ))}
    </div>
  );
}

/** An on/off tool as an icon, such as bold. */
export function IconToggle({
  label,
  icon: Icon,
  hint,
  isOn,
  onChange,
}: {
  label: string;
  icon: LucideIcon;
  hint?: string;
  isOn: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Tipped label={label} {...(hint ? { hint } : {})}>
      <ToggleButton
        className="ct-icon"
        aria-label={label}
        isSelected={isOn}
        onChange={onChange}
        data-on={isOn ? "" : undefined}
      >
        <Icon size={16} strokeWidth={1.5} aria-hidden />
      </ToggleButton>
    </Tipped>
  );
}

/** A plain action as an icon, for title rows and lists. */
export function IconAction({
  label,
  icon: Icon,
  hint,
  onPress,
  isDisabled,
}: {
  label: string;
  icon: LucideIcon;
  hint?: string;
  onPress: () => void;
  isDisabled?: boolean;
}) {
  return (
    <Tipped label={label} {...(hint ? { hint } : {})}>
      <RacButton
        className="ct-icon"
        aria-label={label}
        onPress={onPress}
        isDisabled={isDisabled ?? false}
      >
        <Icon size={16} strokeWidth={1.5} aria-hidden />
      </RacButton>
    </Tipped>
  );
}

export const AddAction = ({ label, onPress }: { label: string; onPress: () => void }) => (
  <IconAction label={label} icon={Plus} onPress={onPress} />
);

/** Drag to feel a value. `onChange` runs live; the dispatch merges a drag into one undo step. */
export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  format = String,
  onChange,
  onReset,
  track,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (value: number) => string;
  onChange: (value: number) => void;
  /** Double-clicking the label goes back to the neutral value. */
  onReset?: () => void;
  /** CSS background of the track, for hue and similar scales. */
  track?: string;
}) {
  return (
    <RacSlider
      className="ct-slider"
      aria-label={label}
      value={value}
      minValue={min}
      maxValue={max}
      step={step}
      onChange={(v) => onChange(v as number)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a shortcut; Reset is also in the menu */}
      <span className="ct-slider-name" onDoubleClick={onReset}>
        {label}
      </span>
      <output className="ct-slider-value">{format(value)}</output>
      <SliderTrack className="ct-track" style={track ? { background: track } : undefined}>
        <div
          className="ct-track-fill"
          hidden={Boolean(track)}
          style={{ width: `${((value - min) / (max - min)) * 100}%` }}
        />
        <SliderThumb className="ct-thumb" />
      </SliderTrack>
    </RacSlider>
  );
}

/** A button that opens a floating panel beside the inspector, such as the colour picker. */
export function PopoverButton({
  label,
  button,
  className = "ct-open",
  width = 264,
  children,
}: {
  label: string;
  button: ReactNode;
  className?: string;
  width?: number;
  children: ReactNode;
}) {
  return (
    <DialogTrigger>
      <RacButton className={className} aria-label={label}>
        {button}
      </RacButton>
      <Popover placement="left top" offset={12} className="ct-popover" style={{ width }}>
        <Dialog className="ct-dialog" aria-label={label}>
          {children}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
