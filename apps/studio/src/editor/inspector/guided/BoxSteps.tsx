/** Colour, shape, space and arrangement: one short step each. */
import type { Operation, StyleKey, StyleProps } from "@rune/document";
import { useRef } from "react";
import { fillImage, gradientPresets } from "../../colour/fills.ts";
import { SortList } from "../../colour/parts.tsx";
import { SliderField } from "../../controls/index.tsx";
import { nodeLabel } from "../../node-meta.tsx";
import { useEditor, useEditorStore } from "../../store-context.tsx";
import { ColorRow, RADIUS_RULES, SIZE_RULES, SPACE_RULES } from "../fields.tsx";
import { type Air, airOf, scaleAir } from "../guided-model.ts";
import { addLayout, type LayoutKind, layoutKind, removeLayout } from "../layout-commands.ts";
import { BorderGuided, EffectsGuided, FillGuided } from "../panels/PaintPanel.tsx";
import { sectionsFor } from "../sections.ts";
import { sameValues } from "../states/state-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { CountField, LengthField } from "../value-fields.tsx";
import { shadowSteps } from "./look-model.ts";
import { Ask, Chips, Custom, Looks, useSend } from "./parts.tsx";
import { RadioGrid } from "./RadioGrid.tsx";

const px = (text: string | undefined) => Number.parseFloat(text ?? "") || 0;
const has = (nodes: ReturnType<typeof useStyleCtx>["nodes"], section: string) =>
  nodes.every((n) => (sectionsFor(n.type) as string[]).includes(section));

/** Letters filled with a gradient of the project's colours. */
function GradientLetters() {
  const ctx = useStyleCtx();
  const now = ctx.resolve("textGradient").value;
  const presets = gradientPresets(ctx.dna).slice(0, 5);
  return (
    <Ask title="Gradient letters">
      <RadioGrid label="Gradient letters" className="gd-swatches">
        {[null, ...presets].map((stops, i) => {
          const gradient = stops && { type: "linear" as const, angle: 90, stops };
          return (
            // biome-ignore lint/a11y/useSemanticElements: a gradient in a single choice
            <button
              key={stops ? JSON.stringify(stops) : "none"}
              type="button"
              role="radio"
              className="gd-swatch"
              aria-label={stops ? `Gradient ${i}` : "One colour"}
              aria-checked={
                !ctx.mixed("textGradient") &&
                (gradient ? sameValues(now, gradient) : !now || now === "none")
              }
              style={
                gradient
                  ? { background: fillImage(ctx.dna, { type: "gradient", gradient }) }
                  : { background: ctx.effective("color") }
              }
              onClick={() =>
                ctx.apply(
                  gradient
                    ? { set: { textGradient: gradient } as StyleProps }
                    : { unset: ["textGradient"] },
                  "Gradient letters",
                  "textGradient",
                )
              }
            />
          );
        })}
      </RadioGrid>
    </Ask>
  );
}

export function ColourStep() {
  const { nodes } = useStyleCtx();
  const words = nodes.every((n) => ["text", "heading", "button", "link"].includes(n.type));
  return (
    <>
      <FillGuided />
      {words ? <ColorRow label="Text colour" prop="color" /> : null}
      {nodes.every((n) => n.type === "text" || n.type === "heading") ? <GradientLetters /> : null}
    </>
  );
}

const BORDER_KEYS = ["borderWidth", "borderStyle", "borderColor"] as const;

