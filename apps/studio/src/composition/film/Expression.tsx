import { FUNCTIONS, MAX_SOURCE, tryExpression } from "@rune/motion";
import { Diamond, FunctionSquare, X } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useSession, useShownDoc, useStillTime } from "../context.tsx";
import { animOf, type Prop, propName } from "../properties.ts";
import { bakeFormula, canHaveFormula, starters, writeFormula } from "./expression.ts";

const HINTS = [
  "value, time, frame, local, index, width, height",
  'layer("Name").position',
  "[x, y] and value.x",
  "a = 10; a * 2",
  ...Object.values(FUNCTIONS).map((f) => f.hint),
];

/** Gives a property a formula. Away for properties that cannot have one. */
export function FormulaButton({ layerId, prop }: { layerId: string; prop: Prop }) {
  const session = useSession();
  const comp = session.comp();
  const layer = comp.layers[layerId];
  if (!layer || !canHaveFormula(layer, prop)) return null;
  const on = animOf(prop).expr !== undefined;
  return (
    <button
      type="button"
      className="formula-toggle"
      aria-pressed={on}
      aria-label={`${propName(prop)} formula`}
      title="Formula"
      disabled={Boolean(layer.locked || prop.locked)}
      onClick={() => {
        const source = on ? null : (starters(prop, comp)[0]?.source ?? "value");
        session.run(
          writeFormula(comp, layer, prop.path, source),
          on ? "Remove formula" : "Add formula",
        );
      }}
    >
      <FunctionSquare size={12} aria-hidden />
    </button>
  );
}

const shown = (v: number) => String(Math.round(v * 100) / 100);

/** The formula of a property, what it gives now, and ready-made ones. */
export function ExpressionRow({ layerId, prop }: { layerId: string; prop: Prop }) {
  const expr = animOf(prop).expr;
  return expr === undefined ? null : <Editor layerId={layerId} prop={prop} source={expr} />;
}

function Editor({ layerId, prop, source }: { layerId: string; prop: Prop; source: string }) {
  const session = useSession();
  const doc = useShownDoc();
  const time = useStillTime();
  const id = useId();
  const [draft, setDraft] = useState(source);
  useEffect(() => setDraft(source), [source]);
  const comp = session.comp();
  const layer = comp.layers[layerId];
  if (!layer) return null;
  const locked = Boolean(layer.locked || prop.locked);
  const name = propName(prop);
  const got = draft.trim()
    ? tryExpression(doc, animOf(prop), time, draft, { comp, layer, path: prop.path })
    : { error: "Nothing is written", at: 0 };
  const write = (text: string) => {
    const next = text.trim();
    if (next && next !== source) {
      session.run(writeFormula(comp, layer, prop.path, next), "Edit formula");
    } else setDraft(source);
  };
  return (
    <div className="formula">
      <textarea
        className="input"
        aria-label={`${name} formula`}
        aria-describedby={id}
        aria-invalid={"error" in got || undefined}
        rows={Math.min(6, draft.split("\n").length)}
        maxLength={MAX_SOURCE}
        spellCheck={false}
        autoCapitalize="off"
        value={draft}
        readOnly={locked}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => write(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            write(e.currentTarget.value);
          }
          if (e.key === "Escape") setDraft(source);
        }}
      />
      <div className="formula-foot">
        <output id={id} data-bad={"error" in got || undefined}>
          {"error" in got
            ? got.error
            : `= ${typeof got.value === "number" ? shown(got.value) : got.value.map(shown).join(", ")}${prop.unit ?? ""}`}
        </output>
        <select
          className="input"
          aria-label={`Ready-made ${name} formulas`}
          value=""
          disabled={locked}
          onChange={(e) => write(e.target.value)}
        >
          <option value="" disabled>
            Examples
          </option>
          {starters(prop, comp).map((s) => (
            <option key={s.name} value={s.source}>
              {s.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label={`Turn ${name} formula into keyframes`}
          title="Turn into keyframes"
          disabled={locked || "error" in got}
          onClick={() =>
            session.run(
              bakeFormula(session.editor.getState().doc, comp, layer, prop.path),
              "Formula to keyframes",
            )
          }
        >
          <Diamond size={12} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Remove ${name} formula`}
          title="Remove"
          disabled={locked}
          onClick={() => session.run(writeFormula(comp, layer, prop.path, null), "Remove formula")}
        >
          <X size={12} aria-hidden />
        </button>
      </div>
      <details>
        <summary>Functions</summary>
        <ul>
          {HINTS.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
