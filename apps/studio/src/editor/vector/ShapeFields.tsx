/** The numbers of a shape, its line and its repetition. Used on the page and in the shape editor. */
import type { LiveShape, VectorNode, VisualDNA } from "@rune/document";
import { gradientCss } from "@rune/graphics";
import {
  ArrowRightLeft,
  Ban,
  Grid3x3,
  Link2,
  LoaderCircle,
  type LucideIcon,
  MoveDown,
  MoveLeft,
  MoveRight,
  MoveUp,
  Square,
  Unlink2,
} from "lucide-react";
import { useState } from "react";
import { MenuTrigger, Popover, Button as RacButton, Menu as RacMenu } from "react-aria-components";
import { MenuItem, Segmented } from "../../ui/primitives.tsx";
import { ColourPanel } from "../colour/ColourPanel.tsx";
import { IconChoice, IconToggle, NumberField, PopoverButton, Row } from "../controls/index.tsx";
import { parseNumber, stepNumber } from "../inspector/units.ts";
import { Amount } from "./Amount.tsx";
import { colorOf } from "./Artwork.tsx";
import { FillControls } from "./FillControls.tsx";
import type { Paint, Repeat, StylePatch } from "./model.ts";

type Change = (live: LiveShape, label: string, key: string) => void;
type Style = (patch: StylePatch, label: string, key?: string) => void;
const percent = (n: number) => Math.round(n * 100);

/** A number in a filled field, without a slider. */
export function Exact({
  label,
  prefix,
  value,
  unit,
  min = -100000,
  max = 100000,
  step = 1,
  onCommit,
}: {
  label: string;
  prefix: string;
  value: number;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  onCommit: (value: number) => void;
}) {
  const rules = { min, max };
  return (
    <NumberField<number>
      label={label}
      prefix={prefix}
      value={Math.round(value * 100) / 100}
      inputMode="decimal"
      {...(unit && { unit })}
      toText={String}
      parse={(text) => parseNumber(text, rules)}
      step={(text, dir, shift) => stepNumber(text, dir, shift, step, rules)}
      onCommit={(v) => v !== undefined && onCommit(v)}
    />
  );
}

const CORNERS = ["Top left", "Top right", "Bottom right", "Bottom left"] as const;

function RectFields({
  live,
  onChange,
}: {
  live: Extract<LiveShape, { kind: "rect" }>;
  onChange: Change;
}) {
  const [split, setSplit] = useState(new Set(live.corners).size > 1);
  const [a, b, c, d] = live.corners;
  const max = Math.round(Math.min(live.width, live.height) / 2) || 1;
  const all = (r: number) =>
    onChange({ ...live, corners: [r, r, r, r] }, "Round corners", "corners");
  return (
    <>
      <div className="sf-beside">
        <Amount
          label="Corners"
          value={new Set(live.corners).size > 1 ? null : a}
          min={0}
          max={max}
          limits={[0, 100000]}
          neutral={0}
          onChange={all}
        />
        <IconToggle
          label="Each corner"
          icon={split ? Unlink2 : Link2}
          isOn={split}
          onChange={(on) => {
            setSplit(on);
            if (!on) all(a);
          }}
        />
      </div>
      {split ? (
        <div className="sf-corners">
          {[a, b, d, c].map((value, i) => {
            const at = [0, 1, 3, 2][i] as 0 | 1 | 2 | 3;
            return (
              <Exact
                key={CORNERS[at]}
                label={`${CORNERS[at]} corner`}
                prefix={["◜", "◝", "◟", "◞"][i] as string}
                value={value}
                min={0}
                onCommit={(r) => {
                  const corners = [...live.corners] as typeof live.corners;
                  corners[at] = r;
                  onChange({ ...live, corners }, "Round corner", `corner-${at}`);
                }}
              />
            );
          })}
        </div>
      ) : null}
      <Segmented
        label="Corner shape"
        value={live.corner ?? "round"}
        options={[
          { id: "round", label: "Round" },
          { id: "cut", label: "Cut" },
          { id: "scoop", label: "Scoop" },
        ]}
        onChange={(corner) => {
          const { corner: _, ...rest } = live;
          // Without any radius the choice would not show.
          const corners = live.corners.some((r) => r > 0)
            ? live.corners
            : (Array(4).fill(Math.round(max / 3)) as typeof live.corners);
          onChange(
            { ...rest, corners, ...(corner !== "round" && { corner }) },
            "Corner shape",
            "corner-shape",
          );
        }}
      />
    </>
  );
}

