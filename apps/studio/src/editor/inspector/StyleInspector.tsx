import {
  type Operation,
  type RuneNode,
  type StyleKey,
  type StyleProps,
  StylePropsSchema,
} from "@rune/document";
import { ChevronDown, ChevronRight, Link2, Unlink2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { DraftInput } from "./DraftInput.tsx";
import {
  BackgroundImageRow,
  EffectRows,
  FlowAlignRows,
  FocalPointRows,
  PerSideRows,
  TextFlowRows,
  TransformRows,
} from "./extra-rows.tsx";
import {
  ColorPicker,
  ColorRow,
  EnumRow,
  LengthInput,
  LengthRow,
  NumberRow,
  opts,
  PropRow,
  RADIUS_RULES,
  SIZE_RULES,
  SPACE_RULES,
  TokenRow,
} from "./fields.tsx";
import "./inspector.css";
import { type SectionId, sectionsFor } from "./sections.ts";
import { type StyleChange, StyleContext, type StyleCtx, useStyleCtx } from "./style-context.tsx";
import { resolveStyleValue, resolveTarget, TARGET_LABEL } from "./style-target.ts";
import type { LengthRules, LengthValue } from "./units.ts";

// ── session-scoped open state ─────────────────────────────────────────────────

const DEFAULT_OPEN: Record<SectionId, boolean> = {
  layout: true,
  size: true,
  spacing: true,
  typography: true,
  fill: true,
  border: false,
  effects: false,
  position: false,
};
const openState = new Map<SectionId, boolean>();

const SECTION_TITLE: Record<SectionId, string> = {
  layout: "Layout",
  size: "Size",
  spacing: "Spacing",
  typography: "Typography",
  fill: "Fill",
  border: "Border",
  effects: "Effects",
  position: "Position",
};

function Section({ id, children }: { id: SectionId; children: ReactNode }) {
  const [open, setOpen] = useState(openState.get(id) ?? DEFAULT_OPEN[id]);
  const toggle = () => {
    openState.set(id, !open);
    setOpen(!open);
  };
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section className="si-section" aria-label={SECTION_TITLE[id]}>
      <h3 className="si-heading">
        <button
          type="button"
          className="si-toggle"
          aria-expanded={open}
          aria-controls={`si-body-${id}`}
          onClick={toggle}
        >
          <Chevron size={14} strokeWidth={1.75} aria-hidden />
          {SECTION_TITLE[id]}
        </button>
      </h3>
      {open ? (
        <div className="si-body" id={`si-body-${id}`}>
          {children}
        </div>
      ) : null}
    </section>
  );
}

// ── sections ──────────────────────────────────────────────────────────────────

const DISPLAY = opts(["block", "flex", "grid", "inline", "inline-block", "inline-flex", "none"]);

function LayoutSection() {
  const ctx = useStyleCtx();
  const display = ctx.resolve("display").value;
  const isFlex = display === "flex" || display === "inline-flex";
  const advanced = ctx.mode === "advanced";
  return (
    <Section id="layout">
      <EnumRow label="Display" prop="display" options={DISPLAY} />
      {isFlex ? (
        <>
          <EnumRow
            label="Direction"
            prop="flexDirection"
            options={opts(["row", "column", "row-reverse", "column-reverse"])}
          />
          <EnumRow label="Wrap" prop="flexWrap" options={opts(["nowrap", "wrap"])} />
          <EnumRow
            label="Justify"
            prop="justifyContent"
            options={opts([
              "flex-start",
              "center",
              "flex-end",
              "space-between",
              "space-around",
              "space-evenly",
            ])}
          />
          <EnumRow
            label="Align"
            prop="alignItems"
            options={opts(["stretch", "flex-start", "center", "flex-end", "baseline"])}
          />
        </>
      ) : null}
      {display === "grid" ? (
        <NumberRow label="Columns" prop="gridColumns" rules={{ min: 1, max: 24, int: true }} />
      ) : null}
      {isFlex || display === "grid" ? (
        <LengthRow label="Gap" prop="gap" rules={SPACE_RULES} tokenGroup="space" />
      ) : null}
      {advanced && (isFlex || display === "grid") ? (
        <>
          <LengthRow label="Row gap" prop="rowGap" rules={SPACE_RULES} tokenGroup="space" />
          <LengthRow label="Column gap" prop="columnGap" rules={SPACE_RULES} tokenGroup="space" />
        </>
      ) : null}
      {advanced ? (
        <>
          <EnumRow
            label="Align self"
            prop="alignSelf"
            options={opts(["auto", "stretch", "flex-start", "center", "flex-end"])}
          />
          <NumberRow label="Flex grow" prop="flexGrow" rules={{ min: 0, max: 100 }} />
          <NumberRow label="Flex shrink" prop="flexShrink" rules={{ min: 0, max: 100 }} />
          <NumberRow
            label="Column span"
            prop="gridColumnSpan"
            rules={{ min: 1, max: 24, int: true }}
          />
          <FlowAlignRows />
        </>
      ) : null}
    </Section>
  );
}

