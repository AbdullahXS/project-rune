/** Exact type: dense, two columns, everything a professional expects. Rare settings behind "…". */
import type { StyleProps } from "@rune/document";
import {
  ALargeSmall,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Brush,
  CaseLower,
  CaseSensitive,
  CaseUpper,
  ChevronDown,
  Ellipsis,
  Italic,
  List,
  ListOrdered,
  type LucideIcon,
  Minus,
  MoveHorizontal,
  MoveVertical,
  Plus,
  Square,
  Strikethrough,
  Underline,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button as RacButton } from "react-aria-components";
import { Menu, MenuItem } from "../../ui/primitives.tsx";
import { ColourField } from "../colour/ColourField.tsx";
import { gradientPresets } from "../colour/fills.ts";
import {
  IconAction,
  IconChoice,
  IconToggle,
  NumberField,
  PanelSection,
  PopoverButton,
  Row,
} from "../controls/index.tsx";
import { TextFlowRows } from "../inspector/extra-rows.tsx";
import { ColorRow } from "../inspector/fields.tsx";
import { GradientEditor } from "../inspector/GradientEditor.tsx";
import { parseNumber, stepNumber } from "../inspector/units.ts";
import { useEditorStore } from "../store-context.tsx";
import { type Fit, fitOf, listOf, setFit, setList } from "./blocks.ts";
import { FontButton } from "./FontBrowser.tsx";
import { weightName, weightOps, weightsOf } from "./fonts.ts";
import { startMatch, stopMatch, useMatching } from "./match.ts";
import { ReadLine } from "./ReadLine.tsx";
import { StyleButton } from "./Styles.tsx";
import { fontKeyOf, isWords, type TypeCtx, TypeScope } from "./use-type.ts";
import { chosen, one, PropNumber } from "./values.tsx";
import "./text.css";

export const LINE_HEIGHTS = [
  { id: "1", label: "Solid", hint: "1", value: 1 },
  { id: "1.2", label: "Tight", hint: "1.2", value: 1.2 },
  { id: "1.35", label: "Snug", hint: "1.35", value: 1.35 },
  { id: "1.5", label: "Normal", hint: "1.5", value: 1.5 },
  { id: "1.75", label: "Loose", hint: "1.75", value: 1.75 },
];
export const SPACINGS = [
  { id: "-4", label: "Tighter", hint: "−4", value: -0.04 },
  { id: "-2", label: "Tight", hint: "−2", value: -0.02 },
  { id: "0", label: "Normal", hint: "0", value: 0 },
  { id: "3", label: "Wide", hint: "3", value: 0.03 },
  { id: "8", label: "Wider", hint: "8", value: 0.08 },
];
const SIZES = [12, 14, 16, 18, 20, 24, 32, 40, 48, 64, 80, 96, 128];

/** Two lines of different length with the space between them, and letters set apart. */
const icon = (paths: ReactNode) =>
  (({ size = 14 }: { size?: number }) => (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths}
    </svg>
  )) as unknown as LucideIcon;
const LineHeightIcon = icon(<path d="M4 3h16M4 21h16M8.5 16.5 12 7.5l3.5 9M9.7 13.5h4.6" />);
const SpacingIcon = icon(<path d="M3 4v16M21 4v16M8 16.5l4-9.5 4 9.5M9.4 13.2h5.2" />);
const ParagraphIcon = icon(<path d="M4 4h16M4 8h10M4 16h16M4 20h10M18 11l0 2" />);
const ColumnsIcon = icon(<path d="M4 5h6M4 10h6M4 15h6M4 20h6M14 5h6M14 10h6M14 15h6M14 20h4" />);
const ClampIcon = icon(<path d="M4 5h16M4 10h16M4 15h7M15 15h.01M18 15h.01M21 15h.01" />);

