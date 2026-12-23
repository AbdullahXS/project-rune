/** How an element arranges what is in it, the space it keeps, and how it sits in its parent. */
import { ALIGN_CONTENT_VALUES, type StyleKey, StylePropsSchema } from "@rune/document";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowRight,
  Ellipsis,
  LayoutGrid,
  Move,
  Pin,
  Scissors,
  Space,
  StretchHorizontal,
  StretchVertical,
  WholeWord,
  WrapText,
} from "lucide-react";
import { useState } from "react";
import { getBridge } from "../../bridge.ts";
import {
  IconChoice,
  IconToggle,
  NumberField,
  PanelSection,
  PopoverButton,
  Row,
} from "../../controls/index.tsx";
import { isFree } from "../../selection.ts";
import { useEditor, useEditorStore } from "../../store-context.tsx";
import { SizingChoice } from "../AutoLayout.tsx";
import { setPlacement } from "../arrange.ts";

import { SIZE_RULES, SPACE_RULES } from "../fields.tsx";
import { addLayout, type LayoutKind, layoutKind, removeLayout } from "../layout-commands.ts";
import { sectionsFor } from "../sections.ts";
import { type StyleCtx, useStyleCtx } from "../style-context.tsx";
import { mergedStyle } from "../style-target.ts";
import { common, useBoxes } from "../use-boxes.ts";
import { CountField, KeywordField, keyword, LengthField, PickField } from "../value-fields.tsx";
import { AlignGrid, BoxModel } from "./BoxModel.tsx";
import { FocalPointRows, TransformRows } from "./ObjectFields.tsx";
import { TrackEditor } from "./TrackEditor.tsx";

const AUTO_RULES = { ...SIZE_RULES, allowAuto: true };
const OFFSET_RULES = { ...AUTO_RULES, allowNegative: true };

export function LayoutPanel() {
  const ctx = useStyleCtx();
  const { nodes } = ctx;
  const parent = useParentLayout(ctx);
  const container = nodes.every((n) => n.type !== "root" && sectionsFor(n.type).includes("layout"));
  const holds = nodes.every((n) => n.type === "section" || n.type === "frame" || n.type === "root");
  const free = nodes.every((n) => isFree(n));
  const isRoot = nodes.some((n) => n.type === "root");
  const kind = layoutKind(ctx.resolve("display").value, ctx.resolve("flexDirection").value);
  const image = nodes.every((n) => n.type === "image");
  return (
    <PanelSection id="layout" title="Layout" actions={<More container={container} />}>
      {holds ? <Direction kind={kind} /> : null}
      <BoxModel margin={!free && !isRoot}>
        {holds && kind !== "none" ? <AlignGrid kind={kind} /> : <Size />}
      </BoxModel>
      {holds && kind !== "none" ? <Gaps kind={kind} /> : null}
      {holds && kind === "grid" ? (
        <>
          <TrackEditor axis="columns" />
          <TrackEditor axis="rows" />
        </>
      ) : null}
      {isRoot ? null : (
        <div className="lo-pair">
          <Row label="Width">
            <SizingChoice axis="width" main={parent === "row"} />
          </Row>
          <Row label="Height">
            <SizingChoice axis="height" main={parent === "column"} />
          </Row>
        </div>
      )}
      {image ? <Fit /> : null}
      {isRoot || free || parent === "none" ? null : <InParent parent={parent} />}
      {isRoot ? null : <Place />}
    </PanelSection>
  );
}

/** How the parent of what is selected lays it out. */
export function useParentLayout(ctx: StyleCtx): LayoutKind {
  const doc = useEditor((s) => s.doc);
  const parent = doc.nodes[ctx.node.parentId ?? ""];
  if (!parent) return "none";
  const style = mergedStyle(parent.style, ctx.viewport);
  return layoutKind(style.display, style.flexDirection);
}