const SIDES: { id: "top" | "right" | "bottom" | "left"; label: string; icon: LucideIcon }[] = [
  { id: "left", label: "Tail on the left", icon: MoveLeft },
  { id: "top", label: "Tail on top", icon: MoveUp },
  { id: "bottom", label: "Tail below", icon: MoveDown },
  { id: "right", label: "Tail on the right", icon: MoveRight },
];

export function LiveFields({ live, onChange }: { live: LiveShape; onChange: Change }) {
  const share = (
    label: string,
    value: number,
    write: (n: number) => LiveShape,
    key: string,
    range: [number, number] = [0, 100],
    neutral?: number,
  ) => (
    <Amount
      label={label}
      value={percent(value)}
      min={range[0]}
      max={range[1]}
      unit="%"
      {...(neutral !== undefined && { neutral })}
      onChange={(n) => onChange(write(n / 100), label, key)}
    />
  );
  switch (live.kind) {
    case "rect":
      return <RectFields live={live} onChange={onChange} />;
    case "ellipse":
      return (
        <>
          <Amount
            label="Arc"
            value={live.sweep}
            min={0}
            max={360}
            limits={[-360, 360]}
            unit="°"
            neutral={360}
            onChange={(sweep) => onChange({ ...live, sweep }, "Change arc", "arc")}
          />
          <Amount
            label="Start"
            value={live.start}
            min={-180}
            max={180}
            limits={[-360, 360]}
            unit="°"
            neutral={0}
            onChange={(start) => onChange({ ...live, start }, "Turn arc", "start")}
          />
          {share("Hole", live.inner, (inner) => ({ ...live, inner }), "inner", [0, 99], 0)}
        </>
      );
    case "polygon":
      return (
        <>
          <Amount
            label="Sides"
            value={live.sides}
            min={3}
            max={12}
            limits={[3, 64]}
            onChange={(n) => onChange({ ...live, sides: Math.round(n) }, "Change sides", "sides")}
          />
          {share("Rounding", live.round, (round) => ({ ...live, round }), "round", [0, 100], 0)}
        </>
      );
    case "star":
      return (
        <>
          <Amount
            label="Points"
            value={live.points}
            min={3}
            max={24}
            limits={[3, 64]}
            onChange={(n) =>
              onChange({ ...live, points: Math.round(n) }, "Change points", "points")
            }
          />
          {share("Depth", live.depth, (depth) => ({ ...live, depth }), "depth", [0, 95])}
          {share("Rounding", live.round, (round) => ({ ...live, round }), "round", [0, 100], 0)}
        </>
      );
    case "arrow":
      return (
        <>
          {share("Head", live.head, (head) => ({ ...live, head }), "head", [5, 100])}
          {share(
            "Thickness",
            live.thickness,
            (thickness) => ({ ...live, thickness }),
            "thickness",
            [2, 100],
          )}
          <Segmented
            label="Heads"
            value={live.double ? "two" : "one"}
            options={[
              { id: "one", label: "One head" },
              { id: "two", label: "Both ends" },
            ]}
            onChange={(v) => {
              const { double: _, ...rest } = live;
              onChange(v === "two" ? { ...rest, double: true } : rest, "Arrow heads", "double");
            }}
          />
        </>
      );
    case "bubble":
      return (
        <>
          <Amount
            label="Corners"
            value={live.radius}
            min={0}
            max={Math.round(Math.min(live.width, live.height) / 2) || 1}
            limits={[0, 100000]}
            onChange={(radius) => onChange({ ...live, radius }, "Round corners", "radius")}
          />
          <IconChoice
            label="Tail side"
            value={live.side}
            options={SIDES}
            onChange={(side) => onChange({ ...live, side }, "Move tail", "side")}
          />
          {share("Tail position", live.at, (at) => ({ ...live, at }), "at")}
          {share("Tail length", live.tail, (tail) => ({ ...live, tail }), "tail", [0, 60])}
          {share("Tail width", live.spread, (spread) => ({ ...live, spread }), "spread", [2, 100])}
        </>
      );
  }
}

