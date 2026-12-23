/** How an element arranges its children, its size, space and place. */
import { type RuneNode, type StyleKey, type StyleProps, StylePropsSchema } from "@rune/document";
import { Link2, Unlink2 } from "lucide-react";
import { useState } from "react";
import { PanelSection } from "../../controls/index.tsx";
import { AutoLayout, SizingRow } from "../AutoLayout.tsx";
import { DraftInput } from "../DraftInput.tsx";
import { FlowAlignRows, FocalPointRows, TransformRows } from "../extra-rows.tsx";
import {
  EnumRow,
  LengthInput,
  LengthRow,
  NumberRow,
  opts,
  PropRow,
  RareRows,
  SIZE_RULES,
  SPACE_RULES,
} from "../fields.tsx";
import { useStyleCtx } from "../style-context.tsx";
import type { LengthRules, LengthValue } from "../units.ts";
import { Choices, one } from "./choices.tsx";

const DISPLAY = opts(["block", "flex", "grid", "inline", "inline-block", "inline-flex", "none"]);

export function LayoutPanel() {
  const ctx = useStyleCtx();
  const display = ctx.resolve("display").value;
  const isFlex = display === "flex" || display === "inline-flex";
  const advanced = ctx.mode === "advanced";
  return (
    <PanelSection id="layout" title="Layout">
      <AutoLayout />
      <EnumRow label="Display" prop="display" options={DISPLAY} />
      {display === "grid" ? (
        <NumberRow label="Columns" prop="gridColumns" rules={{ min: 1, max: 24, int: true }} />
      ) : null}
      {isFlex || display === "grid" ? (
        <LengthRow label="Gap" prop="gap" rules={SPACE_RULES} tokenGroup="space" />
      ) : null}
      <RareRows id="layout">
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
      </RareRows>
    </PanelSection>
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

export function SizePanel({ node }: { node: RuneNode }) {
  const ctx = useStyleCtx();
  const r = ctx.resolve("aspectRatio");
  return (
    <PanelSection id="size" title="Size">
      <SizingRow axis="width" />
      <SizingRow axis="height" />
      <LengthRow label="Width" prop="width" rules={AUTO_RULES} />
      <LengthRow label="Height" prop="height" rules={AUTO_RULES} />
      <RareRows id="size">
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
      </RareRows>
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
    </PanelSection>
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

export function SpacingPanel() {
  return (
    <PanelSection id="spacing" title="Spacing">
      <SpacingBox kind="padding" />
      <SpacingBox kind="margin" />
    </PanelSection>
  );
}

export function PositionPanel() {
  const ctx = useStyleCtx();
  const pos = ctx.resolve("position").value;
  const offsets = pos !== undefined && pos !== "static";
  const off: LengthRules = { ...AUTO_RULES, allowNegative: true };
  return (
    <PanelSection id="position" title="Position" startOpen={false}>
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
      <RareRows id="position">
        <TransformRows />
      </RareRows>
    </PanelSection>
  );
}

const PADDING: StyleKey[] = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft"];
const padding = (label: string, px: number | undefined) => ({
  id: label,
  label,
  set: Object.fromEntries(PADDING.map((k) => [k, px])),
});

export function SpacingGuided() {
  return (
    <Choices
      label="Space inside"
      keys={PADDING}
      choices={[padding("Auto", undefined), padding("S", 8), padding("M", 24), padding("L", 64)]}
    />
  );
}

export function SizeGuided() {
  return (
    <Choices
      label="Width"
      keys={["width"]}
      choices={one("width", [
        ["Auto", undefined],
        ["Half", "50%"],
        ["Full", "100%"],
      ])}
    />
  );
}
