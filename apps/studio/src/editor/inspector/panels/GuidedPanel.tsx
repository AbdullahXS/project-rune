/** One short screen of questions. Every answer is shown on the person's own element. */
import type { StyleKey, StyleProps } from "@rune/document";
import { type ReactNode, useRef, useState } from "react";
import { SliderField } from "../../controls/index.tsx";
import { useEditorStore } from "../../store-context.tsx";
import { ElementPreview } from "../ElementPreview.tsx";
import { SIZE_RULES } from "../fields.tsx";
import {
  type Air,
  type Answer,
  airOf,
  answerOf,
  PURPOSE_KEYS,
  prominenceFor,
  purposesFor,
  scaleAir,
  tellingKeys,
} from "../guided-model.ts";
import { layoutKind } from "../layout-commands.ts";
import { type SectionId, sectionsFor } from "../sections.ts";
import { applySet, currentSet, type StateSet, statesFor } from "../states/state-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { LengthField } from "../value-fields.tsx";
import { BorderGuided, EffectsGuided, FillGuided } from "./PaintPanel.tsx";
import { useStateSets } from "./StatesPanel.tsx";
import { TextGuided } from "./TextPanel.tsx";

function Ask({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="gd-ask" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const opened = new Set<string>();

/** Waits closed, so the first screen stays short; stays open from one element to the next. */
function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details
      className="gd-detail"
      open={opened.has(title)}
      onToggle={(e) => (e.currentTarget.open ? opened.add(title) : opened.delete(title))}
    >
      <summary>{title}</summary>
      <div className="gd-ask">{children}</div>
    </details>
  );
}

const NOTHING: StyleProps = {};

function useAnswer(question: "purpose" | "prominence", answers: readonly Answer[]) {
  const ctx = useStyleCtx();
  const now = PURPOSE_KEYS.some((k) => ctx.mixed(k))
    ? null
    : answerOf(answers, tellingKeys(question), (k) => ctx.resolve(k).value);
  const give = (answer: Answer) => {
    const unset = PURPOSE_KEYS.filter((k) => !(k in answer.look) && ctx.resolve(k).state === "set");
    ctx.apply(
      { set: answer.look, ...(unset.length > 0 && { unset }) },
      question === "purpose" ? "Purpose" : "Prominence",
      question,
    );
  };
  return { now, give };
}

function Purpose() {
  const { node, nodes, dna } = useStyleCtx();
  const answers = purposesFor(node.type, dna);
  const { now, give } = useAnswer("purpose", answers);
  if (answers.length === 0 || nodes.some((n) => n.type !== node.type)) return null;
  return (
    <Ask title="What is it for?">
      <div className="gd-grid" role="radiogroup" aria-label="Purpose">
        {answers.map((a) => (
          // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
          <button
            key={a.id}
            type="button"
            role="radio"
            className="st-cell"
            aria-checked={a.id === now}
            onClick={() => give(a)}
          >
            <ElementPreview nodeId={node.id} look={a.look} height={60} />
            <span>{a.label}</span>
          </button>
        ))}
      </div>
    </Ask>
  );
}

function Prominence() {
  const { node, nodes, dna } = useStyleCtx();
  const answers = prominenceFor(node.type, dna);
  const { now, give } = useAnswer("prominence", answers);
  if (answers.length === 0 || nodes.some((n) => n.type !== node.type)) return null;
  const at = answers.findIndex((a) => a.id === now);
  return (
    <Ask title="How prominent?">
      <SliderField
        label="Prominence"
        value={at < 0 ? 2 : at}
        min={0}
        max={answers.length - 1}
        step={1}
        format={(v) => (at < 0 && v === 2 ? "Your own" : (answers[v]?.label ?? ""))}
        onChange={(v) => answers[v] && give(answers[v])}
      />
    </Ask>
  );
}

const AIR: readonly (keyof Air)[] = [
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "gap",
];

function Space() {
  const ctx = useStyleCtx();
  const start = useRef<{ from: Air; wrote: number } | null>(null);
  const read = Object.fromEntries(
    AIR.map((k) => [k, Number.parseFloat(ctx.effective(k as StyleKey) ?? "") || 0]),
  ) as Air;
  const value = Math.round(airOf(read));
  const holds = layoutKind(ctx.resolve("display").value, "row") !== "none";
  return (
    <Ask title="How much air?">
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
    </Ask>
  );
}

