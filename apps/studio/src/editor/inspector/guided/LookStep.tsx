/** Whole looks: what the element is for, how much it calls out, and its character. */
import type { StyleKey } from "@rune/document";
import { SliderField } from "../../controls/index.tsx";
import { nearestWeight, weightOps, weightsOf } from "../../text/fonts.ts";
import {
  type Answer,
  answerOf,
  PURPOSE_KEYS,
  prominenceFor,
  purposesFor,
  tellingKeys,
} from "../guided-model.ts";
import { useStyleCtx } from "../style-context.tsx";
import { charactersFor, keysOf, wholeLooks } from "./look-model.ts";
import { Ask, Looks, PictureChoice, useSend, useSwap } from "./parts.tsx";
import { RadioGrid } from "./RadioGrid.tsx";

const CORNERS: StyleKey[] = [
  "borderTopLeftRadius",
  "borderTopRightRadius",
  "borderBottomRightRadius",
  "borderBottomLeftRadius",
];

function useAnswer(question: "purpose" | "prominence", answers: readonly Answer[]) {
  const ctx = useStyleCtx();
  const swap = useSwap();
  const now = PURPOSE_KEYS.some((k) => ctx.mixed(k))
    ? null
    : answerOf(answers, tellingKeys(question), (k) => ctx.resolve(k).value);
  // A shadow is part of how prominent something is, not of what it is for.
  const keys = PURPOSE_KEYS.filter((k) => question === "prominence" || k !== "boxShadow");
  const give = (a: Answer) =>
    swap(a.look, keys, question === "purpose" ? "Purpose" : "Prominence", question);
  return { now, give };
}

function Purpose() {
  const { node, dna } = useStyleCtx();
  const answers = purposesFor(node.type, dna);
  const { now, give } = useAnswer("purpose", answers);
  if (answers.length === 0) return null;
  return (
    <Ask title="What is it for?">
      <RadioGrid label="Purpose">
        {answers.map((a) => (
          <PictureChoice
            key={a.id}
            label={a.label}
            look={a.look}
            isOn={a.id === now}
            onPick={() => give(a)}
          />
        ))}
      </RadioGrid>
    </Ask>
  );
}

function Prominence() {
  const { node, dna } = useStyleCtx();
  const answers = prominenceFor(node.type, dna);
  const { now, give } = useAnswer("prominence", answers);
  if (answers.length === 0) return null;
  const at = answers.findIndex((a) => a.id === now);
  return (
    <SliderField
      label="Prominence"
      value={at < 0 ? 2 : at}
      min={0}
      max={answers.length - 1}
      step={1}
      format={(v) => (at < 0 && v === 2 ? "Your own" : (answers[v]?.label ?? ""))}
      onChange={(v) => answers[v] && give(answers[v])}
    />
  );
}

export function LookStep() {
  const ctx = useStyleCtx();
  const { node, nodes, dna } = ctx;
  const send = useSend();
  if (nodes.some((n) => n.type !== node.type)) {
    return <SharedLooks />;
  }
  const size = Number.parseFloat(ctx.effective("fontSize") ?? "") || 16;
  const whole = wholeLooks(node.type, dna, size);
  const characters = charactersFor(node.type, dna);
  const wear = (a: Answer) => {
    const keys = [...keysOf(whole), ...CORNERS];
    const font = (a.look.fontFamily as { token?: string } | undefined)?.token?.slice(5);
    const weight = nearestWeight(weightsOf(dna.font[font ?? ""]), Number(a.look.fontWeight ?? 400));
    send(
      [
        ...(font ? weightOps(dna, font, weight) : []),
        ...nodes.map((n) => {
          const unset = keys.filter(
            (k) => !(k in a.look) && n.style[ctx.target]?.[k] !== undefined,
          );
          return {
            type: "node.updateStyle" as const,
            params: {
              nodeId: n.id,
              target: ctx.target,
              set: a.look,
              ...(unset.length > 0 && { unset }),
            },
          };
        }),
      ],
      a.label,
    );
  };
  return (
    <>
      <Purpose />
      <Prominence />
      <Looks
        label="Whole look"
        answers={whole}
        keys={keysOf(whole)}
        group="whole-look"
        onPick={wear}
      />
      {characters.length > 0 ? (
        <Ask title="Which character?">
          <Looks
            label="Character"
            answers={characters}
            keys={[...keysOf(characters), ...CORNERS]}
            group="character"
          />
        </Ask>
      ) : null}
    </>
  );
}

/** For different kinds of elements together: what they can have in common. */
function SharedLooks() {
  const { dna } = useStyleCtx();
  const answers = charactersFor("frame", dna);
  return (
    <Looks
      label="Character"
      answers={answers}
      keys={[...keysOf(answers), ...CORNERS]}
      group="character"
    />
  );
}