function Direction({ kind }: { kind: LayoutKind }) {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const wrap = ctx.resolve("flexWrap").value === "wrap";
  const choose = (next: LayoutKind) => {
    if (next === kind) return;
    for (const node of ctx.nodes) {
      if (next === "none") removeLayout(store, node);
      else addLayout(store, node, next);
    }
  };
  const mixed = ctx.mixed("display") || ctx.mixed("flexDirection");
  return (
    <div className="lo-mode">
      <IconChoice<LayoutKind>
        label="Auto layout"
        value={mixed ? null : kind}
        onChange={choose}
        options={[
          { id: "none", label: "Free placement", icon: Move },
          { id: "row", label: "Horizontal", icon: ArrowRight },
          { id: "column", label: "Vertical", icon: ArrowDown },
          { id: "grid", label: "Grid", icon: LayoutGrid },
        ]}
      />
      {kind === "row" || kind === "column" ? (
        <IconToggle
          label="Wrap onto new lines"
          icon={WrapText}
          isOn={wrap}
          onChange={(on) =>
            ctx.apply({ set: { flexWrap: on ? "wrap" : "nowrap" } }, "Wrap", "flexWrap")
          }
        />
      ) : null}
    </div>
  );
}

function Gaps({ kind }: { kind: LayoutKind }) {
  const ctx = useStyleCtx();
  const between = ctx.resolve("justifyContent").value === "space-between";
  const align = ctx.resolve("alignItems").value;
  const wraps = kind === "grid" || ctx.resolve("flexWrap").value === "wrap";
  const split =
    ctx.resolve("rowGap").value !== undefined || ctx.resolve("columnGap").value !== undefined;
  return (
    <div className="lo-gaps">
      {wraps && split ? (
        <>
          <LengthField
            label="Row gap"
            prefix="↕"
            keys={["rowGap"]}
            rules={SPACE_RULES}
            tokens="space"
          />
          <LengthField
            label="Column gap"
            prefix="↔"
            keys={["columnGap"]}
            rules={SPACE_RULES}
            tokens="space"
          />
        </>
      ) : (
        <LengthField label="Gap" icon={Space} keys={["gap"]} rules={SPACE_RULES} tokens="space" />
      )}
      {kind === "grid" ? null : (
        <IconToggle
          label="Space between"
          icon={kind === "column" ? ArrowDownUp : WholeWord}
          isOn={between}
          onChange={(on) =>
            ctx.apply(
              { set: { justifyContent: on ? "space-between" : "flex-start" } },
              "Space between",
              "justifyContent",
            )
          }
        />
      )}
      <IconToggle
        label="Stretch to the same size"
        icon={kind === "column" ? StretchVertical : StretchHorizontal}
        isOn={align === undefined || align === "stretch"}
        onChange={(on) =>
          ctx.apply({ set: { alignItems: on ? "stretch" : "flex-start" } }, "Stretch", "alignItems")
        }
      />
    </div>
  );
}

/** What the box measures, where there is nothing to align. */
function Size() {
  const { nodes } = useStyleCtx();
  const boxes = useBoxes(nodes.map((n) => n.id));
  const [w, h] = [common(boxes, "width"), common(boxes, "height")];
  const whole = (v: string | undefined) => (v && v !== "Mixed" ? String(Math.round(Number(v))) : v);
  return (
    <span className="bm-size">
      {w === undefined
        ? ""
        : w === "Mixed" || h === "Mixed"
          ? "Mixed"
          : `${whole(w)} × ${whole(h)}`}
    </span>
  );
}

const SELF = [
  { id: "auto", label: "As parent" },
  { id: "flex-start", label: "Start" },
  { id: "center", label: "Centre" },
  { id: "flex-end", label: "End" },
  { id: "stretch", label: "Stretch" },
] as const;

const ACROSS = [
  { id: "auto", label: "As parent" },
  { id: "start", label: "Start" },
  { id: "center", label: "Centre" },
  { id: "end", label: "End" },
  { id: "stretch", label: "Stretch" },
] as const;

/** What this one element does differently from its neighbours. */
function InParent({ parent }: { parent: LayoutKind }) {
  const whole = { min: 1, max: 24, int: true };
  return (
    <Row label="In parent">
      {parent === "grid" ? (
        <KeywordField label="Across in parent" prop="justifySelf" options={ACROSS} />
      ) : null}
      <KeywordField label="Align in parent" prop="alignSelf" options={SELF} />
      {parent === "grid" ? (
        <>
          <CountField
            label="Column span"
            prop="gridColumnSpan"
            prefix="↔"
            rules={whole}
            fallback="1"
          />
          <CountField label="Row span" prop="gridRowSpan" prefix="↕" rules={whole} fallback="1" />
        </>
      ) : (
        <CountField
          label="Order"
          prop="order"
          prefix="#"
          rules={{ min: -99, max: 99, int: true }}
          presets={[
            { id: "first", label: "First", value: -1 },
            { id: "last", label: "Last", value: 1 },
          ]}
        />
      )}
    </Row>
  );
}