export const ALIGNS = [
  { id: "left", label: "Left", icon: AlignLeft },
  { id: "center", label: "Centre", icon: AlignCenter },
  { id: "right", label: "Right", icon: AlignRight },
  { id: "justify", label: "Justify", icon: AlignJustify },
] as const;
const VERTICAL = [
  { id: "flex-start", label: "Top", icon: AlignVerticalJustifyStart },
  { id: "center", label: "Middle", icon: AlignVerticalJustifyCenter },
  { id: "flex-end", label: "Bottom", icon: AlignVerticalJustifyEnd },
] as const;
const CASES = [
  { id: "none", label: "As typed", icon: Minus },
  { id: "uppercase", label: "Capitals", icon: CaseUpper },
  { id: "lowercase", label: "Lower case", icon: CaseLower },
  { id: "capitalize", label: "Title case", icon: CaseSensitive },
  { id: "small", label: "Small capitals", icon: ALargeSmall },
] as const;
const FITS: { id: Fit; label: string; icon: LucideIcon }[] = [
  { id: "width", label: "Auto width", icon: MoveHorizontal },
  { id: "height", label: "Auto height", icon: MoveVertical },
  { id: "fixed", label: "Fixed size", icon: Square },
];

const Cell = ({ grow, children }: { grow: number; children: ReactNode }) => (
  <div style={{ flexGrow: grow }}>{children}</div>
);

export function MatchAction({ ctx }: { ctx: TypeCtx }) {
  const store = useEditorStore();
  const on = useMatching();
  return (
    <span data-match="">
      <IconToggle
        label="Match another text"
        icon={Brush}
        isOn={on}
        onChange={(next) =>
          next
            ? startMatch(
                store,
                ctx.nodes.map((n) => n.id),
              )
            : stopMatch()
        }
      />
    </span>
  );
}

export function WeightMenu({ ctx }: { ctx: TypeCtx }) {
  const font = fontKeyOf(ctx);
  const weights = weightsOf(ctx.dna.font[font ?? ""]);
  const now = Number(ctx.effective("fontWeight"));
  const shown =
    ctx.mixed("fontWeight") || ctx.effective("fontWeight") === "Mixed"
      ? "Mixed"
      : now
        ? weightName(now)
        : "";
  return (
    <Menu
      trigger={
        <RacButton className="ct-open tx-weight" aria-label={`Weight: ${shown}`}>
          <span>{shown}</span>
          <ChevronDown size={12} aria-hidden />
        </RacButton>
      }
    >
      {weights.map((w) => (
        <MenuItem
          key={w}
          id={String(w)}
          hint={String(w)}
          onAction={() =>
            ctx.applyWith(weightOps(ctx.dna, font, w), one("fontWeight", w), "Weight", "fontWeight")
          }
        >
          {weightName(w)}
        </MenuItem>
      ))}
    </Menu>
  );
}

export function SizeNumber({ ctx, label = "Size" }: { ctx: TypeCtx; label?: string }) {
  const own = Object.values(ctx.dna.text).map((t) => t.size);
  const sizes = [...new Set([...own, ...SIZES])].sort((a, b) => a - b);
  return (
    <PropNumber
      ctx={ctx}
      prop="fontSize"
      label={label}
      rules={{ min: 6, max: 400 }}
      unit="px"
      presets={sizes.map((s) => ({ id: String(s), label: String(s), value: s }))}
    />
  );
}

function Lines({ ctx }: { ctx: TypeCtx }) {
  const line = chosen(ctx, "textDecoration");
  const set = (value: "underline" | "line-through", on: boolean, label: string) =>
    ctx.apply(one("textDecoration", on ? value : "none"), label, "textDecoration");
  return (
    <div className="ct-icons">
      <IconToggle
        label="Italic"
        hint="Ctrl+I"
        icon={Italic}
        isOn={chosen(ctx, "fontStyle") === "italic"}
        onChange={(on) => ctx.apply(one("fontStyle", on ? "italic" : "normal"), "Italic", "italic")}
      />
      <IconToggle
        label="Underline"
        hint="Ctrl+U"
        icon={Underline}
        isOn={line === "underline"}
        onChange={(on) => set("underline", on, "Underline")}
      />
      <IconToggle
        label="Strikethrough"
        hint="Ctrl+Shift+X"
        icon={Strikethrough}
        isOn={line === "line-through"}
        onChange={(on) => set("line-through", on, "Strikethrough")}
      />
    </div>
  );
}

