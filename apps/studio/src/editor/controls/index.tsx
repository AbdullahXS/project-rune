/**
 * The editor's own controls. Every panel is built from these, so a value looks and behaves the same
 * wherever it appears. Rules: docs/design/editor-tools.md.
 */
import { ChevronDown, type LucideIcon, Plus } from "lucide-react";
import {
  createContext,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogTrigger,
  Popover,
  Button as RacButton,
  Slider as RacSlider,
  SliderThumb,
  SliderTrack,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { writtenKeys } from "../../ui/keys.ts";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { DraftInput, type DraftInputProps, scrubFrom } from "../inspector/DraftInput.tsx";
import { keysNow, useOwnKeys } from "../own-keys.ts";
import { openSections, shownSections, usePanelView, useShownSection } from "../panels/view.ts";
import { markOf } from "./marks.ts";
import { useSpoken } from "./spoken.ts";
import "./controls.css";

/** An icon with its tooltip; the label is the accessible name. */
function Tipped({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  useOwnKeys();
  const keys = hint && writtenKeys(keysNow(hint));
  return (
    <TooltipTrigger delay={400} closeDelay={0}>
      {children}
      <Tooltip className="tooltip" offset={6}>
        {label}
        {keys ? <span className="tooltip-key">{keys}</span> : null}
      </Tooltip>
    </TooltipTrigger>
  );
}

/** Sections that start folded here, because they belong to another kind of work. */
export const FoldedSections = createContext<ReadonlySet<string>>(new Set());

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
  const folded = useContext(FoldedSections).has(id);
  const open = usePanelView((v) => v.sections[id]) ?? (startOpen && !folded);
  const ref = useShownSection(id, title);
  const mark = markOf(id);
  const [shown, setShown] = useState(open);
  /** The body stays until it has folded away. */
  const [fold, setFold] = useState<"in" | "out" | null>(null);
  if (shown !== open) {
    setShown(open);
    setFold(open ? "in" : "out");
  }
  return (
    <section
      ref={ref}
      className="ct-section"
      aria-label={title}
      data-hue={mark?.hue}
      data-open={open ? "" : undefined}
    >
      <header className="ct-head">
        <h3>
          <button
            type="button"
            aria-expanded={open}
            onClick={(e) =>
              // With Alt, every section follows.
              openSections(e.altKey ? shownSections.getState().list.map((s) => s.id) : [id], !open)
            }
          >
            {mark ? <mark.icon size={15} className="ct-mark" aria-hidden /> : null}
            {title}
            <ChevronDown size={12} strokeWidth={1.75} className="ct-fold" aria-hidden />
          </button>
        </h3>
        {!open && summary ? <span className="ct-summary">{summary}</span> : null}
        {actions}
      </header>
      {(open || fold === "out") && children ? (
        <div
          className="ct-body"
          data-fold={fold ?? undefined}
          inert={fold === "out"}
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setFold(null);
          }}
        >
          {children}
        </div>
      ) : null}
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

/** A name on the left and its control on the right, for a choice that needs the width. */
export const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="ct-line">
    <span className="ct-label" aria-hidden>
      {label}
    </span>
    {children}
  </div>
);

/** A control with its name in words above it. The control itself carries the accessible name. */
export function Named({
  label,
  onScrub,
  children,
}: {
  label: string;
  onScrub?: ((e: ReactPointerEvent) => void) | undefined;
  children: ReactNode;
}) {
  return (
    <div className="ct-named">
      <span
        className="ct-label"
        aria-hidden
        title={onScrub ? "Drag to change" : undefined}
        data-scrub={onScrub ? "" : undefined}
        onPointerDown={onScrub}
      >
        {label}
      </span>
      {children}
    </div>
  );
}

