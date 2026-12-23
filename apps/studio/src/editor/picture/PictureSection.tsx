/** Editing a placed picture: what stays visible when it is cropped, looks and adjustments. */
import type { RuneNode, StyleProps } from "@rune/document";
import { useMemo } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { Button } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { filterCss, focalPoint, LOOKS, SLIDERS, sameFilter, withFilter } from "./picture-model.ts";
import "./picture.css";

export default function PictureSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const assetId = node.type === "image" ? node.props.assetId : undefined;
  const asset = useEditor((s) => (assetId ? s.doc.assets[assetId] : undefined));
  const assets = useMemo(() => (asset ? { [asset.id]: asset } : {}), [asset]);
  const url = useAssetUrls(assets).get(assetId ?? "");
  if (asset?.kind !== "image") return null;

  const style = node.style.base;
  const filter = style.filter;
  const focal = style.objectPosition ?? { x: 50, y: 50 };
  const fit = style.objectFit ?? "fill";

  const update = (set: StyleProps, unset: (keyof StyleProps)[], label: string, coalesce?: string) =>
    store.getState().dispatch(
      [
        {
          type: "node.updateStyle",
          params: { nodeId: node.id, target: "base", set, unset },
        },
      ],
      { label, ...(coalesce && { coalesceKey: `picture:${node.id}:${coalesce}` }) },
    );
  const setFilter = (next: typeof filter, label: string, coalesce?: string) =>
    update(next ? { filter: next } : {}, next ? [] : ["filter"], label, coalesce);
  // Moving the focal point only means something while the picture is cropped.
  const setFocal = (x: number, y: number, coalesce?: string) =>
    update(
      { objectPosition: focalPoint(x, y), ...(fit === "fill" && { objectFit: "cover" }) },
      [],
      "Move focal point",
      coalesce,
    );

  const pick = (e: React.PointerEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setFocal(
      ((e.clientX - box.left) / box.width) * 100,
      ((e.clientY - box.top) / box.height) * 100,
      "focal",
    );
  };

  return (
    <section className="picture" aria-label="Edit picture">
      <h3>Edit picture</h3>
      {url ? (
        <button
          type="button"
          className="picture-focal"
          aria-label={`Focal point ${focal.x}% across, ${focal.y}% down. Click, drag or use the arrow keys.`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && pick(e)}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 10 : 2;
            const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
            const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
            if (!dx && !dy) return;
            e.preventDefault();
            e.stopPropagation();
            setFocal(focal.x + dx, focal.y + dy, "focal-keys");
          }}
        >
          <img src={url} alt="" draggable={false} style={{ filter: filterCss(filter ?? {}) }} />
          <span style={{ left: `${focal.x}%`, top: `${focal.y}%` }} aria-hidden />
        </button>
      ) : null}
      <p className="hint">Pick the part that must stay visible when the picture is cropped.</p>
      <fieldset className="picture-fit" aria-label="How the picture fills its frame">
        {(
          [
            ["cover", "Crop to fill"],
            ["contain", "Show all"],
            ["fill", "Stretch"],
          ] as const
        ).map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={fit === value}
            onClick={() => update({ objectFit: value }, [], "Change picture fit")}
          >
            {text}
          </button>
        ))}
      </fieldset>
      <fieldset className="picture-looks" aria-label="Looks">
        {LOOKS.map((look) => (
          <button
            key={look.id}
            type="button"
            aria-pressed={sameFilter(filter, look.filter)}
            onClick={() =>
              setFilter(
                Object.keys(look.filter).length > 0 ? look.filter : undefined,
                `${look.label} look`,
              )
            }
          >
            {url ? <img src={url} alt="" style={{ filter: filterCss(look.filter) }} /> : null}
            {look.label}
          </button>
        ))}
      </fieldset>
      {SLIDERS.map((s) => {
        const value = Math.round((filter?.[s.key] ?? s.neutral) * s.scale);
        return (
          <label key={s.key} className="picture-slider">
            <span>
              {s.label}
              <output>
                {value}
                {s.unit}
              </output>
            </span>
            <input
              type="range"
              min={s.min}
              max={s.max}
              value={value}
              onChange={(e) =>
                setFilter(
                  withFilter(filter, s.key, Number(e.target.value) / s.scale),
                  `Change ${s.label.toLowerCase()}`,
                  s.key,
                )
              }
            />
          </label>
        );
      })}
      <Button
        isDisabled={!filter && !style.objectPosition}
        onPress={() => update({}, ["filter", "objectPosition"], "Reset picture")}
      >
        Reset adjustments
      </Button>
      <p className="hint">Your original file is never changed.</p>
    </section>
  );
}