const AUTO_RULES: LengthRules = { ...SIZE_RULES, allowAuto: true };

const ASPECT_RE = /^(\d{1,4})\s*[/:]\s*(\d{1,4})$/;
function parseAspect(text: string) {
  const t = text.trim().toLowerCase();
  const m = ASPECT_RE.exec(t);
  const value = t === "auto" ? "auto" : m ? `${m[1]}/${m[2]}` : "";
  const ok = StylePropsSchema.shape.aspectRatio.safeParse(value).success;
  return ok
    ? ({ ok: true, value } as const)
    : ({ ok: false, error: "Use a ratio such as 16/9, or auto." } as const);
}

function SizeSection({ node }: { node: RuneNode }) {
  const ctx = useStyleCtx();
  const r = ctx.resolve("aspectRatio");
  return (
    <Section id="size">
      <LengthRow label="Width" prop="width" rules={AUTO_RULES} />
      <LengthRow label="Height" prop="height" rules={AUTO_RULES} />
      <LengthRow label="Min width" prop="minWidth" rules={AUTO_RULES} />
      <LengthRow label="Max width" prop="maxWidth" rules={SIZE_RULES} />
      <LengthRow label="Min height" prop="minHeight" rules={AUTO_RULES} />
      <LengthRow label="Max height" prop="maxHeight" rules={SIZE_RULES} />
      <PropRow label="Aspect ratio" keys={["aspectRatio"]}>
        {(h) => (
          <DraftAspect
            value={r.state === "set" ? (r.value as string) : undefined}
            inherited={r.state === "inherited" ? String(r.value) : ""}
            onCommit={(v) =>
              h.run(v === undefined ? { unset: ["aspectRatio"] } : { set: { aspectRatio: v } })
            }
            onError={h.setError}
          />
        )}
      </PropRow>
      {node.type === "image" ? (
        <>
          <EnumRow
            label="Image fit"
            prop="objectFit"
            options={opts(["cover", "contain", "fill", "none"])}
          />
          <FocalPointRows />
        </>
      ) : null}
    </Section>
  );
}

function DraftAspect(p: {
  value: string | undefined;
  inherited: string;
  onCommit: (v: string | undefined) => void;
  onError: (m: string | null) => void;
}) {
  return (
    <DraftInput<string>
      label="Aspect ratio"
      value={p.value}
      placeholder={p.inherited}
      toText={(v) => v}
      parse={parseAspect}
      onCommit={p.onCommit}
      onError={p.onError}
    />
  );
}

const SIDES = ["Top", "Right", "Bottom", "Left"] as const;

function SpacingBox({ kind }: { kind: "padding" | "margin" }) {
  const ctx = useStyleCtx();
  const keys = SIDES.map((s) => `${kind}${s}` as StyleKey);
  const states = keys.map((k) => ctx.resolve(k));
  const same = states.every((s) => JSON.stringify(s.value) === JSON.stringify(states[0]?.value));
  const [linked, setLinked] = useState(same);
  const rules: LengthRules =
    kind === "margin" ? { ...SPACE_RULES, allowAuto: true, allowNegative: true } : SPACE_RULES;
  const Title = kind === "padding" ? "Padding" : "Margin";
  const Icon = linked ? Link2 : Unlink2;
  return (
    <div className="si-group">
      <div className="si-subhead">
        <span>{Title}</span>
        <button
          type="button"
          className="si-iconbtn"
          aria-pressed={linked}
          aria-label={`Link ${kind} sides`}
          title={linked ? "Sides are linked" : "Sides are independent"}
          onClick={() => setLinked(!linked)}
        >
          <Icon size={13} strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      {linked ? (
        <PropRow label={Title} short="All sides" keys={keys}>
          {(h) => {
            const first = states[0];
            const anySet = states.some((s) => s.state === "set");
            return (
              <LengthInput
                label={Title}
                value={same && anySet ? (first?.value as LengthValue) : undefined}
                inherited={same && !anySet ? first?.value : undefined}
                placeholder={same ? undefined : "Mixed"}
                rules={rules}
                tokenGroup="space"
                onCommit={(v) =>
                  h.run(
                    v === undefined
                      ? { unset: keys }
                      : { set: Object.fromEntries(keys.map((k) => [k, v])) as StyleProps },
                  )
                }
                onError={h.setError}
              />
            );
          }}
        </PropRow>
      ) : (
        SIDES.map((side, i) => (
          <LengthRow
            key={side}
            label={`${Title} ${side.toLowerCase()}`}
            short={side}
            prop={keys[i] as StyleKey}
            rules={rules}
            tokenGroup="space"
          />
        ))
      )}
    </div>
  );
}

