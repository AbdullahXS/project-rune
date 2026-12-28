/** Type by eye: the person's own words in complete looks, and sliders between plain words. */
import { wordsOf } from "@rune/compiler";
import { hasRtl } from "@rune/graphics";
import { useEffect, useRef } from "react";
import { editableText } from "../canvas/inline-edit.ts";
import { IconChoice } from "../controls/index.tsx";
import { cssFamily } from "../dna/fonts-loader.ts";
import { ColorRow } from "../inspector/fields.tsx";
import { RadioGrid } from "../inspector/guided/RadioGrid.tsx";
import { useEditorStore } from "../store-context.tsx";
import { ALIGNS, MatchAction } from "./AdvancedText.tsx";
import { alignSide, applyAlign } from "./align.ts";
import { airOf, looksFor, wears, withAir } from "./balance.ts";
import { endPreview, previewLooks } from "./canvas-preview.ts";
import { DirectionChoice } from "./Direction.tsx";
import { loadFamily } from "./font-preview.ts";
import { nearestWeight, weightName, weightOps, weightsOf } from "./fonts.ts";
import { ReadLine } from "./ReadLine.tsx";
import { fontKeyOf, liveCss, numberOf, type TypeCtx, TypeScope } from "./use-type.ts";
import { one, PropNumber } from "./values.tsx";
import { WordSlider } from "./WordSlider.tsx";
import "./text.css";

const SMALLEST = 8;
const LARGEST = 200;
const STEPS = 1000;
const sizeAt = (at: number, max: number) => SMALLEST * (max / SMALLEST) ** (at / STEPS);
const placeOf = (size: number, max: number) =>
  Math.round((STEPS * Math.log(Math.max(size, SMALLEST) / SMALLEST)) / Math.log(max / SMALLEST));

/** The size the element has now, also while several differ. */
function useNow(ctx: TypeCtx) {
  const store = useEditorStore();
  const css = liveCss(store, ctx.node.id);
  const size =
    numberOf(ctx, "fontSize") ?? (css ? Number.parseFloat(css.fontSize) || undefined : undefined);
  const line = css ? Number.parseFloat(css.lineHeight) : Number.NaN;
  return {
    size: size ?? 16,
    weight: numberOf(ctx, "fontWeight") ?? (Number(css?.fontWeight) || 400),
    lineHeight: numberOf(ctx, "lineHeight") ?? (Number.isFinite(line) && size ? line / size : 1.5),
  };
}

function Looks({ ctx, size }: { ctx: TypeCtx; size: number }) {
  const looks = looksFor(ctx.dna, size);
  const fonts = new Set(looks.map((l) => l.font));
  useEffect(() => endPreview, []);
  useEffect(() => {
    for (const key of fonts) {
      const font = ctx.dna.font[key];
      if (font) loadFamily({ ...font, weights: weightsOf(font) }, true);
    }
  });
  const ids = ctx.nodes.map((n) => n.id);
  const words = editableText(ctx.node)?.value.trim().slice(0, 80) || "Aa";
  return (
    <RadioGrid label="Type look">
      {looks.map((l) => {
        const font = ctx.dna.font[l.font];
        const show = () => previewLooks(ids.map((nodeId) => ({ nodeId, look: l.look })));
        return (
          // biome-ignore lint/a11y/useSemanticElements: the person's own words in a single choice
          <button
            key={l.id}
            type="button"
            role="radio"
            className="st-cell"
            aria-checked={
              !Object.keys(l.look).some((k) => ctx.mixed(k as "color")) &&
              wears(l.look, (k) => ctx.resolve(k).value)
            }
            onPointerEnter={show}
            onPointerLeave={endPreview}
            onClick={() => {
              endPreview();
              ctx.applyWith(
                weightOps(ctx.dna, l.font, l.look.fontWeight as number),
                { set: l.look },
                l.label,
                "look",
              );
            }}
          >
            <span className="tx-look" aria-hidden data-look-skip>
              <span
                style={{
                  ...(font && { fontFamily: cssFamily(font.family, font.fallback) }),
                  fontWeight: l.look.fontWeight as number,
                  fontStyle: l.look.fontStyle,
                  textTransform: l.look.textTransform,
                  letterSpacing: `${l.look.letterSpacing}em`,
                  lineHeight: l.look.lineHeight,
                }}
              >
                {words}
              </span>
            </span>
            <span>{l.label}</span>
          </button>
        );
      })}
    </RadioGrid>
  );
}