export function ShapeStep() {
  const { nodes, dna } = useStyleCtx();
  const ink = Object.keys(dna.color).find((k) => dna.color[k]?.role === "text");
  const soft = Object.keys(dna.color).find((k) => dna.color[k]?.role === "border") ?? ink;
  const line = (width: number, style: string, key: string | undefined) =>
    ({
      borderWidth: width,
      borderStyle: style,
      ...(key && { borderColor: { token: `color.${key}` } }),
    }) as StyleProps;
  const shadows = shadowSteps(dna);
  const named = ["Low", "Middle", "High", "Highest"];
  return (
    <>
      {has(nodes, "border") ? (
        <>
          <BorderGuided />
          <Ask title="Border">
            <Looks
              label="Border"
              keys={BORDER_KEYS}
              group="border"
              answers={[
                { id: "none", label: "None", look: {} },
                { id: "fine", label: "Fine", look: line(1, "solid", soft) },
                { id: "strong", label: "Strong", look: line(3, "solid", ink) },
                { id: "dashed", label: "Dashed", look: line(2, "dashed", ink) },
              ]}
            />
          </Ask>
        </>
      ) : null}
      {has(nodes, "effects") && nodes.every((n) => !["text", "heading"].includes(n.type)) ? (
        <Ask title="Shadow">
          <Looks
            label="Shadow"
            keys={["boxShadow"]}
            group="shadow"
            answers={[
              { id: "none", label: "None", look: {} },
              ...shadows.slice(0, 3).map((boxShadow, i) => ({
                id: String(i),
                label: named[i] ?? "",
                look: { boxShadow },
              })),
            ]}
          />
          <EffectsGuided />
        </Ask>
      ) : null}
      {has(nodes, "border") ? (
        <Custom step="shape">
          <LengthField
            label="Corner radius"
            keys={["borderRadius"]}
            rules={RADIUS_RULES}
            tokens="radius"
          />
          <CountField
            label="Border width"
            prop="borderWidth"
            rules={{ min: 0, max: 64 }}
            fallback="0"
          />
          <ColorRow label="Border colour" prop="borderColor" />
        </Custom>
      ) : null}
    </>
  );
}