const paintName = (paint: VectorNode["fill"]) =>
  paint === undefined || paint === "none"
    ? "None"
    : typeof paint === "string"
      ? paint
      : paint.token.replace("color.", "");

export function PaintButton({
  prop,
  node,
  dna,
  onStyle,
}: {
  prop: "fill" | "stroke";
  node: VectorNode;
  dna: VisualDNA;
  onStyle: Style;
}) {
  const [error, setError] = useState<string | null>(null);
  const gradient = prop === "fill" ? node.fillGradient : undefined;
  const paint = node[prop];
  const none = !gradient && (paint === "none" || (prop === "stroke" && paint === undefined));
  const background = gradient
    ? gradientCss(gradient, (c) => colorOf(dna, c, "transparent"))
    : colorOf(dna, paint, prop === "fill" ? "#000000" : "transparent");
  const label = prop === "fill" ? "Fill" : "Line";
  return (
    <PopoverButton
      label={`${label} colour, ${gradient ? "Gradient" : paintName(paint)}`}
      button={
        <>
          <span className="ve-swatch" data-none={none || undefined} style={{ background }} />
          <span className="sf-paint-name">{gradient ? "Gradient" : paintName(paint)}</span>
        </>
      }
    >
      {prop === "fill" ? (
        <FillControls node={node} dna={dna} onChange={onStyle} onError={setError} />
      ) : (
        <ColourPanel
          none={false}
          label="Line"
          value={none ? undefined : (paint as never)}
          onPick={(value) =>
            onStyle(
              {
                stroke: value as Paint,
                ...(!node.strokeWidth && { strokeWidth: 2 }),
              },
              "Change line colour",
            )
          }
          onError={setError}
        />
      )}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </PopoverButton>
  );
}

const DASHES: [string, string, number[] | undefined][] = [
  ["solid", "Solid", undefined],
  ["dash", "Dashed", [3, 2]],
  ["dot", "Dotted", [0, 2]],
  ["mixed", "Dash, dot", [4, 2, 0, 2]],
];
const ENDS = [
  ["none", "No end"],
  ["arrow", "Arrow"],
  ["triangle", "Triangle"],
  ["circle", "Circle"],
  ["square", "Square"],
  ["diamond", "Diamond"],
  ["bar", "Bar"],
] as const;
type End = (typeof ENDS)[number][0];

/** Drawn with the same geometry as the real end, turned to point outwards. */
function EndIcon({ end, at }: { end: End; at: "start" | "end" }) {
  const head: Record<End, string> = {
    none: "",
    arrow: "M19 4l6 6-6 6",
    triangle: "M18 4l8 6-8 6z",
    circle: "M18 10a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0z",
    square: "M19 6.5h7v7h-7z",
    diamond: "M17 10l4.5-4.5L26 10l-4.5 4.5z",
    bar: "M25 4v12",
  };
  return (
    <svg
      width="30"
      height="20"
      viewBox="0 0 30 20"
      aria-hidden
      style={at === "start" ? { transform: "scaleX(-1)" } : undefined}
    >
      <path d="M4 10h20" stroke="currentColor" strokeWidth="1.5" />
      <path
        d={head[end]}
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        fill={end === "arrow" || end === "bar" ? "none" : "currentColor"}
      />
    </svg>
  );
}