function Place() {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const position = keyword(ctx, "position");
  const overflow = keyword(ctx, "overflow");
  const clips = overflow === "hidden" || overflow === "clip";
  return (
    <>
      <div className="lo-mode">
        <IconChoice<"flow" | "free" | "sticky">
          label="Position"
          value={
            position === undefined
              ? null
              : position === "absolute"
                ? "free"
                : position === "sticky"
                  ? "sticky"
                  : "flow"
          }
          onChange={(place) => setPlacement(store, place)}
          options={[
            { id: "flow", label: "In the layout", icon: WrapText },
            { id: "free", label: "Free", icon: Move },
            { id: "sticky", label: "Stays in view", icon: Pin },
          ]}
        />
        <IconToggle
          label="Clip content"
          icon={Scissors}
          isOn={clips}
          onChange={(on) =>
            ctx.apply({ set: { overflow: on ? "hidden" : "visible" } }, "Clip content", "overflow")
          }
        />
      </div>
      {position === "sticky" ? (
        <Row>
          <LengthField label="Distance from top" prefix="T" keys={["top"]} rules={OFFSET_RULES} />
          <LengthField
            label="Distance from bottom"
            prefix="B"
            keys={["bottom"]}
            rules={OFFSET_RULES}
          />
        </Row>
      ) : null}
    </>
  );
}

const FIT = [
  { id: "cover", label: "Cover" },
  { id: "contain", label: "Contain" },
  { id: "fill", label: "Stretch" },
  { id: "none", label: "Original size" },
] as const;

function Fit() {
  return (
    <>
      <Row label="Image fit">
        <KeywordField label="Image fit" prop="objectFit" options={FIT} />
      </Row>
      <FocalPointRows />
    </>
  );
}

const DISPLAY = [
  { id: "block", label: "Block" },
  { id: "flex", label: "Flex" },
  { id: "grid", label: "Grid" },
  { id: "inline", label: "Inline" },
  { id: "inline-block", label: "Inline block" },
  { id: "inline-flex", label: "Inline flex" },
  { id: "none", label: "None" },
] as const;
const OVERFLOW = [
  { id: "visible", label: "Visible" },
  { id: "hidden", label: "Clipped" },
  { id: "auto", label: "Scrolls" },
  { id: "clip", label: "Cut" },
] as const;
const words = <T extends string>(values: readonly T[]) =>
  values.map((id) => ({
    id,
    label: (id[0]!.toUpperCase() + id.slice(1)).replace("Flex-", "").replaceAll("-", " "),
  }));
const DIRECTIONS = [
  { id: "row", label: "Left to right" },
  { id: "row-reverse", label: "Right to left" },
  { id: "column", label: "Top to bottom" },
  { id: "column-reverse", label: "Bottom to top" },
] as const;
const JUSTIFY = words([
  "flex-start",
  "center",
  "flex-end",
  "space-between",
  "space-around",
  "space-evenly",
]);
const ITEMS = words(["stretch", "flex-start", "center", "flex-end", "baseline"]);

const ASPECT_RE = /^(\d{1,4})\s*[/:]\s*(\d{1,4})$/;
export function parseAspect(text: string) {
  const t = text.trim().toLowerCase();
  const m = ASPECT_RE.exec(t);
  const value = t === "auto" ? "auto" : m ? `${m[1]}/${m[2]}` : "";
  const ok = StylePropsSchema.shape.aspectRatio.safeParse(value).success;
  return ok
    ? ({ ok: true, value } as const)
    : ({ ok: false, error: "Use a ratio such as 16/9, or auto." } as const);
}