function Case({ ctx }: { ctx: TypeCtx }) {
  const caps = ctx.resolve("fontCaps").value;
  const value =
    caps && caps !== "normal"
      ? "small"
      : chosen<(typeof CASES)[number]["id"]>(ctx, "textTransform");
  return (
    <IconChoice
      label="Case"
      value={ctx.mixed("fontCaps") ? null : value}
      options={CASES}
      onChange={(id) => {
        const small = id === "small";
        const set: StyleProps = {
          textTransform: small ? "none" : id,
          ...(small ? { fontCaps: "small-caps" } : caps !== undefined && { fontCaps: "normal" }),
        };
        ctx.apply({ set }, "Case", "case");
      }}
    />
  );
}

export function ListToggles({ ctx }: { ctx: TypeCtx }) {
  const store = useEditorStore();
  const kinds = new Set(ctx.nodes.map(listOf));
  const now = kinds.size === 1 ? [...kinds][0] : null;
  const toggle = (kind: "bullet" | "number") => (on: boolean) =>
    setList(store, ctx.nodes, on ? kind : "none");
  return (
    <div className="ct-icons">
      <IconToggle
        label="Bulleted list"
        icon={List}
        isOn={now === "bullet"}
        onChange={toggle("bullet")}
      />
      <IconToggle
        label="Numbered list"
        icon={ListOrdered}
        isOn={now === "number"}
        onChange={toggle("number")}
      />
    </div>
  );
}

// ── rare settings ─────────────────────────────────────────────────────────────

type Features = NonNullable<StyleProps["fontFeatures"]>;
const FEATURES = [
  ["ligatures", "Ligatures", "fi"],
  ["rareLigatures", "Rare ligatures", "st"],
  ["tabular", "Even figures", "11"],
  ["oldstyle", "Old-style figures", "39"],
  ["fractions", "Fractions", "1/2"],
  ["slashedZero", "Slashed zero", "0"],
] as const;

function FeatureChips({ ctx }: { ctx: TypeCtx }) {
  const now = (ctx.resolve("fontFeatures").value ?? {}) as Features;
  const font = ctx.dna.font[fontKeyOf(ctx) ?? ""];
  const write = (next: Features) => {
    const kept = Object.fromEntries(
      Object.entries(next).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)),
    );
    ctx.apply(
      Object.keys(kept).length > 0 ? one("fontFeatures", kept) : { unset: ["fontFeatures"] },
      "Font features",
      "fontFeatures",
    );
  };
  const sets = now.sets ?? [];
  return (
    <>
      <fieldset className="tx-features" aria-label="Font features">
        {FEATURES.map(([key, label, sample]) => {
          const on = now[key] ?? key === "ligatures";
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const { [key]: _, ...rest } = now;
                // Ligatures are on by themselves; everything else is off.
                write(on === (key === "ligatures") ? { ...rest, [key]: !on } : rest);
              }}
            >
              <span style={font && { fontFamily: `"${font.family}"` }} aria-hidden>
                {sample}
              </span>
              {label}
            </button>
          );
        })}
      </fieldset>
      <Row label="Stylistic sets">
        <div className="tx-sets">
          {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`Set ${n}`}
              aria-pressed={sets.includes(n)}
              onClick={() =>
                write({
                  ...now,
                  sets: sets.includes(n)
                    ? sets.filter((s) => s !== n)
                    : [...sets, n].sort((a, b) => a - b),
                })
              }
            >
              {n}
            </button>
          ))}
        </div>
      </Row>
    </>
  );
}

function Outline({ ctx }: { ctx: TypeCtx }) {
  const now = ctx.resolve("textStroke").value as StyleProps["textStroke"];
  const write = (next: NonNullable<StyleProps["textStroke"]>) =>
    ctx.apply(one("textStroke", next), "Outline", "textStroke");
  const color = now?.color ?? "#000000";
  const rules = { min: 0, max: 20 };
  return (
    <Row label="Outline">
      <NumberField<number>
        label="Outline width"
        value={now?.width}
        effective={ctx.mixed("textStroke") ? "Mixed" : "0"}
        unit="px"
        inputMode="decimal"
        toText={String}
        parse={(t) => parseNumber(t, rules)}
        step={(t, d, s) => stepNumber(t || "0", d, s, 0.5, rules)}
        onCommit={(width) => {
          if (width) write({ width, color });
          else ctx.apply({ unset: ["textStroke"] }, "Outline", "textStroke");
        }}
      />
      <ColourField
        label="Outline colour"
        value={now?.color}
        effective={now ? undefined : "transparent"}
        none={false}
        onPick={(c) => write({ width: now?.width || 1, color: c })}
        onError={() => {}}
      />
    </Row>
  );
}