function EndChoice({
  at,
  value,
  onChange,
}: {
  at: "start" | "end";
  value: End;
  onChange: (end: End) => void;
}) {
  const label = at === "start" ? "Line start" : "Line end";
  return (
    <MenuTrigger>
      <RacButton
        className="ct-open sf-end"
        aria-label={`${label}: ${ENDS.find((e) => e[0] === value)?.[1]}`}
      >
        <EndIcon end={value} at={at} />
      </RacButton>
      <Popover placement="bottom" offset={4}>
        <RacMenu className="menu" aria-label={label} onAction={(key) => onChange(key as End)}>
          {ENDS.map(([id, name]) => (
            <MenuItem key={id} id={id}>
              {name}
            </MenuItem>
          ))}
        </RacMenu>
      </Popover>
    </MenuTrigger>
  );
}

const TAPERS: [string, string, { start: number; end: number } | undefined][] = [
  ["even", "Even", undefined],
  ["both", "Both", { start: 0, end: 0 }],
  ["start", "Start", { start: 0, end: 1 }],
  ["end", "End", { start: 1, end: 0 }],
];

/** Everything about the line. `open` shapes also have ends. `scale` turns artwork units into pixels. */
export function StrokeFields({
  node,
  dna,
  open,
  scale = 1,
  onStyle,
}: {
  node: VectorNode;
  dna: VisualDNA;
  open: boolean;
  scale?: number;
  onStyle: Style;
}) {
  const on = node.stroke !== undefined && node.stroke !== "none";
  const width = node.strokeWidth ?? 1;
  const dash = node.strokeDash;
  const cap = node.strokeLinecap ?? "round";
  const inWidths = (n: number) => Math.round((n / (width || 1)) * 100) / 100;
  const setDash = (pattern: number[] | undefined, key?: string) =>
    onStyle(
      {
        strokeDash: pattern?.map((n) => Math.min(1000, n * width)),
        // A dot is a dash without length: only round or square ends make it visible.
        ...(pattern?.includes(0) && cap === "butt" && { strokeLinecap: "round" }),
        ...(pattern && { strokeTaper: undefined }),
      },
      "Change dashes",
      key,
    );
  const taper = node.strokeTaper;
  const style =
    DASHES.find(([, , p]) => JSON.stringify(p) === JSON.stringify(dash?.map(inWidths)))?.[0] ??
    "custom";
  return (
    <>
      <Row>
        <PaintButton prop="stroke" node={node} dna={dna} onStyle={onStyle} />
        {on ? (
          <IconToggle
            label="Remove line"
            icon={Ban}
            isOn={false}
            onChange={() => onStyle({ stroke: "none" }, "Remove line")}
          />
        ) : null}
      </Row>
      {on ? (
        <>
          <Amount
            label="Width"
            value={width * scale}
            min={0}
            max={Math.max(24, Math.min(200, Math.ceil(width * scale)))}
            limits={[0, 1000 * scale]}
            step={0.5}
            onChange={(n) => {
              const next = Math.max(0, n / scale);
              onStyle(
                {
                  strokeWidth: next,
                  // Dashes are felt relative to the width, so they grow with it.
                  ...(dash &&
                    width > 0 &&
                    next > 0 && {
                      strokeDash: dash.map((d) => Math.min(1000, (d / width) * next)),
                    }),
                },
                "Line width",
                "stroke-width",
              );
            }}
          />
          <div className="sf-dashes" role="radiogroup" aria-label="Line style">
            {DASHES.map(([id, label, pattern]) => (
              <RacButton
                key={id}
                {...{ role: "radio", "aria-checked": style === id }}
                className="sf-dash"
                aria-label={label}
                data-on={style === id || undefined}
                onPress={() => setDash(pattern)}
              >
                <svg viewBox="0 0 48 12" aria-hidden>
                  <line
                    x1="4"
                    x2="44"
                    y1="6"
                    y2="6"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray={pattern?.map((n) => n * 2.5).join(" ")}
                  />
                </svg>
              </RacButton>
            ))}
          </div>
          {dash ? (
            <Row>
              {dash.slice(0, 4).map((value, i) => (
                <Exact
                  // biome-ignore lint/suspicious/noArrayIndexKey: dash and gap take turns by position
                  key={i}
                  label={`${i % 2 ? "Gap" : "Dash"}${i > 1 ? " 2" : ""}`}
                  prefix={i % 2 ? "Gap" : "Dash"}
                  value={value * scale}
                  min={0}
                  max={1000 * scale}
                  onCommit={(v) =>
                    onStyle(
                      { strokeDash: dash.map((d, n) => (n === i ? v / scale : d)) },
                      "Change dashes",
                      `dash-${i}`,
                    )
                  }
                />
              ))}
            </Row>
          ) : null}
          {open ? (
            <Row label="Ends">
              <EndChoice
                at="start"
                value={node.strokeStart ?? "none"}
                onChange={(end) =>
                  onStyle({ strokeStart: end === "none" ? undefined : end }, "Line start")
                }
              />
              <RacButton
                className="ct-icon sf-swap"
                aria-label="Swap ends"
                onPress={() =>
                  onStyle(
                    { strokeStart: node.strokeEnd, strokeEnd: node.strokeStart },
                    "Swap line ends",
                  )
                }
              >
                <ArrowRightLeft size={14} strokeWidth={1.5} aria-hidden />
              </RacButton>
              <EndChoice
                at="end"
                value={node.strokeEnd ?? "none"}
                onChange={(end) =>
                  onStyle({ strokeEnd: end === "none" ? undefined : end }, "Line end")
                }
              />
            </Row>
          ) : null}
          {open && (node.strokeStart || node.strokeEnd) ? (
            <Amount
              label="End size"
              value={node.strokeEndSize ?? 4}
              min={2}
              max={12}
              limits={[1, 20]}
              step={0.5}
              unit="×"
              neutral={4}
              onChange={(n) => onStyle({ strokeEndSize: n }, "End size", "end-size")}
            />
          ) : null}
          <Segmented
            label="Line caps"
            value={cap}
            options={[
              { id: "butt", label: "Flat" },
              { id: "round", label: "Round" },
              { id: "square", label: "Square" },
            ]}
            onChange={(v) => onStyle({ strokeLinecap: v }, "Line caps")}
          />
          {node.type === "line" ? null : (
            <Segmented
              label="Line corners"
              value={node.strokeLinejoin ?? "round"}
              options={[
                { id: "miter", label: "Sharp" },
                { id: "round", label: "Round" },
                { id: "bevel", label: "Cut" },
              ]}
              onChange={(v) => onStyle({ strokeLinejoin: v }, "Line corners")}
            />
          )}
          {dash ? null : (
            <Row label="Taper">
              <Segmented
                label="Taper"
                value={
                  TAPERS.find(([, , t]) => JSON.stringify(t) === JSON.stringify(taper))?.[0] ??
                  "both"
                }
                options={TAPERS.map(([id, label]) => ({ id, label }))}
                onChange={(id) =>
                  onStyle({ strokeTaper: TAPERS.find((t) => t[0] === id)?.[2] }, "Taper line")
                }
              />
            </Row>
          )}
          {taper ? (
            <Row>
              {(["start", "end"] as const).map((end) => (
                <Exact
                  key={end}
                  label={`Width at the ${end}`}
                  prefix={end === "start" ? "Start" : "End"}
                  unit="%"
                  value={taper[end] * 100}
                  min={0}
                  max={100}
                  onCommit={(v) =>
                    onStyle(
                      { strokeTaper: { ...taper, [end]: v / 100 } },
                      "Taper line",
                      `taper-${end}`,
                    )
                  }
                />
              ))}
            </Row>
          ) : null}
        </>
      ) : null}
    </>
  );
}

