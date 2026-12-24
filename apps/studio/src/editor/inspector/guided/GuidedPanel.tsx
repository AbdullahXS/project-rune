/** Guided: a few clear steps for whatever is selected, each answered on the element itself. */
import type { RuneNode } from "@rune/document";
import { ArrowLeft, ArrowRight, Copy, Dices, RotateCcw } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Tab, TabList, TabPanel, Tabs } from "react-aria-components";
import { Button } from "../../../ui/primitives.tsx";
import { useLetters } from "../../colour/PaintGuided.tsx";
import { useEditor } from "../../store-context.tsx";
import { useStyleCtx } from "../style-context.tsx";
import { ArrangementStep, ColourStep, ShapeStep, SpaceStep } from "./BoxSteps.tsx";
import { Changed } from "./Changed.tsx";
import { LookStep } from "./LookStep.tsx";
import { keysOf, VARIED, variation, wholeLooks } from "./look-model.ts";
import { MovementStep } from "./MovementStep.tsx";
import { PageColour, PageLook, Pairs, pageVariation, Spacing } from "./PageSteps.tsx";
import { PhoneStep } from "./PhoneStep.tsx";
import { useSend, useSwap } from "./parts.tsx";
import { type Before, keep, matchStep, resetOps, similarTo } from "./step-ops.ts";
import {
  remember,
  STEP_TITLE,
  STEPS,
  type StepId,
  stepShown,
  stepsFor,
  useRemembered,
} from "./steps.ts";
import { WordsStep } from "./WordsStep.tsx";
import "./guided.css";

/** How each element was when it was first opened here, for as long as the editor is. */
const first = new Map<string, Before>();

const BODY: Record<Exclude<StepId, "picture">, () => ReactNode> = {
  look: LookStep,
  words: WordsStep,
  colour: ColourStep,
  shape: ShapeStep,
  space: SpaceStep,
  arrangement: ArrangementStep,
  movement: MovementStep,
  phone: PhoneStep,
};
const PAGE: Partial<Record<StepId, () => ReactNode>> = {
  look: PageLook,
  words: Pairs,
  colour: PageColour,
  space: Spacing,
};

export function GuidedPanel({ picture, shape }: { picture?: ReactNode; shape?: ReactNode }) {
  const ctx = useStyleCtx();
  const { node, nodes } = ctx;
  const send = useSend();
  const remembered = useRemembered();
  const page = useEditor((s) => s.doc.pages[s.activePageId]);
  const sizes = useEditor((s) => !s.componentId) && !page?.artboard;
  const isPage = node.type === "root";
  const steps = stepsFor(
    nodes.map((n) => n.type),
    sizes,
    // Without a picture in it there is nothing to correct yet.
  ).filter((s) => s !== "picture" || (Boolean(picture) && nodes.length === 1));
  const step = stepShown(steps, remembered, node.type);
  const [error, setError] = useState<string | null>(null);
  for (const n of nodes) if (!first.has(n.id)) first.set(n.id, keep(n));
  const top = useRef<HTMLDivElement>(null);
  const id = nodes.map((n) => n.id).join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a message belongs to one step
  useEffect(() => setError(null), [step, id]);
  if (!step) return null;

  const undo = nodes.flatMap((n) => resetOps(n, first.get(n.id) ?? n, step, ctx.target));
  const at = steps.indexOf(step);
  const go = (to: StepId | undefined) => {
    if (!to) return;
    remember(to);
    // The button that was pressed may be gone in the next step.
    requestAnimationFrame(() =>
      top.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus(),
    );
  };
  // A picture or a drawn shape brings its own panel, whose sections carry their own titles.
  const own = nodes.length > 1 ? null : { picture, shape }[step as "shape"];
  const Body = isPage ? PAGE[step] : own || step === "picture" ? undefined : BODY[step];
  return (
    <div className="gd" ref={top}>
      <Tabs
        selectedKey={step}
        onSelectionChange={(key) => key !== step && remember(key as StepId)}
        keyboardActivation="manual"
      >
        <TabList aria-label="Steps" className="gd-steps">
          {steps.map((s) => {
            const { label, hue, icon: Icon } = STEPS.find((x) => x.id === s)!;
            return (
              <Tab key={s} id={s} className="gd-step" data-hue={hue}>
                <Icon size={16} strokeWidth={1.5} aria-hidden />
                {label}
              </Tab>
            );
          })}
        </TabList>
        <TabPanel
          key={`${step}:${id}`}
          id={step}
          className="gd-body"
          data-hue={STEPS.find((x) => x.id === step)?.hue}
        >
          <header className="gd-head">
            <h3 className={own ? "sr-only" : undefined}>{STEP_TITLE[step]}</h3>
            {undo.length > 0 && !isPage ? (
              <Button variant="ghost" onPress={() => setError(send(undo, "Reset step"))}>
                <RotateCcw size={14} strokeWidth={1.5} aria-hidden /> Reset step
              </Button>
            ) : null}
          </header>
          {own ?? (Body ? <Body /> : null)}
        </TabPanel>
      </Tabs>
      <Changed key={id} />
      {error ? (
        <p className="ct-error" role="alert">
          {error}
        </p>
      ) : null}
      <footer className="gd-foot">
        {isPage || !["vector", "icon", "divider", "instance"].includes(node.type) ? (
          <Surprise onError={setError} />
        ) : null}
        {isPage || nodes.length > 1 ? null : (
          <SameForAll key={id} node={node} step={step} onError={setError} />
        )}
        <div className="gd-move">
          <Button variant="ghost" isDisabled={at === 0} onPress={() => go(steps[at - 1])}>
            <ArrowLeft size={14} strokeWidth={1.5} aria-hidden /> Back
          </Button>
          <span>
            {at + 1} of {steps.length}
          </span>
          <Button
            variant="ghost"
            isDisabled={at === steps.length - 1}
            onPress={() => go(steps[at + 1])}
          >
            Next <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
          </Button>
        </div>
      </footer>
    </div>
  );
}

