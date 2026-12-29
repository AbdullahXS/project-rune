/** Sliders for the axes of a variable font: width, optical size, slant and whatever else it has. */
import { type FontAxis, googleAxes, nearestHundred, weightOf } from "@rune/compiler";
import type { FontAsset, StyleProps } from "@rune/document";
import { RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { getPlatform } from "../../platform/index.ts";
import { IconAction, SliderField } from "../controls/index.tsx";
import { useEditor } from "../store-context.tsx";
import type { FontToken } from "./fonts.ts";
import { fontKeyOf, numberOf, type TypeCtx } from "./use-type.ts";

const NAMES: Record<string, string> = {
  wght: "Exact weight",
  wdth: "Width",
  opsz: "Optical size",
  slnt: "Slant",
  ital: "Italic",
  GRAD: "Grade",
  SOFT: "Softness",
  WONK: "Wonky",
  ROND: "Roundness",
  MONO: "Monospace",
  CASL: "Casual",
  CRSV: "Cursive",
  XOPQ: "Thick strokes",
  YOPQ: "Thin strokes",
  XTRA: "Inner width",
  YTAS: "Ascenders",
  YTDE: "Descenders",
  YTFI: "Figures",
  YTLC: "Lowercase height",
  YTUC: "Capital height",
};
/** What people reach for first. */
const FIRST = ["wght", "wdth", "opsz", "slnt"];

const read = new Map<string, Promise<readonly FontAxis[]>>();
/** The axes of an uploaded file, read once. */
export function axesOfAsset(asset: FontAsset): Promise<readonly FontAxis[]> {
  const { sha256 } = asset.storage;
  let axes = read.get(sha256);
  if (!axes) {
    axes = (async () => {
      const blob = await getPlatform().blobs.get(sha256);
      if (!blob) {
        // It may still arrive from the cloud.
        read.delete(sha256);
        return [];
      }
      const { axesOfFile } = await import("@rune/print");
      return axesOfFile(blob.bytes);
    })();
    read.set(sha256, axes);
  }
  return axes;
}

function useAxes(font: FontToken | undefined): readonly FontAxis[] {
  const asset = useEditor((s) => (font?.assetId ? s.doc.assets[font.assetId] : undefined));
  const [own, setOwn] = useState<readonly FontAxis[]>([]);
  const file = font?.source === "asset" && asset?.kind === "font" ? asset : null;
  useEffect(() => {
    setOwn([]);
    if (!file) return;
    let gone = false;
    axesOfAsset(file).then(
      (axes) => !gone && setOwn(axes),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [file]);
  return font?.source === "google" ? googleAxes(font.family) : own;
}

/** Fine enough for the axis: some go from 0 to 1. */
export const stepOf = ({ tag, min, max }: FontAxis): number =>
  tag === "WONK" || tag === "ital" ? 1 : max - min <= 2 ? 0.01 : Number.isInteger(min) ? 1 : 0.5;

export function FontAxes({ ctx }: { ctx: TypeCtx }) {
  const key = fontKeyOf(ctx);
  const font = ctx.dna.font[key ?? ""];
  const axes = useAxes(font);
  if (axes.length === 0 || !font || key === undefined) return null;
  const now = (ctx.resolve("fontAxes").value ?? {}) as NonNullable<StyleProps["fontAxes"]>;
  const weight = numberOf(ctx, "fontWeight");
  const place = (a: FontAxis) => (FIRST.includes(a.tag) ? FIRST.indexOf(a.tag) : FIRST.length);

  const write = (next: typeof now, exact?: number) => {
    // Browsers keep to the weights an uploaded file is declared with.
    const [low, high] = [Math.min(...font.weights), Math.max(...font.weights)];
    const wider =
      font.source === "asset" && exact !== undefined && (exact < low || exact > high)
        ? [
            Math.min(low, Math.max(100, Math.floor(exact / 100) * 100)),
            Math.max(high, Math.min(900, Math.ceil(exact / 100) * 100)),
          ]
        : null;
    const kept = Object.keys(next).length > 0;
    ctx.applyWith(
      wider
        ? [
            {
              type: "token.upsert",
              params: { group: "font", key, value: { ...font, weights: wider } },
            },
          ]
        : [],
      {
        set: {
          ...(kept && { fontAxes: next }),
          ...(exact !== undefined && { fontWeight: nearestHundred(exact) }),
        },
        ...(!kept && { unset: ["fontAxes"] }),
      },
      "Font axes",
      "fontAxes",
    );
  };

  return (
    <fieldset className="tx-axes" aria-label="Font axes">
      <div className="tx-caption">
        <span className="ct-caption">Font axes</span>
        {Object.keys(now).length > 0 ? (
          <IconAction label="Usual axes" icon={RotateCcw} onPress={() => write({})} />
        ) : null}
      </div>
      {[...axes]
        .sort((a, b) => place(a) - place(b))
        .map((axis) => {
          const { tag } = axis;
          // Beyond 900 the design system has no name for a weight.
          const max = tag === "wght" ? Math.min(900, axis.max) : axis.max;
          const min = tag === "wght" ? Math.max(100, axis.min) : axis.min;
          const exact =
            tag === "wght"
              ? (weightOf({
                  fontAxes: now,
                  ...(weight && { fontWeight: nearestHundred(weight) }),
                }) ?? weight)
              : now[tag];
          const value = Math.min(max, Math.max(min, exact ?? axis.usual));
          return (
            <SliderField
              key={tag}
              label={NAMES[tag] ?? tag}
              value={value}
              min={min}
              max={max}
              step={stepOf(axis)}
              onChange={(v) => write({ ...now, [tag]: v }, tag === "wght" ? v : undefined)}
              onReset={() => {
                const { [tag]: _, ...rest } = now;
                write(rest);
              }}
            />
          );
        })}
    </fieldset>
  );
}
