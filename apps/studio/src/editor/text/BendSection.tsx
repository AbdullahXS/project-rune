/** In the inspector: the words of a text on a curve, how far it bends, and its letters. */
import type { RuneNode } from "@rune/document";
import { useRef, useState } from "react";
import { reportError } from "../../engine/errors.ts";
import { Line, PanelSection } from "../controls/index.tsx";
import { SelectInput } from "../dna/inputs.tsx";
import { WordField } from "../inspector/words.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { Amount } from "../vector/Amount.tsx";
import { changeBent } from "./bend-command.ts";
import { type BentText, bentOf, MOST_WORDS } from "./bent.ts";

export default function BendSection({ node }: { node: RuneNode }) {
  const id = node.type === "vector" ? node.props.assetId : null;
  const asset = useEditor((s) => (id ? s.doc.assets[id] : undefined));
  const text = asset?.kind === "vector" ? bentOf(asset) : null;
  return id && text ? <Fields key={id} id={id} saved={text} /> : null;
}

function Fields({ id, saved }: { id: string; saved: BentText }) {
  const store = useEditorStore();
  const fonts = useEditor((s) => s.doc.dna.font);
  const [problem, setProblem] = useState<string | null>(null);
  // Drawing takes a moment. Until it is done the fields show what was asked for.
  const [asked, setAsked] = useState<Partial<BentText>>({});
  const latest = useRef(asked);
  const text = { ...saved, ...asked };
  const change = (patch: Partial<BentText>) => {
    const all = { ...latest.current, ...patch };
    latest.current = all;
    setAsked(all);
    changeBent(store, id, all)
      .catch((e: unknown) => reportError(e, "bend text").message)
      .then((why) => {
        if (latest.current !== all) return;
        setProblem(why);
        if (why) return;
        latest.current = {};
        setAsked({});
      });
  };
  const font = fonts[text.font];
  const weights = [...new Set([...(font?.weights ?? []), text.weight])].sort((a, b) => a - b);
  return (
    <PanelSection id="bent-text" title="Text on a curve">
      <WordField
        label="Words"
        value={text.words}
        apply={(words) => {
          if (!words.trim()) return "Type at least one letter.";
          if (words.length > MOST_WORDS) return `Up to ${MOST_WORDS} letters.`;
          change({ words });
          return null;
        }}
      />
      <Amount
        label="Bend"
        value={text.bend}
        min={-100}
        max={100}
        neutral={0}
        unit="%"
        onChange={(bend) => change({ bend })}
      />
      <Amount
        label="Size"
        value={text.size}
        min={8}
        max={200}
        limits={[6, 400]}
        onChange={(size) => change({ size })}
      />
      <Amount
        label="Spacing"
        value={text.spacing}
        min={-10}
        max={40}
        neutral={0}
        limits={[-400, 400]}
        step={0.5}
        onChange={(spacing) => change({ spacing })}
      />
      <Line label="Font">
        <SelectInput
          label="Font"
          value={text.font}
          options={Object.entries(fonts).map(([value, f]) => ({ value, label: f.family }))}
          onChange={(next) => {
            const has = fonts[next]?.weights ?? [];
            const near = [...has].sort(
              (a, b) => Math.abs(a - text.weight) - Math.abs(b - text.weight),
            )[0];
            change({ font: next, ...(near && { weight: near }) });
          }}
        />
      </Line>
      <Line label="Weight">
        <SelectInput
          label="Weight"
          value={text.weight}
          options={weights.map((value) => ({ value, label: String(value) }))}
          onChange={(weight) => change({ weight })}
        />
      </Line>
      {problem ? (
        <p className="ct-error" role="alert">
          {problem}
        </p>
      ) : null}
    </PanelSection>
  );
}