function Surprise({ onError }: { onError: (message: string | null) => void }) {
  const ctx = useStyleCtx();
  const swap = useSwap();
  const send = useSend();
  const letters = useLetters();
  const { node, nodes, dna } = ctx;
  const press = () => {
    // Drawn once per press and written as plain values: opening the file again changes nothing.
    const seed = crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
    if (node.type === "root") return onError(send(pageVariation(dna, seed), "Surprise me"));
    const size = Number.parseFloat(ctx.effective("fontSize") ?? "") || 16;
    const now = { size, letters, holds: letters !== null };
    let look = variation(node.type, dna, seed, now);
    // One that is worn already would look as if nothing happened.
    for (let i = 1; i < 12 && worn(look); i++) look = variation(node.type, dna, seed + i, now);
    const same = nodes.every((n) => n.type === node.type);
    const keys = [...VARIED, ...(same ? keysOf(wholeLooks(node.type, dna, size)) : [])];
    // A new key each time, so that two presses are two undo steps.
    onError(swap(look, [...new Set(keys)], "Surprise me", `surprise:${seed}`));
  };
  const worn = (look: object) =>
    Object.entries(look).every(
      ([k, v]) => JSON.stringify(ctx.resolve(k as "color").value) === JSON.stringify(v),
    );
  return (
    <Button onPress={press}>
      <Dices size={14} strokeWidth={1.5} aria-hidden /> Surprise me
    </Button>
  );
}

function SameForAll({
  node,
  step,
  onError,
}: {
  node: RuneNode;
  step: StepId;
  onError: (message: string | null) => void;
}) {
  const { target } = useStyleCtx();
  const send = useSend();
  const doc = useEditor((s) => s.doc);
  const pageId = useEditor((s) => s.activePageId);
  const componentId = useEditor((s) => s.componentId);
  const [done, setDone] = useState<number | null>(null);
  const others = useMemo(() => {
    const root = componentId ? doc.components?.[componentId]?.rootId : doc.pages[pageId]?.rootId;
    return root ? similarTo(doc, root, node, [node.id]) : [];
  }, [doc, pageId, componentId, node]);
  // A picture keeps its own crop and corrections.
  if (others.length === 0 || step === "picture") return null;
  const ops = others.flatMap((n) => matchStep(n, node, step, target));
  if (ops.length === 0) {
    return done === null ? null : (
      <p className="gd-note" role="status">
        The other {others.length} are the same now.
      </p>
    );
  }
  return (
    <Button
      onPress={() => {
        const problem = send(ops, "Same for all like this");
        onError(problem);
        if (!problem) setDone(others.length);
      }}
    >
      <Copy size={14} strokeWidth={1.5} aria-hidden /> Same for all like this ({others.length})
    </Button>
  );
}