type LetterGradient = Exclude<NonNullable<StyleProps["textGradient"]>, "none">;

function GradientLetters({ ctx }: { ctx: TypeCtx }) {
  const [stop, setStop] = useState(0);
  const r = ctx.resolve("textGradient").value as StyleProps["textGradient"];
  const now = r && r !== "none" ? r : undefined;
  const write = (next: LetterGradient) =>
    ctx.apply(one("textGradient", next), "Gradient letters", "textGradient");
  const clear = () =>
    ctx.apply(
      ctx.target === "base" ? { unset: ["textGradient"] } : one("textGradient", "none"),
      "Gradient letters",
      "textGradient",
    );
  return (
    <div className="ct-row">
      <div className="tx-caption">
        <span className="ct-caption">Gradient letters</span>
        {now ? (
          <IconAction label="Remove gradient" icon={Minus} onPress={clear} />
        ) : (
          <IconAction
            label="Add gradient"
            icon={Plus}
            onPress={() => {
              const stops = gradientPresets(ctx.dna)[0];
              if (stops) write({ type: "linear", angle: 90, stops });
            }}
          />
        )}
      </div>
      {now ? (
        <GradientEditor
          value={now}
          selected={stop}
          onSelect={setStop}
          onChange={(next) => next.type !== "conic" && write(next as LetterGradient)}
          onError={() => {}}
        />
      ) : null}
    </div>
  );
}

const RARE = [
  "paragraphSpacing",
  "textColumns",
  "lineClamp",
  "decorationStyle",
  "decorationThickness",
  "decorationOffset",
  "decorationColor",
  "fontFeatures",
  "textStroke",
  "textGradient",
  "textWrap",
  "overflowWrap",
  "wordBreak",
  "listStyleType",
  "listStylePosition",
] as const;

const DECORATIONS = [
  ["solid", "Solid"],
  ["double", "Double"],
  ["dotted", "Dotted"],
  ["dashed", "Dashed"],
  ["wavy", "Wavy"],
] as const;

function Rare({ ctx }: { ctx: TypeCtx }) {
  const line = chosen(ctx, "textDecoration");
  const words = ctx.nodes.every(isWords);
  return (
    <>
      {words ? (
        <div className="tx-three">
          <Row label="Paragraphs">
            <PropNumber
              ctx={ctx}
              prop="paragraphSpacing"
              label="Paragraph spacing"
              icon={ParagraphIcon}
              usual="0"
              rules={{ min: 0, max: 5 }}
              step={0.1}
              resets={false}
            />
          </Row>
          <Row label="Columns">
            <PropNumber
              ctx={ctx}
              prop="textColumns"
              label="Columns"
              icon={ColumnsIcon}
              usual="1"
              rules={{ min: 1, max: 6, int: true }}
              resets={false}
            />
          </Row>
          <Row label="Cut after">
            <PropNumber
              ctx={ctx}
              prop="lineClamp"
              label="Cut after lines"
              icon={ClampIcon}
              usual="Never"
              rules={{ min: 1, max: 50, int: true }}
              resets={false}
            />
          </Row>
        </div>
      ) : null}
      {line === "underline" || line === "line-through" ? (
        <>
          <Row label={line === "underline" ? "Underline" : "Strikethrough"}>
            <div className="tx-lines" role="radiogroup" aria-label="Line style">
              {DECORATIONS.map(([id, label]) => (
                // biome-ignore lint/a11y/useSemanticElements: a drawn line in a single choice
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-label={label}
                  title={label}
                  aria-checked={(ctx.resolve("decorationStyle").value ?? "solid") === id}
                  onClick={() =>
                    ctx.apply(one("decorationStyle", id), "Line style", "decorationStyle")
                  }
                >
                  <span style={{ textDecorationStyle: id }}>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;</span>
                </button>
              ))}
            </div>
          </Row>
          <Row>
            <PropNumber
              ctx={ctx}
              prop="decorationThickness"
              label="Line thickness"
              prefix="T"
              usual="Auto"
              rules={{ min: 1, max: 100 }}
              scale={100}
            />
            <PropNumber
              ctx={ctx}
              prop="decorationOffset"
              label="Line offset"
              prefix="Y"
              usual="Auto"
              rules={{ min: -50, max: 100 }}
              scale={100}
            />
          </Row>
          <ColorRow label="Line colour" prop="decorationColor" />
        </>
      ) : null}
      <FeatureChips ctx={ctx} />
      <Outline ctx={ctx} />
      <GradientLetters ctx={ctx} />
      <div className="tx-flow">
        <TextFlowRows list={ctx.nodes.some((n) => listOf(n) !== "none")} />
      </div>
    </>
  );
}