/** Copies that follow the original. */
export function RepeatFields({
  repeat,
  size,
  onChange,
}: {
  repeat: Repeat | undefined;
  /** Size of what is repeated, for a good start. */
  size: { width: number; height: number };
  onChange: (repeat: Repeat | null, label: string, key?: string) => void;
}) {
  const kind = repeat?.kind ?? "none";
  const big = Math.max(size.width, size.height, 1);
  const set = (patch: object, key: string) =>
    repeat && onChange({ ...repeat, ...patch } as Repeat, "Change repeat", key);
  return (
    <>
      <IconChoice
        label="Repeat"
        value={kind}
        options={[
          { id: "none", label: "No repeat", icon: Square },
          { id: "radial", label: "Around a centre", icon: LoaderCircle },
          { id: "grid", label: "In a grid", icon: Grid3x3 },
        ]}
        onChange={(next) => {
          if (next === kind) return;
          if (next === "none") onChange(null, "Stop repeating");
          else if (next === "radial") {
            onChange(
              { kind: "radial", count: 8, radius: Math.round(big * 1.2), sweep: 360, turn: true },
              "Repeat around",
            );
          } else {
            const gap = Math.round(big * 0.25);
            onChange({ kind: "grid", columns: 3, rows: 3, gapX: gap, gapY: gap }, "Repeat in grid");
          }
        }}
      />
      {repeat?.kind === "radial" ? (
        <>
          <Amount
            label="Copies"
            value={repeat.count}
            min={2}
            max={24}
            limits={[2, 64]}
            onChange={(n) => set({ count: Math.round(n) }, "count")}
          />
          <Amount
            label="Radius"
            value={repeat.radius}
            min={0}
            max={Math.max(Math.round(big * 4), Math.ceil(repeat.radius))}
            limits={[0, 100000]}
            onChange={(radius) => set({ radius }, "radius")}
          />
          <Amount
            label="Spread"
            value={repeat.sweep}
            min={0}
            max={360}
            limits={[-360, 360]}
            unit="°"
            neutral={360}
            onChange={(sweep) => set({ sweep }, "sweep")}
          />
          <Segmented
            label="Copies turn"
            value={repeat.turn ? "turn" : "keep"}
            options={[
              { id: "turn", label: "Turn" },
              { id: "keep", label: "Keep upright" },
            ]}
            onChange={(v) => set({ turn: v === "turn" }, "turn")}
          />
        </>
      ) : null}
      {repeat?.kind === "grid" ? (
        <>
          <Amount
            label="Columns"
            value={repeat.columns}
            min={1}
            max={12}
            limits={[1, 24]}
            onChange={(n) => set({ columns: Math.round(n) }, "columns")}
          />
          <Amount
            label="Rows"
            value={repeat.rows}
            min={1}
            max={12}
            limits={[1, 24]}
            onChange={(n) => set({ rows: Math.round(n) }, "rows")}
          />
          <Row>
            <Exact
              label="Gap across"
              prefix="↔"
              value={repeat.gapX}
              onCommit={(gapX) => set({ gapX }, "gapX")}
            />
            <Exact
              label="Gap down"
              prefix="↕"
              value={repeat.gapY}
              onCommit={(gapY) => set({ gapY }, "gapY")}
            />
          </Row>
          <Amount
            label="Shift rows"
            value={percent(repeat.shift ?? 0)}
            min={0}
            max={100}
            unit="%"
            neutral={0}
            onChange={(n) => set({ shift: n / 100 }, "shift")}
          />
          <Amount
            label="Turn towards the end"
            value={repeat.rotate ?? 0}
            min={-180}
            max={180}
            limits={[-360, 360]}
            unit="°"
            neutral={0}
            onChange={(rotate) => set({ rotate }, "rotate")}
          />
        </>
      ) : null}
      {repeat ? (
        <>
          <Amount
            label="Size of the last"
            value={percent(repeat.scale ?? 1)}
            min={5}
            max={200}
            unit="%"
            neutral={100}
            onChange={(n) => set({ scale: n / 100 }, "scale")}
          />
          <Amount
            label="Opacity of the last"
            value={percent(repeat.fade ?? 1)}
            min={0}
            max={100}
            unit="%"
            neutral={100}
            onChange={(n) => set({ fade: n / 100 }, "fade")}
          />
        </>
      ) : null}
    </>
  );
}

/** Whether the outline has ends that can carry an arrow. */
export function isOpen(node: VectorNode): boolean {
  return node.type === "line" || (node.type === "path" && !node.live && !/z\s*$/i.test(node.d));
}