const AIR = ["paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "gap"] as const;

function Inside() {
  const ctx = useStyleCtx();
  const start = useRef<{ from: Air; wrote: number } | null>(null);
  const read = Object.fromEntries(AIR.map((k) => [k, px(ctx.effective(k))])) as Air;
  const value = Math.round(airOf(read));
  const holds = layoutKind(ctx.resolve("display").value, "row") !== "none";
  return (
    <SliderField
      label="Space inside"
      value={value}
      min={0}
      max={Math.max(120, value)}
      step={1}
      format={(v) => (v < 8 ? "Tight" : v < 28 ? "Comfortable" : v < 64 ? "Roomy" : "Airy")}
      onChange={(to) => {
        // Dragging scales the spacing it began with, so rounding never adds up.
        if (!start.current || Math.abs(start.current.wrote - value) > 1) {
          start.current = { from: read, wrote: value };
        }
        start.current.wrote = to;
        ctx.apply(
          { set: scaleAir(start.current.from, to, holds) as StyleProps },
          "Space inside",
          "air",
        );
      }}
    />
  );
}

/** One gap for rows and columns alike; gaps set apart from it would hide it. */
function Between() {
  const ctx = useStyleCtx();
  const value = Math.round(px(ctx.effective("gap")));
  return (
    <SliderField
      label="Space between"
      value={value}
      min={0}
      max={Math.max(96, value)}
      step={1}
      format={(v) => (v === 0 ? "None" : `${v} px`)}
      onChange={(gap) =>
        ctx.apply({ set: { gap }, unset: ["rowGap", "columnGap"] }, "Space between", "gap")
      }
    />
  );
}

const WIDTHS = [
  ["natural", "Natural"],
  ["half", "Half"],
  ["full", "Full"],
] as const;
const WIDTH = { natural: undefined, half: "50%", full: "100%" } as const;

export function SpaceStep() {
  const ctx = useStyleCtx();
  const { nodes } = ctx;
  const isRoot = nodes.some((n) => n.type === "root");
  const inside = nodes.every(
    (n) => ["button", "link", "text", "heading"].includes(n.type) || has([n], "layout"),
  );
  const holds = nodes.every(
    (n) =>
      n.children.length > 1 &&
      layoutKind(ctx.resolve("display").value, ctx.resolve("flexDirection").value) !== "none",
  );
  const width = ctx.resolve("width").value;
  return (
    <>
      {inside ? <Inside /> : null}
      {holds ? <Between /> : null}
      {isRoot ? null : (
        <Ask title="How wide?">
          <Chips
            label="Width"
            value={
              ctx.mixed("width") ? null : (WIDTHS.find(([id]) => WIDTH[id] === width)?.[0] ?? null)
            }
            options={WIDTHS}
            onPick={(id) =>
              ctx.apply(
                WIDTH[id] ? { set: { width: WIDTH[id] } } : { unset: ["width"] },
                "Width",
                "width",
              )
            }
          />
        </Ask>
      )}
      <Custom step="space">
        {isRoot ? null : (
          <>
            <LengthField label="Exact width" keys={["width"]} rules={SIZE_RULES} />
            <LengthField label="Exact height" keys={["height"]} rules={SIZE_RULES} />
          </>
        )}
        {inside ? (
          <>
            <LengthField
              label="Above and below"
              keys={["paddingTop", "paddingBottom"]}
              rules={SPACE_RULES}
              tokens="space"
            />
            <LengthField
              label="Left and right"
              keys={["paddingLeft", "paddingRight"]}
              rules={SPACE_RULES}
              tokens="space"
            />
          </>
        ) : null}
      </Custom>
    </>
  );
}

const KINDS: readonly (readonly [LayoutKind, string])[] = [
  ["row", "Row"],
  ["column", "Column"],
  ["grid", "Grid"],
  ["none", "Free"],
];
const PLACES = [
  ["flex-start", "Start"],
  ["center", "Middle"],
  ["flex-end", "End"],
  ["stretch", "Fill"],
] as const;

export function ArrangementStep() {
  const ctx = useStyleCtx();
  const store = useEditorStore();
  const doc = useEditor((s) => s.doc);
  const send = useSend();
  const { node, nodes } = ctx;
  const mixed = ctx.mixed("display") || ctx.mixed("flexDirection");
  const kind = layoutKind(ctx.resolve("display").value, ctx.resolve("flexDirection").value);
  const children = node.children.flatMap((id) => doc.nodes[id] ?? []);
  const side: StyleKey = kind === "row" ? "marginLeft" : "marginTop";
  const overlap = Math.max(0, -px(String(children[1]?.style[ctx.target]?.[side] ?? 0)));
  const arrange = (to: LayoutKind) => {
    if (to === "none") removeLayout(store, node);
    else if (kind === "none") for (const n of nodes) addLayout(store, n, to);
    else
      ctx.apply(
        to === "grid"
          ? {
              set: {
                display: "grid",
                ...(!ctx.resolve("gridTemplateColumns").value && { gridColumns: 2 }),
              },
            }
          : { set: { display: "flex", flexDirection: to } },
        "Arrangement",
        "arrangement",
      );
  };
  return (
    <>
      <Chips
        label="Arrangement"
        value={mixed ? null : kind}
        // Several at once would each be an undo step of their own.
        options={nodes.length > 1 ? KINDS.slice(0, 3) : KINDS}
        onPick={arrange}
      />
      {kind === "none" ? null : (
        <>
          <Between />
          <Ask title={kind === "row" ? "Up and down" : "From side to side"}>
            <Chips
              label="Alignment"
              value={
                ctx.mixed("alignItems")
                  ? null
                  : ((ctx.resolve("alignItems").value as "center" | undefined) ?? "stretch")
              }
              options={PLACES}
              onPick={(alignItems) => ctx.apply({ set: { alignItems } }, "Alignment", "alignItems")}
            />
          </Ask>
        </>
      )}
      {kind === "grid" ? (
        <SliderField
          label="Columns"
          value={Number(ctx.effective("gridColumns")) || 2}
          min={1}
          max={8}
          step={1}
          format={String}
          onChange={(gridColumns) =>
            ctx.apply(
              { set: { gridColumns }, unset: ["gridTemplateColumns"] },
              "Columns",
              "columns",
            )
          }
        />
      ) : null}
      {(kind === "row" || kind === "column") && nodes.length === 1 && children.length > 1 ? (
        <SliderField
          label="Overlap"
          value={overlap}
          min={0}
          max={Math.max(80, overlap)}
          step={1}
          format={(v) => (v === 0 ? "None" : `${v} px`)}
          onChange={(v) =>
            send(
              children.slice(1).map(
                (c): Operation => ({
                  type: "node.updateStyle",
                  params: {
                    nodeId: c.id,
                    target: ctx.target,
                    ...(v > 0 ? { set: { [side]: -v } } : { unset: [side] }),
                  },
                }),
              ),
              "Overlap",
              `overlap:${node.id}:${ctx.target}`,
            )
          }
        />
      ) : null}
      {nodes.length === 1 && children.length > 1 && children.length <= 24 ? (
        <Ask title="Order">
          <SortList
            label="Order"
            names={children.map((c) => nodeLabel(c, "guided"))}
            onMove={(from, to) =>
              send(
                [
                  {
                    type: "node.move",
                    params: { nodeId: children[from]!.id, parentId: node.id, index: to },
                  },
                ],
                "Order",
                `order:${node.id}`,
              )
            }
          >
            {(i) => <span className="gd-order">{nodeLabel(children[i]!, "guided")}</span>}
          </SortList>
        </Ask>
      ) : null}
      <Custom step="arrangement">
        <LengthField
          label="Exact space between"
          keys={["gap"]}
          rules={SPACE_RULES}
          tokens="space"
        />
      </Custom>
    </>
  );
}