function Size({ ctx, size }: { ctx: TypeCtx; size: number }) {
  const max = Math.max(LARGEST, size);
  const scale = [...new Set(Object.values(ctx.dna.text).map((t) => t.size))].filter(
    (s) => s >= SMALLEST && s <= max,
  );
  const places = new Map(scale.map((s) => [placeOf(s, max), s]));
  const write = (n: number) => ctx.apply(one("fontSize", n), "Text size", "fontSize");
  return (
    <div className="tx-size">
      <WordSlider
        label="Text size"
        ends={["Smaller", "Larger"]}
        min={0}
        max={STEPS}
        value={placeOf(size, max)}
        shown={ctx.mixed("fontSize") ? "Mixed" : `${size} px`}
        marks={[...places.keys()]}
        onChange={(at) => write(places.get(at) ?? Math.round(sizeAt(at, max)))}
        onNudge={(d, large) =>
          write(Math.min(400, Math.max(SMALLEST, Math.round(size) + d * (large ? 10 : 1))))
        }
      />
      <PropNumber
        ctx={ctx}
        prop="fontSize"
        label="Custom size"
        caption="Exact"
        resets={false}
        rules={{ min: 6, max: 400 }}
        unit="px"
      />
    </div>
  );
}

export function GuidedText() {
  return <TypeScope>{(ctx) => <Guided ctx={ctx} />}</TypeScope>;
}

function Guided({ ctx }: { ctx: TypeCtx }) {
  const now = useNow(ctx);
  const font = fontKeyOf(ctx);
  const weights = weightsOf(ctx.dna.font[font ?? ""]);
  const at = weights.indexOf(nearestWeight(weights, now.weight));
  const air = airOf(now.size, now.lineHeight);
  // A drag goes on from where it began, so that rounding of weights never adds up.
  const start = useRef<{ id: string; wrote: number; from: typeof now } | null>(null);
  const words = ctx.nodes.every((n) => ["text", "heading", "link", "button"].includes(n.type));
  // Offered where it matters: right-to-left words, or a direction already chosen.
  const directed =
    ctx.resolve("direction").value !== undefined || ctx.nodes.some((n) => hasRtl(wordsOf(n) ?? ""));

  const breathe = (to: number) => {
    const s = start.current;
    if (!s || s.id !== ctx.node.id || Math.abs(s.wrote - air) > 1 || s.from.size !== now.size) {
      start.current = { id: ctx.node.id, wrote: to, from: now };
    } else s.wrote = to;
    const next = withAir((start.current as NonNullable<typeof s>).from, to, weights);
    ctx.applyWith(weightOps(ctx.dna, font, next.fontWeight), { set: next }, "Tight or airy", "air");
  };

  return (
    <div className="tx tx-guided" data-text-tools="">
      {words && !ctx.ranged ? <Looks ctx={ctx} size={now.size} /> : null}
      <Size ctx={ctx} size={now.size} />
      {weights.length > 1 ? (
        <WordSlider
          label="Boldness"
          ends={["Calm", "Bold"]}
          min={0}
          max={weights.length - 1}
          value={at}
          shown={weightName(weights[at] ?? 400)}
          onChange={(i) => {
            const weight = weights[i];
            if (weight === undefined) return;
            ctx.applyWith(
              weightOps(ctx.dna, font, weight),
              one("fontWeight", weight),
              "Boldness",
              "fontWeight",
            );
          }}
        />
      ) : null}
      {ctx.ranged ? null : (
        <WordSlider
          label="Air"
          ends={["Tight", "Airy"]}
          min={0}
          max={100}
          origin={50}
          marks={[50]}
          value={air}
          shown={air < 35 ? "Tight" : air > 65 ? "Airy" : "Balanced"}
          onChange={breathe}
        />
      )}
      <div className="tx-end">
        <IconChoice
          label="Align"
          value={alignSide(ctx)}
          options={ALIGNS.slice(0, 3)}
          onChange={(v) => applyAlign(ctx, v)}
        />
        {directed ? <DirectionChoice nodes={ctx.nodes} /> : null}
        <MatchAction ctx={ctx} />
      </div>
      <ColorRow label="Colour" prop="color" />
      <ReadLine ctx={ctx} />
    </div>
  );
}