/** A value that follows from something else: plain text, with at most one action beside it. */
export function Readout({
  label,
  value,
  note,
  action,
}: {
  label: string;
  value: ReactNode;
  /** Why it is not a field, such as "automatic". */
  note?: string | undefined;
  action?: { label: string; onPress: () => void } | undefined;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: one line in a flex row, which a fieldset cannot be
    <div className="ct-named ct-readout" role="group" aria-label={label}>
      <span className="ct-label" aria-hidden>
        {label}
      </span>
      <span className="ct-read">
        <span className="ct-read-value">{value}</span>
        {note ? <span className="ct-read-note">{note}</span> : null}
        {action ? (
          <RacButton className="ct-text-action" onPress={action.onPress}>
            {action.label}
          </RacButton>
        ) : null}
      </span>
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
 * A number under its name. Drag the name to change it, type sums ("64*1.5"), use the arrow keys
 * (Shift for tens), or choose a preset. Shows the value the element really has.
 */
export function NumberField<T>({
  caption,
  prefix,
  unit,
  effective,
  presets,
  onReset,
  error,
  ...input
}: Omit<DraftInputProps<T>, "placeholder" | "onError" | "className"> & {
  /** The visible name; false where a drawing or a slider beside it already names the field. */
  caption?: string | false;
  /** One or two letters, for a field without a caption. */
  prefix?: string;
  unit?: string;
  /** The value on the canvas while nothing is set, or "Mixed". */
  effective?: string | undefined;
  presets?: readonly Preset<T>[];
  onReset?: (() => void) | undefined;
  error?: string | null;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const problem = error ?? typed;
  const box = useRef<HTMLDivElement>(null);
  const field = (
    <div ref={box} className="ct-field" data-set={input.value !== undefined ? "" : undefined}>
      {prefix && caption === false ? (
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
  if (caption === false) return field;
  return (
    <Named
      label={caption ?? input.label}
      onScrub={
        input.step && !input.readOnly
          ? (e) => scrubFrom(e, box.current?.querySelector("input"))
          : undefined
      }
    >
      {field}
    </Named>
  );
}

export interface IconOption<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
  hint?: string;
  /** A part of the label that fits where the whole does not. */
  short?: string;
}

/** One of several, as icons. `value` null: none, or the selection disagrees. */
export function IconChoice<T extends string>({
  label,
  value,
  options,
  onChange,
  words = false,
}: {
  label: string;
  value: T | null;
  options: readonly IconOption<T>[];
  onChange: (value: T) => void;
  /** Where there is room, the choices are words instead of pictures. */
  words?: boolean;
}) {
  return (
    <ToggleButtonGroup
      className="ct-icons"
      data-words={words ? "" : undefined}
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection={value !== null}
      selectedKeys={value === null ? [] : [value]}
      onSelectionChange={(keys) => {
        const next = options.find((o) => keys.has(o.id));
        if (next) onChange(next.id);
      }}
    >
      {options.map((o) => (
        <Tipped key={o.id} label={o.label} {...(o.hint ? { hint: o.hint } : {})}>
          <ToggleButton
            id={o.id}
            className="ct-icon"
            aria-label={o.label}
            data-on={value === o.id ? "" : undefined}
          >
            {words ? null : <o.icon size={16} strokeWidth={1.5} aria-hidden />}
            <span className="ct-name" aria-hidden>
              {o.short ?? o.label}
            </span>
          </ToggleButton>
        </Tipped>
      ))}
    </ToggleButtonGroup>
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
        <span className="ct-name" aria-hidden>
          {label}
        </span>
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
        <span className="ct-name" aria-hidden>
          {label}
        </span>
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
  const spoken = useSpoken(format(value));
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
      <SliderTrack
        className="ct-track"
        {...(track && { "data-scale": "" })}
        style={track ? { background: track } : undefined}
      >
        <div
          className="ct-track-fill"
          hidden={Boolean(track)}
          style={{ width: `${((value - min) / (max - min)) * 100}%` }}
        />
        <SliderThumb className="ct-thumb" inputRef={spoken} />
      </SliderTrack>
    </RacSlider>
  );
}

/** A button that opens a floating panel beside the inspector, such as the colour picker. */
export function PopoverButton({
  label,
  shows,
  button,
  className = "ct-open",
  width = 264,
  floating = false,
  onOpenChange,
  children,
}: {
  label: string;
  /** The value the button shows as words, read out after its name. */
  shows?: string | undefined;
  button: ReactNode;
  className?: string;
  width?: number;
  /** Stays open while its handles on the canvas (`[data-keep-open]`) are used. */
  floating?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  // Beside the whole inspector, wherever in it the button stands, so nothing in it is covered.
  const [offset, setOffset] = useState(12);
  const [isOpen, setOpen] = useState(false);
  // A floating panel would close as soon as the inspector scrolls, even while it settles.
  const scrolling = useRef(false);
  useEffect(() => {
    if (!floating) return;
    const note = () => {
      scrolling.current = true;
      setTimeout(() => {
        scrolling.current = false;
      });
    };
    window.addEventListener("scroll", note, true);
    return () => window.removeEventListener("scroll", note, true);
  }, [floating]);
  return (
    <DialogTrigger
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open && scrolling.current) return;
        setOpen(open);
        const panel = trigger.current?.closest(".panel-right")?.getBoundingClientRect();
        const left = trigger.current?.getBoundingClientRect().left ?? 0;
        if (open) setOffset(panel ? left - panel.left + 8 : 12);
        onOpenChange?.(open);
      }}
    >
      <RacButton
        ref={trigger}
        className={className}
        aria-label={shows ? `${label}: ${shows}` : label}
      >
        {button}
      </RacButton>
      <Popover
        placement="left top"
        offset={offset}
        className="pop ct-popover"
        style={{ width }}
        {...(floating && {
          isNonModal: true,
          shouldCloseOnInteractOutside: (el: Element) => !el.closest("[data-keep-open]"),
        })}
      >
        <Dialog className="ct-dialog" aria-label={label}>
          {children}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
