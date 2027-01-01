/** Align, place, size, turn and mirror; and how a free element follows its parent. */
import { textCanRunAround } from "@rune/compiler";
import type { StyleProps } from "@rune/document";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Check,
  ChevronDown,
  FlipHorizontal2,
  FlipVertical2,
  Layers2,
  Link2,
  Unlink2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../../ui/primitives.tsx";
import { reorderZ } from "../../commands.ts";
import {
  IconAction,
  IconToggle,
  Named,
  NumberField,
  PanelSection,
  Readout,
} from "../../controls/index.tsx";
import type { AlignMode } from "../../geometry/align.ts";
import { keysNow } from "../../own-keys.ts";
import { isFree } from "../../selection.ts";
import { useEditor, useEditorStore } from "../../store-context.tsx";
import {
  type Against,
  alignTo,
  canAlign,
  deviceStyle,
  flip,
  isFlipped,
  type PinValue,
  pinTo,
  placeAt,
  rotateTo,
  sizeTo,
  spread,
} from "../arrange.ts";
import { DraftInput } from "../DraftInput.tsx";
import { PropRow, SIZE_RULES } from "../fields.tsx";
import { useStyleCtx } from "../style-context.tsx";
import {
  formatLength,
  type LengthValue,
  parseLength,
  parseNumber,
  stepLength,
  stepNumber,
} from "../units.ts";
import { common, useBoxes } from "../use-boxes.ts";
import { PickField } from "../value-fields.tsx";

const ALIGN = [
  ["left", "Align left", AlignStartVertical],
  ["centre", "Align centres", AlignCenterVertical],
  ["right", "Align right", AlignEndVertical],
  ["top", "Align top", AlignStartHorizontal],
  ["middle", "Align middles", AlignCenterHorizontal],
  ["bottom", "Align bottom", AlignEndHorizontal],
] as const satisfies readonly (readonly [AlignMode, string, unknown])[];

const AGAINST: Record<Against, string> = { selection: "Selection", parent: "Parent", page: "Page" };
const ORDER = [
  ["front", "Bring to front", ArrowUpToLine, "]"],
  ["forward", "Bring forward", ArrowUp, "Ctrl+]"],
  ["backward", "Send backward", ArrowDown, "Ctrl+["],
  ["back", "Send to back", ArrowDownToLine, "["],
] as const;

const PLACE_RULES = { ...SIZE_RULES, allowNegative: true };
const TURN = { min: -360, max: 360 };

/** A side of the box: its real pixels. What the layout decides is read, not typed. */
function SideField({
  label,
  seen,
  fixed,
  note,
  action,
  negative,
  onChange,
}: {
  label: string;
  seen: string | undefined;
  /** Someone chose this value, so it can be typed. */
  fixed: boolean;
  note?: string;
  /** Turns the measurement into a value of its own. */
  action?: string;
  negative?: boolean;
  onChange: (value: LengthValue) => void;
}) {
  const rules = negative ? PLACE_RULES : SIZE_RULES;
  const number = seen !== undefined && seen !== "Mixed" ? Number(seen) : undefined;
  // What was typed stays while typing, even when the element cannot get that small.
  const [held, setHeld] = useState<LengthValue | undefined>(undefined);
  const wrap = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  useEffect(() => {
    if (held === undefined || wrap.current?.contains(document.activeElement)) return;
    const timer = setTimeout(() => setHeld(undefined), 300);
    return () => clearTimeout(timer);
  }, [held]);
  useEffect(() => {
    if (!fixed || !opened.current) return;
    opened.current = false;
    const input = wrap.current?.querySelector("input");
    input?.focus();
    input?.select();
  }, [fixed]);
  if (!fixed) {
    return (
      <Readout
        label={label}
        value={number === undefined ? (seen ?? "") : Math.round(number)}
        {...(note && { note })}
        {...(action &&
          number !== undefined && {
            action: {
              label: action,
              onPress: () => {
                opened.current = true;
                onChange(Math.round(number));
              },
            },
          })}
      />
    );
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only notices that typing has ended
    <div ref={wrap} onBlur={() => setHeld(undefined)}>
      <NumberField<LengthValue>
        label={label}
        value={held ?? number}
        effective={seen}
        toText={formatLength}
        parse={(t) => parseLength(t, rules)}
        step={(t, d, s) => stepLength(t, d, s, rules)}
        onCommit={(v) => {
          if (v === undefined) return;
          setHeld(v);
          onChange(v);
        }}
      />
    </div>
  );
}

/** The element has a size of its own, not one that follows from what is in or around it. */
export function hasOwnSize(style: StyleProps, axis: "width" | "height", section: boolean) {
  const value = axis === "height" && section ? (style.height ?? style.minHeight) : style[axis];
  return value !== undefined && value !== "auto" && value !== "100%";
}