export function AdvancedText() {
  const store = useEditorStore();
  return (
    <TypeScope>
      {(ctx) => {
        const words = ctx.nodes.every(isWords);
        const texts = ctx.nodes.every((n) => n.type === "text");
        const fit = words ? fitOf(ctx) : null;
        const inUse = RARE.some((k) => ctx.mixed(k) || ctx.resolve(k).state !== "unset");
        return (
          <div className="tx" data-text-tools="">
            <PanelSection
              id="typography"
              title={ctx.ranged ? "Selected words" : "Typography"}
              actions={
                <>
                  <MatchAction ctx={ctx} />
                  <PopoverButton
                    label="More type settings"
                    className="ct-icon tx-more"
                    width={300}
                    button={
                      <>
                        <Ellipsis size={16} strokeWidth={1.5} aria-hidden />
                        {inUse ? <i aria-hidden /> : null}
                      </>
                    }
                  >
                    <Rare ctx={ctx} />
                  </PopoverButton>
                </>
              }
            >
              {ctx.ranged ? null : <StyleButton ctx={ctx} />}
              <FontButton ctx={ctx} />
              <Row>
                <WeightMenu ctx={ctx} />
                <SizeNumber ctx={ctx} />
              </Row>
              <Row>
                <PropNumber
                  ctx={ctx}
                  prop="lineHeight"
                  label="Line height"
                  icon={LineHeightIcon}
                  rules={{ min: 0.5, max: 4 }}
                  step={0.05}
                  presets={LINE_HEIGHTS}
                />
                <PropNumber
                  ctx={ctx}
                  prop="letterSpacing"
                  label="Letter spacing"
                  icon={SpacingIcon}
                  unit="%"
                  rules={{ min: -20, max: 100 }}
                  scale={100}
                  step={0.5}
                  presets={SPACINGS}
                />
              </Row>
              <Row>
                <Cell grow={4}>
                  <IconChoice
                    label="Align"
                    value={chosen<(typeof ALIGNS)[number]["id"]>(ctx, "textAlign")}
                    options={ALIGNS}
                    onChange={(v) => ctx.apply(one("textAlign", v), "Align text", "textAlign")}
                  />
                </Cell>
                {fit === "fixed" ? (
                  <Cell grow={3}>
                    <IconChoice
                      label="Align vertically"
                      value={
                        ctx.mixed("alignContent")
                          ? null
                          : ((ctx.resolve("alignContent").value as "center") ?? "flex-start")
                      }
                      options={VERTICAL}
                      onChange={(v) =>
                        ctx.apply(one("alignContent", v), "Align text", "alignContent")
                      }
                    />
                  </Cell>
                ) : null}
              </Row>
              <Row>
                <Cell grow={3}>
                  <Lines ctx={ctx} />
                </Cell>
                <Cell grow={5}>
                  <Case ctx={ctx} />
                </Cell>
              </Row>
              {words ? (
                <Row>
                  {texts ? (
                    <Cell grow={3}>
                      <ListToggles ctx={ctx} />
                    </Cell>
                  ) : null}
                  <Cell grow={5}>
                    <IconChoice
                      label="Text box"
                      value={fit}
                      options={FITS}
                      onChange={(v) => setFit(store, ctx.nodes, ctx.target, v)}
                    />
                  </Cell>
                </Row>
              ) : null}
              <ColorRow label="Colour" prop="color" />
              <ReadLine ctx={ctx} />
            </PanelSection>
          </div>
        );
      }}
    </TypeScope>
  );
}