const WIDTHS = [
  ["Natural", undefined],
  ["Half", "50%"],
  ["Full", "100%"],
] as const;

function Width() {
  const ctx = useStyleCtx();
  const { value } = ctx.resolve("width");
  return (
    <Ask title="How wide?">
      <div className="lo-mode">
        {WIDTHS.map(([label, width]) => (
          <button
            key={label}
            type="button"
            className="gd-chip"
            aria-pressed={!ctx.mixed("width") && value === width}
            onClick={() =>
              ctx.apply(width ? { set: { width } } : { unset: ["width"] }, "Width", "width")
            }
          >
            {label}
          </button>
        ))}
      </div>
      <LengthField label="Width" prefix="W" keys={["width"]} rules={SIZE_RULES} />
    </Ask>
  );
}

/** Try it: the picture answers to the pointer just as the element will. */
function SetPreview({
  set,
  isOn,
  onPick,
}: {
  set: StateSet | null;
  isOn: boolean;
  onPick: () => void;
}) {
  const { node } = useStyleCtx();
  const [state, setState] = useState<"hover" | "pressed" | null>(null);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a picture of the element in a single choice
    <button
      type="button"
      role="radio"
      className="st-cell"
      aria-checked={isOn}
      onClick={onPick}
      onPointerEnter={() => setState("hover")}
      onPointerLeave={() => setState(null)}
      onPointerDown={() => setState("pressed")}
      onPointerUp={() => setState("hover")}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && setState("hover")}
      onBlur={() => setState(null)}
    >
      <ElementPreview
        nodeId={node.id}
        look={(state && set?.styles[state]) || NOTHING}
        height={60}
      />
      <span>{set?.label ?? "Nothing"}</span>
    </button>
  );
}

function Reaction() {
  const { node, nodes } = useStyleCtx();
  const store = useEditorStore();
  const sets = useStateSets();
  if (nodes.some((n) => statesFor(n.type).length === 0)) return null;
  const now = currentSet(node, sets);
  const none = statesFor(node.type).every((s) => !node.style[s]);
  const pick = (set: StateSet | null) => {
    const ops = nodes.flatMap((n) => applySet(n, set));
    if (ops.length > 0) store.getState().dispatch(ops, { label: "States" });
  };
  return (
    <Ask title="When it is pointed at or pressed?">
      <div className="gd-grid" role="radiogroup" aria-label="Reaction">
        <SetPreview set={null} isOn={none} onPick={() => pick(null)} />
        {sets.slice(0, 3).map((set) => (
          <SetPreview key={set.id} set={set} isOn={now === set.id} onPick={() => pick(set)} />
        ))}
      </div>
    </Ask>
  );
}

export function GuidedPanel() {
  const { nodes } = useStyleCtx();
  const has = (id: SectionId) => nodes.every((n) => sectionsFor(n.type).includes(id));
  const isRoot = nodes.some((n) => n.type === "root");
  const words = nodes.every((n) => n.type === "text" || n.type === "heading");
  const read = has("typography") ? <TextGuided /> : null;
  const paint =
    has("fill") || has("border") || has("effects") ? (
      <>
        {has("fill") ? <FillGuided /> : null}
        {has("border") ? <BorderGuided /> : null}
        {has("effects") ? <EffectsGuided /> : null}
      </>
    ) : null;
  return (
    <div className="gd">
      {/* For words, how they read is the whole question; for the rest it is a detail. */}
      {words ? (
        <Ask title="How should it read?">{read}</Ask>
      ) : (
        <>
          <Purpose />
          <Prominence />
          {has("spacing") ? <Space /> : null}
        </>
      )}
      {has("size") && !isRoot ? <Width /> : null}
      <Reaction />
      {!words && read ? <Detail title="Words">{read}</Detail> : null}
      {paint ? <Detail title="Colour, corners and shadow">{paint}</Detail> : null}
    </div>
  );
}