export function ArrangePanel() {
  const { nodes } = useStyleCtx();
  const store = useEditorStore();
  const boxes = useBoxes(nodes.map((n) => n.id));
  const several = nodes.length > 1;
  const [chosen, setAgainst] = useState<Against | null>(null);
  const [ratio, setRatio] = useState(false);
  const against = chosen ?? (several ? "selection" : "parent");
  const free = nodes.every((n) => isFree(n));
  const styles = nodes.map((n) => deviceStyle(store, n));
  const own = (axis: "width" | "height") =>
    nodes.every((n, i) => hasOwnSize(styles[i]!, axis, n.type === "section"));
  const ways = ALIGN.filter(([mode]) => canAlign(store, mode));
  const turns = new Set(styles.map((s) => s.transform?.rotate ?? 0));
  const turn = turns.size === 1 ? [...turns][0] : undefined;
  return (
    <PanelSection
      id="arrange"
      title="Arrange"
      actions={
        ways.length === 0 ? null : (
          <Menu
            trigger={
              <RacButton className="ar-against" aria-label={`Align to ${AGAINST[against]}`}>
                To {AGAINST[against].toLowerCase()}
                <ChevronDown size={12} strokeWidth={1.5} aria-hidden />
              </RacButton>
            }
          >
            {(Object.keys(AGAINST) as Against[])
              .filter((a) => several || a !== "selection")
              .map((a) => (
                <MenuItem
                  key={a}
                  id={a}
                  {...(a === against ? { icon: Check } : {})}
                  onAction={() => setAgainst(a)}
                >
                  {AGAINST[a]}
                </MenuItem>
              ))}
          </Menu>
        )
      }
    >
      {ways.length > 0 ? (
        <div className="ar-align" role="toolbar" aria-label="Align and distribute">
          {ways.map(([mode, label, icon]) => (
            <IconAction
              key={mode}
              label={label}
              icon={icon}
              onPress={() => alignTo(store, mode, against)}
            />
          ))}
          {free && nodes.length > 2 ? (
            <>
              <span className="ar-gap" />
              <IconAction
                label="Distribute horizontally"
                icon={AlignHorizontalDistributeCenter}
                onPress={() => spread(store, "x")}
              />
              <IconAction
                label="Distribute vertically"
                icon={AlignVerticalDistributeCenter}
                onPress={() => spread(store, "y")}
              />
            </>
          ) : null}
        </div>
      ) : null}
      <div className="ar-grid">
        <SideField
          label="X position"
          negative
          seen={common(boxes, "left")}
          fixed={free}
          onChange={(v) => typeof v === "number" && placeAt(store, { left: v })}
        />
        <SideField
          label="Y position"
          negative
          seen={common(boxes, "top")}
          fixed={free}
          onChange={(v) => typeof v === "number" && placeAt(store, { top: v })}
        />
        <SideField
          label="Width"
          seen={common(boxes, "width")}
          fixed={own("width")}
          note="auto"
          action="Set width"
          onChange={(v) => sizeTo(store, "width", v, ratio)}
        />
        <SideField
          label="Height"
          seen={common(boxes, "height")}
          fixed={own("height")}
          note="auto"
          action="Set height"
          onChange={(v) => sizeTo(store, "height", v, ratio)}
        />
        <NumberField<number>
          label="Rotation"
          unit="°"
          value={turn}
          effective="Mixed"
          inputMode="decimal"
          toText={String}
          parse={(t) => parseNumber(t.replace("°", ""), TURN)}
          step={(t, d, s) => stepNumber(t || "0", d, s, 1, TURN)}
          presets={[0, 45, 90, 180, -90].map((v) => ({
            id: String(v),
            label: `${v}°`,
            value: v,
          }))}
          onCommit={(v) => rotateTo(store, v ?? 0)}
        />
        <Named label="Mirror">
          <div className="ct-icons">
            <IconToggle
              label="Flip horizontally"
              icon={FlipVertical2}
              isOn={nodes.every((n, i) => isFlipped(n, styles[i]!, "x"))}
              onChange={() => flip(store, "x")}
            />
            <IconToggle
              label="Flip vertically"
              icon={FlipHorizontal2}
              isOn={nodes.every((n, i) => isFlipped(n, styles[i]!, "y"))}
              onChange={() => flip(store, "y")}
            />
          </div>
        </Named>
        <Menu
          trigger={
            <RacButton className="ct-open" aria-label="Order">
              <Layers2 size={16} strokeWidth={1.5} aria-hidden /> Order
            </RacButton>
          }
        >
          {ORDER.map(([id, label, icon, hint]) => (
            <MenuItem
              key={id}
              id={id}
              icon={icon}
              hint={keysNow(hint)}
              onAction={() => reorderZ(store, id)}
            >
              {label}
            </MenuItem>
          ))}
        </Menu>
        {own("width") && own("height") ? (
          <IconToggle
            label="Lock proportions"
            icon={ratio ? Link2 : Unlink2}
            isOn={ratio}
            onChange={setRatio}
          />
        ) : null}
      </div>
      {free ? <Pins /> : null}
      <TextAround />
    </PanelSection>
  );
}