/** Everything few designs need, one press away. */
function More({ container }: { container: boolean }) {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const kind = layoutKind(ctx.resolve("display").value, ctx.resolve("flexDirection").value);
  const flex = kind === "row" || kind === "column";
  const placed = ["absolute", "sticky", "relative"].includes(keyword(ctx, "position") ?? "");
  const [error, setError] = useState<string | null>(null);
  const ratio = ctx.resolve("aspectRatio");
  const splitGap = () => {
    const css = getBridge(store)?.style(ctx.node.id);
    const px = (name: string) => Number.parseFloat(css?.getPropertyValue(name) ?? "") || 0;
    ctx.apply({ set: { rowGap: px("row-gap"), columnGap: px("column-gap") } }, "Gap", "gap");
  };
  const side = (label: string, prefix: string, key: StyleKey) => (
    <LengthField label={label} prefix={prefix} keys={[key]} rules={OFFSET_RULES} />
  );
  return (
    <PopoverButton
      label="More layout settings"
      className="ct-icon"
      button={<Ellipsis size={16} strokeWidth={1.5} aria-hidden />}
    >
      <Row label="Least and most">
        <LengthField label="Min width" prefix="W ≥" keys={["minWidth"]} rules={AUTO_RULES} />
        <LengthField label="Max width" prefix="W ≤" keys={["maxWidth"]} rules={SIZE_RULES} />
      </Row>
      <Row>
        <LengthField label="Min height" prefix="H ≥" keys={["minHeight"]} rules={AUTO_RULES} />
        <LengthField label="Max height" prefix="H ≤" keys={["maxHeight"]} rules={SIZE_RULES} />
      </Row>
      <Row label="Proportions">
        <NumberField<string>
          label="Aspect ratio"
          value={ratio.state === "set" ? (ratio.value as string) : undefined}
          effective={ctx.effective("aspectRatio") ?? "auto"}
          error={error}
          toText={(v) => v}
          parse={parseAspect}
          presets={["1/1", "4/3", "3/2", "16/9", "4/5", "9/16"].map((v) => ({
            id: v,
            label: v.replace("/", ":"),
            value: v,
          }))}
          onReset={() => setError(ctx.apply({ unset: ["aspectRatio"] }, "Reset", "aspectRatio"))}
          onCommit={(v) =>
            setError(
              ctx.apply(
                v === undefined ? { unset: ["aspectRatio"] } : { set: { aspectRatio: v } },
                "Aspect ratio",
                "aspectRatio",
              ),
            )
          }
        />
      </Row>
      <Row label="Content outside the edges">
        <KeywordField label="Overflow" prop="overflow" options={OVERFLOW} />
      </Row>
      {container ? (
        <Row label="Display">
          <KeywordField label="Display" prop="display" options={DISPLAY} />
        </Row>
      ) : null}
      {flex ? (
        <>
          <Row label="Direction">
            <KeywordField label="Direction" prop="flexDirection" options={DIRECTIONS} />
          </Row>
          <Row label="Along and across">
            <KeywordField label="Justify" prop="justifyContent" options={JUSTIFY} />
            <KeywordField label="Align" prop="alignItems" options={ITEMS} />
          </Row>
        </>
      ) : null}
      {flex || kind === "grid" ? (
        <>
          <Row label="Lines">
            <KeywordField
              label="Align content"
              prop="alignContent"
              options={words(ALIGN_CONTENT_VALUES)}
            />
          </Row>
          <Row label="Gap">
            <PickField<"one" | "two">
              label="Gap directions"
              value={ctx.resolve("rowGap").value === undefined ? "one" : "two"}
              options={[
                { id: "one", label: "Same both ways" },
                { id: "two", label: "Rows and columns" },
              ]}
              onChange={(v) =>
                v === "two"
                  ? splitGap()
                  : ctx.apply({ unset: ["rowGap", "columnGap"] }, "Gap", "gap")
              }
            />
          </Row>
        </>
      ) : null}
      <Row label="Share of free space">
        <CountField label="Grow" prop="flexGrow" prefix="+" rules={{ min: 0, max: 100 }} />
        <CountField label="Shrink" prop="flexShrink" prefix="−" rules={{ min: 0, max: 100 }} />
      </Row>
      {placed ? (
        <>
          <Row label="Distance from the edges">
            {side("Top", "T", "top")}
            {side("Right", "R", "right")}
          </Row>
          <Row>
            {side("Bottom", "B", "bottom")}
            {side("Left", "L", "left")}
          </Row>
        </>
      ) : null}
      <Row label="Stacking">
        <CountField
          label="Z-index"
          prop="zIndex"
          prefix="Z"
          rules={{ min: -100, max: 1000, int: true }}
          fallback="auto"
        />
      </Row>
      <TransformRows />
    </PopoverButton>
  );
}
