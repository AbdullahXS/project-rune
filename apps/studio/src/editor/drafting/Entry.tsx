/** The line above the stage: what the tool wants next, its typed values and its choices. */
import { DRAFT_HATCHES, type DraftUnit } from "@rune/document";
import { editLength, formatLength } from "@rune/drafting";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Segmented } from "../../ui/primitives.tsx";
import type { ToolId } from "./tool-list.ts";
import type { Field, Options, Typed } from "./tools.ts";
import { AngleField, PaperField } from "./values.tsx";

export interface Live {
  values: Record<string, number>;
  why: string | null;
}
const HATCH_NAMES: Record<(typeof DRAFT_HATCHES)[number], string> = {
  solid: "Solid",
  lines: "Lines",
  double: "Double lines",
  cross: "Crossed",
  brick: "Brick",
  concrete: "Concrete",
  insulation: "Insulation",
  earth: "Earth",
  dots: "Dots",
};
export function HatchSelect({
  value,
  onChange,
}: {
  value: Options["pattern"] | null;
  onChange: (pattern: Options["pattern"]) => void;
}) {
  return (
    <select
      className="input"
      aria-label="Pattern"
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value as Options["pattern"])}
    >
      {value === null ? <option value="">Mixed</option> : null}
      {DRAFT_HATCHES.map((id) => (
        <option key={id} value={id}>
          {HATCH_NAMES[id]}
        </option>
      ))}
    </select>
  );
}

export function Entry({
  tool,
  prompt,
  fields,
  texts,
  bad,
  unit,
  precision,
  defaults,
  options,
  live,
  message,
  onType,
  onOptions,
  onEnter,
  onCancel,
  firstField,
}: {
  tool: ToolId;
  prompt: string;
  fields: Field[];
  /** What was typed, by field. */
  texts: Readonly<Record<string, string>>;
  bad: ReadonlySet<string>;
  unit: DraftUnit;
  precision: number;
  /** Values in use where nothing is typed. */
  defaults: Typed;
  options: Options;
  /** Set by this component: the stage tells it where the pointer is, without redrawing the editor. */
  live: RefObject<((live: Live) => void) | null>;
  /** Why the last click did nothing. */
  message: string | null;
  onType: (field: string, text: string) => void;
  onOptions: (patch: Partial<Options>) => void;
  onEnter: () => void;
  onCancel: () => void;
  firstField: RefObject<HTMLInputElement | null>;
}) {
  const [now, setNow] = useState<Live>({ values: {}, why: null });
  const shown = useRef("");
  useEffect(() => {
    live.current = (next) => {
      const key = JSON.stringify(next);
      if (key === shown.current) return;
      shown.current = key;
      setNow(next);
    };
    return () => {
      live.current = null;
    };
  }, [live]);

  const placeholder = (f: Field) => {
    const v = now.values[f.id] ?? defaults[f.id];
    if (typeof v !== "number") return "";
    return f.kind === "angle"
      ? String(Math.round(v * 100) / 100)
      : unit === "ft"
        ? formatLength(v, { unit, precision })
        : editLength(Math.round(v * 1000) / 1000, unit);
  };
  const why = message ?? now.why;
  return (
    <fieldset className="dr-entry" aria-label="Values">
      <span id="dr-status" className="dr-prompt" role="status">
        {prompt}
      </span>
      {fields.map((f, i) => (
        <label key={f.id} className="dr-value" data-words={f.kind === "words" || undefined}>
          <span>{f.label}</span>
          <input
            ref={i === 0 ? firstField : undefined}
            className="input"
            aria-label={f.label}
            value={texts[f.id] ?? ""}
            placeholder={placeholder(f)}
            aria-invalid={bad.has(f.id) || undefined}
            autoComplete="off"
            spellCheck={f.kind === "words"}
            maxLength={f.kind === "words" ? 500 : 100}
            onChange={(e) => onType(f.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                onEnter();
              } else if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                onCancel();
              }
            }}
          />
          {f.kind === "angle" ? (
            <i>°</i>
          ) : f.kind === "length" && unit !== "ft" ? (
            <i>{unit}</i>
          ) : null}
        </label>
      ))}
      {tool === "dimension" ? (
        <Segmented
          label="Measure"
          value={options.measure}
          onChange={(measure) => onOptions({ measure })}
          options={[
            { id: "auto", label: "Auto" },
            { id: "level", label: "Level" },
            { id: "upright", label: "Upright" },
            { id: "aligned", label: "In line" },
          ]}
        />
      ) : null}
      {tool === "offset" ? (
        <Segmented
          label="Corners"
          value={options.corners}
          onChange={(corners) => onOptions({ corners })}
          options={[
            { id: "sharp", label: "Sharp" },
            { id: "round", label: "Round" },
          ]}
        />
      ) : null}
      {tool === "reading" ? (
        <Segmented
          label="Measure"
          value={options.reading}
          onChange={(reading) => onOptions({ reading })}
          options={[
            { id: "area", label: "Area" },
            { id: "length", label: "Length" },
          ]}
        />
      ) : null}
      {tool === "hatch" ? (
        <>
          <HatchSelect value={options.pattern} onChange={(pattern) => onOptions({ pattern })} />
          {options.pattern === "solid" ? null : (
            <>
              <PaperField
                label="Spacing on paper"
                prefix="Gap"
                least={0.2}
                most={100}
                value={options.spacing}
                onChange={(spacing) => onOptions({ spacing })}
              />
              <AngleField
                label="Hatch angle"
                prefix="Turn"
                value={options.angle}
                onChange={(angle) => onOptions({ angle })}
              />
            </>
          )}
        </>
      ) : null}
      {tool === "text" ? (
        <PaperField
          label="Letter height on paper"
          prefix="Height"
          least={0.5}
          most={200}
          value={options.textHeight}
          onChange={(textHeight) => onOptions({ textHeight })}
        />
      ) : null}
      {why ? (
        <span className="dr-why" role="alert">
          {why}
        </span>
      ) : null}
    </fieldset>
  );
}
