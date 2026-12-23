/** A colour as one line: swatch and name open the picker, opacity can be dragged. */
import { useMemo } from "react";
import { PopoverButton } from "../controls/index.tsx";
import { splitAlpha, withAlpha } from "../inspector/colour-value.ts";
import { DraftInput } from "../inspector/DraftInput.tsx";
import { listTokens, tokenName } from "../inspector/tokens-list.ts";
import { useEditor } from "../store-context.tsx";
import { ColourPanel, type ColourValue, percentInput, Swatch } from "./ColourPanel.tsx";
import type { Against } from "./maths.ts";
import "./colour.css";

export function ColourField({
  label,
  value,
  inherited,
  effective,
  against,
  none,
  onPick,
  onError,
}: {
  label: string;
  value: ColourValue | undefined;
  inherited?: ColourValue | undefined;
  /** The colour on the canvas, or "Mixed". */
  effective?: string | undefined;
  against?: (() => Against | null) | undefined;
  none?: boolean;
  onPick: (value: ColourValue) => void;
  onError: (message: string | null) => void;
}) {
  const dna = useEditor((s) => s.doc.dna);
  const tokens = useMemo(() => listTokens(dna, "color"), [dna]);
  const mixed = effective === "Mixed";
  const current = mixed ? undefined : (value ?? inherited);
  const solid =
    typeof current === "object"
      ? tokens.find((t) => t.path === current.token)?.swatch
      : (current ?? (mixed ? undefined : effective));
  const parts = splitAlpha(solid);
  const empty = solid === undefined || solid === "transparent" || parts?.opacity === 0;
  const name = mixed
    ? "Mixed"
    : typeof current === "object"
      ? (tokenName(current) ?? "")
      : empty
        ? "None"
        : (parts?.base ?? solid);
  return (
    <div className="cf" data-set={value !== undefined && !mixed ? "" : undefined}>
      <PopoverButton
        label={label}
        shows={name}
        className="ct-open cf-open"
        width={280}
        button={
          <>
            <Swatch
              className={mixed ? "cp-chip-mixed" : ""}
              colour={mixed ? "transparent" : empty ? "transparent" : (solid ?? "transparent")}
            />
            <span className="cf-name" data-testid="colour-name">
              {name}
            </span>
          </>
        }
      >
        <ColourPanel
          label={label}
          value={current}
          shown={mixed ? undefined : solid}
          onPick={onPick}
          onError={onError}
          {...(against ? { against } : {})}
          {...(none === undefined ? {} : { none })}
        />
      </PopoverButton>
      {parts && !empty ? (
        <div className="cf-opacity">
          <DraftInput<number>
            label={`${label} opacity`}
            value={parts.opacity}
            {...percentInput}
            onCommit={(v) => v !== undefined && onPick(withAlpha(parts.base, v))}
            onError={onError}
          />
        </div>
      ) : null}
    </div>
  );
}