function SpacingSection() {
  return (
    <Section id="spacing">
      <SpacingBox kind="padding" />
      <SpacingBox kind="margin" />
    </Section>
  );
}

const WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => ({
  value: String(w),
  label: String(w),
}));

function TypographySection() {
  const ctx = useStyleCtx();
  return (
    <Section id="typography">
      <TokenRow label="Text style" prop="textStyle" group="text" />
      <TokenRow label="Font" prop="fontFamily" group="font" />
      <NumberRow label="Size" prop="fontSize" rules={{ min: 6, max: 400 }} unit="px" />
      <EnumRow label="Weight" prop="fontWeight" options={WEIGHTS} />
      <NumberRow label="Line height" prop="lineHeight" rules={{ min: 0.5, max: 4 }} step={0.1} />
      <NumberRow
        label="Letter spacing"
        prop="letterSpacing"
        rules={{ min: -0.2, max: 1 }}
        step={0.01}
        unit="em"
      />
      <EnumRow
        label="Align"
        prop="textAlign"
        options={opts(["left", "center", "right", "justify"])}
      />
      <EnumRow
        label="Transform"
        prop="textTransform"
        options={opts(["none", "uppercase", "lowercase", "capitalize"])}
      />
      <EnumRow
        label="Decoration"
        prop="textDecoration"
        options={opts(["none", "underline", "line-through"])}
      />
      <EnumRow label="Style" prop="fontStyle" options={opts(["normal", "italic"])} />
      <ColorRow label="Colour" prop="color" />
      {ctx.mode === "advanced" ? <TextFlowRows /> : null}
    </Section>
  );
}

function GradientRow() {
  const ctx = useStyleCtx();
  const r = ctx.resolve("backgroundGradient");
  type Stop = { color: string | { token: string }; at: number };
  type Grad = { type: "linear" | "radial"; angle?: number; stops: Stop[] };
  const g = r.state === "unset" ? undefined : (r.value as Grad);
  const accentKey = ctx.dna.color.accent ? "accent" : (Object.keys(ctx.dna.color)[0] ?? "accent");
  const fresh: Grad = {
    type: "linear",
    angle: 180,
    stops: [
      { color: { token: `color.${accentKey}` }, at: 0 },
      { color: "transparent", at: 100 },
    ],
  };
  return (
    <PropRow label="Gradient" keys={["backgroundGradient"]} wide>
      {(h) => {
        const write = (next: Grad) => h.run({ set: { backgroundGradient: next } as StyleProps });
        if (!g) {
          return (
            <button type="button" className="btn si-add" onClick={() => write(fresh)}>
              Add gradient
            </button>
          );
        }
        const first = g.stops[0] as Stop;
        const last = g.stops[g.stops.length - 1] as Stop;
        const setStop = (idx: number, color: Stop["color"]) =>
          write({ ...g, stops: g.stops.map((s, i) => (i === idx ? { ...s, color } : s)) });
        return (
          <div className="si-grad">
            <select
              className="input si-select"
              aria-label="Gradient type"
              value={g.type}
              onChange={(e) => write({ ...g, type: e.target.value as Grad["type"] })}
            >
              <option value="linear">Linear</option>
              <option value="radial">Radial</option>
            </select>
            {g.type === "linear" ? (
              <input
                className="input si-input"
                type="number"
                min={0}
                max={360}
                aria-label="Gradient angle"
                value={g.angle ?? 180}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (e.target.value === "" || !(n >= 0 && n <= 360)) {
                    h.setError("Angle must be between 0 and 360.");
                    return;
                  }
                  h.setError(null);
                  write({ ...g, angle: n });
                }}
              />
            ) : null}
            <ColorPicker
              label="Gradient start"
              value={first.color}
              onPick={(v) => setStop(0, v)}
              onError={h.setError}
            />
            <ColorPicker
              label="Gradient end"
              value={last.color}
              onPick={(v) => setStop(g.stops.length - 1, v)}
              onError={h.setError}
            />
          </div>
        );
      }}
    </PropRow>
  );
}

function FillSection() {
  return (
    <Section id="fill">
      <ColorRow label="Background" prop="backgroundColor" />
      <GradientRow />
      <BackgroundImageRow />
    </Section>
  );
}

function BorderSection() {
  return (
    <Section id="border">
      <NumberRow
        label="Border width"
        short="Width"
        prop="borderWidth"
        rules={{ min: 0, max: 64 }}
        unit="px"
      />
      <EnumRow
        label="Border style"
        short="Style"
        prop="borderStyle"
        options={opts(["none", "solid", "dashed", "dotted"])}
      />
      <ColorRow label="Border colour" short="Colour" prop="borderColor" />
      <LengthRow label="Radius" prop="borderRadius" rules={RADIUS_RULES} tokenGroup="radius" />
      <PerSideRows />
    </Section>
  );
}