// ── text around it ────────────────────────────────────────────────────────────

const DISTANCE = { min: 0, max: 500 };
const SURROUNDED = new Set(["image", "vector", "icon", "frame", "instance"]);

/** Text that lies free keeps away from this element. Shown where there is such a text. */
function TextAround() {
  const { nodes, viewport, state, resolve } = useStyleCtx();
  const size = viewport === "desktop" ? "base" : viewport;
  const now = resolve("flowAround");
  const doc = useEditor((s) => s.doc);
  const useful = useMemo(
    () => nodes.every((n) => SURROUNDED.has(n.type) && textCanRunAround(doc, n.id, size)),
    [doc, nodes, size],
  );
  if (state !== null || (now.state === "unset" && !useful)) return null;
  const value = now.value as StyleProps["flowAround"];
  const on = typeof value === "object";
  // Off on this screen size only, where a larger one has it on.
  const off =
    size === "base" ? { unset: ["flowAround" as const] } : { set: { flowAround: "none" as const } };
  return (
    <PropRow label="Wrap text" keys={["flowAround"]}>
      {({ run, setError }) => (
        <div className="si-pair">
          <input
            type="checkbox"
            className="sw"
            aria-label="Wrap text"
            checked={on}
            onChange={() => run(on ? off : { set: { flowAround: { distance: 16 } } })}
          />
          {on ? (
            <>
              <DraftInput<number>
                label="Distance to text"
                value={now.state === "set" ? value.distance : undefined}
                placeholder={String(value.distance)}
                inputMode="decimal"
                toText={String}
                parse={(t) => parseNumber(t, DISTANCE)}
                step={(t, d, s) => stepNumber(t || String(value.distance), d, s, 1, DISTANCE)}
                onCommit={(v) => run({ set: { flowAround: { distance: v ?? 0 } } })}
                onError={setError}
              />
              <span className="si-unit">px</span>
            </>
          ) : null}
        </div>
      )}
    </PropRow>
  );
}

// ── pins ──────────────────────────────────────────────────────────────────────

const NAMES = {
  x: { start: "Left", end: "Right", both: "Left and right", center: "Centre", scale: "Scale" },
  y: { start: "Top", end: "Bottom", both: "Top and bottom", center: "Centre", scale: "Scale" },
} as const;

/** Which edges hold: pressing an edge adds or releases it, none at all means the middle. */
export function toggleEdge(now: PinValue | null, edge: "start" | "end"): PinValue {
  const start = now === "start" || now === "both";
  const end = now === "end" || now === "both";
  const next = edge === "start" ? [!start, end] : [start, !end];
  return next[0] ? (next[1] ? "both" : "start") : next[1] ? "end" : "center";
}

function Pins() {
  const { nodes } = useStyleCtx();
  const store = useEditorStore();
  const read = (axis: "x" | "y"): PinValue | null => {
    const values = new Set(nodes.map((n) => deviceStyle(store, n).pin?.[axis] ?? "start"));
    return values.size === 1 ? [...values][0]! : null;
  };
  const x = read("x");
  const y = read("y");
  const edge = (axis: "x" | "y", side: "start" | "end") => {
    const now = axis === "x" ? x : y;
    return (
      <button
        key={axis + side}
        type="button"
        className="pin-edge"
        data-edge={axis + side}
        aria-label={`Hold ${NAMES[axis][side].toLowerCase()}`}
        aria-pressed={now === side || now === "both"}
        onClick={() => pinTo(store, axis, toggleEdge(now, side))}
      />
    );
  };
  const pick = (axis: "x" | "y", now: PinValue | null) => (
    <PickField<PinValue>
      label={axis === "x" ? "Horizontal resizing" : "Vertical resizing"}
      value={now}
      options={(Object.keys(NAMES[axis]) as PinValue[]).map((id) => ({
        id,
        label: NAMES[axis][id],
      }))}
      onChange={(v) => pinTo(store, axis, v)}
    />
  );
  return (
    <fieldset className="pins" aria-label="When the parent is resized">
      <div className="pin-box" data-x={x ?? undefined} data-y={y ?? undefined}>
        {edge("x", "start")}
        {edge("x", "end")}
        {edge("y", "start")}
        {edge("y", "end")}
        <span className="pin-core" />
      </div>
      <div className="pin-picks">
        {pick("x", x)}
        {pick("y", y)}
      </div>
    </fieldset>
  );
}