function EffectsSection() {
  return (
    <Section id="effects">
      <TokenRow
        label="Shadow"
        prop="boxShadow"
        group="shadow"
        extra={[{ value: "none", label: "none" }]}
      />
      <NumberRow label="Opacity" prop="opacity" rules={{ min: 0, max: 100 }} scale={100} unit="%" />
      <EffectRows />
    </Section>
  );
}

function PositionSection() {
  const ctx = useStyleCtx();
  const pos = ctx.resolve("position").value;
  const offsets = pos !== undefined && pos !== "static";
  const off: LengthRules = { ...AUTO_RULES, allowNegative: true };
  return (
    <Section id="position">
      <EnumRow
        label="Position"
        prop="position"
        options={opts(["static", "relative", "absolute", "sticky"])}
      />
      {offsets ? (
        <>
          <LengthRow label="Top" prop="top" rules={off} />
          <LengthRow label="Right" prop="right" rules={off} />
          <LengthRow label="Bottom" prop="bottom" rules={off} />
          <LengthRow label="Left" prop="left" rules={off} />
          <NumberRow label="Z-index" prop="zIndex" rules={{ min: -100, max: 1000, int: true }} />
        </>
      ) : null}
      <EnumRow
        label="Overflow"
        prop="overflow"
        options={opts(["visible", "hidden", "auto", "clip"])}
      />
      <TransformRows />
    </Section>
  );
}

// ── root ──────────────────────────────────────────────────────────────────────

/** `nodes` holds every selected node when several are edited together; `node` is the primary. */
export function StyleInspector({ node, nodes = [node] }: { node: RuneNode; nodes?: RuneNode[] }) {
  const store = useEditorStore();
  const viewport = useEditor((s) => s.viewport);
  const mode = useEditor((s) => s.mode);
  const dna = useEditor((s) => s.doc.dna);
  const [hover, setHover] = useState(false);
  const target = resolveTarget(viewport, hover);

  const states = (key: StyleKey) =>
    nodes.map((n) => resolveStyleValue(n.style, key, target, viewport));
  const mixed = (key: StyleKey) => {
    if (nodes.length < 2) return false;
    const [first, ...rest] = states(key).map((s) => JSON.stringify([s.state, s.value]));
    return rest.some((s) => s !== first);
  };
  const ctx: StyleCtx = {
    node,
    mixed,
    dna,
    target,
    viewport,
    mode,
    resolve: (key) =>
      mixed(key)
        ? { state: "set", value: undefined, source: target }
        : resolveStyleValue(node.style, key, target, viewport),
    apply(change: StyleChange, label: string, group: string) {
      const ops: Operation[] = nodes.map((n) => ({
        type: "node.updateStyle",
        params: {
          nodeId: n.id,
          target,
          ...(change.set && { set: change.set }),
          ...(change.unset && { unset: change.unset }),
        },
      }));
      const r = store.getState().dispatch(ops, {
        label,
        coalesceKey: `style:${nodes.map((n) => n.id).join(",")}:${target}:${group}`,
      });
      return r.ok ? null : r.error.message;
    },
  };

  // Only what applies to every selected node.
  const has = (id: SectionId) => nodes.every((n) => sectionsFor(n.type).includes(id));
  return (
    <StyleContext.Provider value={ctx}>
      <div className="si">
        <fieldset className="si-target" aria-label="Style target">
          <div className="si-target-text">
            <span className="si-target-label">Editing</span>
            <strong data-testid="style-target">{TARGET_LABEL[target]}</strong>
            {target === "hover" ? (
              <span className="si-hint">on {TARGET_LABEL[resolveTarget(viewport, false)]}</span>
            ) : null}
          </div>
          <button
            type="button"
            className="si-chip"
            aria-pressed={hover}
            onClick={() => setHover(!hover)}
          >
            Hover
          </button>
        </fieldset>
        {viewport === "desktop" && !hover ? null : (
          <p className="si-hint si-hint-block">
            {hover
              ? "Hover styles apply on top of this size."
              : `Values not set here are inherited from a wider size.`}
          </p>
        )}
        {has("typography") ? <TypographySection /> : null}
        {has("layout") ? <LayoutSection /> : null}
        {has("size") ? <SizeSection node={node} /> : null}
        {has("spacing") ? <SpacingSection /> : null}
        {has("fill") ? <FillSection /> : null}
        {has("border") ? <BorderSection /> : null}
        {has("effects") ? <EffectsSection /> : null}
        {has("position") ? <PositionSection /> : null}
      </div>
    </StyleContext.Provider>
  );
}
