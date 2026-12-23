/** Editing a placed picture: crop, flip and turn, focal point, looks and adjustments. */
import { pictureGeometry } from "@rune/compiler";
import type { RuneNode, StyleProps } from "@rune/document";
import { Crop as CropIcon, FlipHorizontal2, FlipVertical2, RotateCw } from "lucide-react";
import { useMemo, useState } from "react";
import { useAssetUrls } from "../../features/assets/asset-urls.ts";
import { Button, IconButton, Segmented } from "../../ui/primitives.tsx";
import { useEditor, useEditorStore } from "../store-context.tsx";
import { CropFrame } from "./CropFrame.tsx";
import {
  type Crop,
  filterCss,
  flipOnScreen,
  focalPoint,
  isWhole,
  LOOKS,
  SLIDERS,
  sameFilter,
  setCrop,
  turnClockwise,
  WHOLE,
  withFilter,
} from "./picture-model.ts";
import { Shown } from "./Shown.tsx";
import "./picture.css";

const CROP_FIELDS = [
  ["x", "Left"],
  ["y", "Top"],
  ["width", "Width"],
  ["height", "Height"],
] as const;

export default function PictureSection({ node }: { node: RuneNode }) {
  const store = useEditorStore();
  const assetId = node.type === "image" ? node.props.assetId : undefined;
  const asset = useEditor((s) => (assetId ? s.doc.assets[assetId] : undefined));
  const assets = useMemo(() => (asset ? { [asset.id]: asset } : {}), [asset]);
  const url = useAssetUrls(assets).get(assetId ?? "");
  const [cropping, setCropping] = useState<string | null>(null);
  if (node.type !== "image" || asset?.kind !== "image") return null;

  const style = node.style.base;
  const filter = style.filter;
  const focal = style.objectPosition ?? { x: 50, y: 50 };
  const fit = style.objectFit ?? "fill";
  const { crop, flip, turn } = node.props;
  const picture = pictureGeometry(node.props, asset.storage);
  const edited = Boolean(crop || flip || turn || filter || style.objectPosition);

  const coalesceKey = (part: string | undefined) =>
    part ? { coalesceKey: `picture:${node.id}:${part}` } : {};
  const update = (set: StyleProps, unset: (keyof StyleProps)[], label: string, part?: string) =>
    store
      .getState()
      .dispatch(
        [{ type: "node.updateStyle", params: { nodeId: node.id, target: "base", set, unset } }],
        { label, ...coalesceKey(part) },
      );
  const props = (set: Record<string, unknown>, label: string, part?: string) =>
    store.getState().dispatch(
      [
        {
          type: "node.updateProps",
          params: {
            nodeId: node.id,
            props: Object.fromEntries(Object.entries(set).filter(([, v]) => v !== undefined)),
            unset: Object.keys(set).filter((k) => set[k] === undefined),
          },
        },
      ],
      { label, ...coalesceKey(part) },
    );
  const changeCrop = (next: Crop) =>
    props({ crop: isWhole(next) ? undefined : next }, "Crop picture", "crop");
  const setFilter = (next: typeof filter, label: string, part?: string) =>
    update(next ? { filter: next } : {}, next ? [] : ["filter"], label, part);
  // Moving the focal point only means something while the picture is cropped.
  const setFocal = (x: number, y: number, part?: string) =>
    update(
      { objectPosition: focalPoint(x, y), ...(fit === "fill" && { objectFit: "cover" }) },
      [],
      "Move focal point",
      part,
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
      <header>
        <h3>Picture</h3>
        <IconButton
          icon={CropIcon}
          label="Crop"
          aria-pressed={cropping === node.id}
          onPress={() => setCropping(cropping === node.id ? null : node.id)}
        />
        <IconButton
          icon={FlipHorizontal2}
          label="Flip horizontally"
          onPress={() => props({ flip: flipOnScreen(flip, turn, "horizontal") }, "Flip picture")}
        />
        <IconButton
          icon={FlipVertical2}
          label="Flip vertically"
          onPress={() => props({ flip: flipOnScreen(flip, turn, "vertical") }, "Flip picture")}
        />
        <IconButton
          icon={RotateCw}
          label="Turn right"
          onPress={() => props({ turn: turnClockwise(turn) }, "Turn picture")}
        />
      </header>

      {cropping === node.id ? (
        <>
          <CropFrame url={url} crop={crop ?? WHOLE} onChange={changeCrop} />
          <div className="picture-numbers">
            {CROP_FIELDS.map(([key, label]) => (
              <label key={key}>
                <span>{label}</span>
                <input
                  type="number"
                  className="input"
                  aria-label={`Crop ${label.toLowerCase()} %`}
                  min={key === "width" || key === "height" ? 5 : 0}
                  max={key === "width" || key === "height" ? 100 : 95}
                  value={Math.round((crop ?? WHOLE)[key] * 100)}
                  onChange={(e) => {
                    const value = e.target.valueAsNumber;
                    if (Number.isFinite(value)) changeCrop(setCrop(crop ?? WHOLE, key, value));
                  }}
                />
              </label>
            ))}
          </div>
          <div className="picture-actions">
            <Button isDisabled={!crop} onPress={() => changeCrop(WHOLE)}>
              Uncrop
            </Button>
            <Button onPress={() => setCropping(null)}>Done</Button>
          </div>
        </>
      ) : (
        <button
          type="button"
          className="picture-focal"
          aria-label={`Focal point, ${focal.x}% across, ${focal.y}% down. Arrow keys move it.`}
          title="Focal point"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            pick(e);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) pick(e);
          }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 10 : 2;
            const by: Record<string, [number, number]> = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
            };
            const move = by[e.key];
            if (!move) return;
            e.preventDefault();
            setFocal(focal.x + move[0], focal.y + move[1], "focal");
          }}
        >
          <Shown url={url} picture={picture} />
          <span className="picture-dot" style={{ left: `${focal.x}%`, top: `${focal.y}%` }} />
        </button>
      )}

      <Segmented
        label="Fit"
        value={fit === "none" ? "contain" : fit}
        onChange={(objectFit) => update({ objectFit }, [], "Change picture fit")}
        options={[
          { id: "cover", label: "Fill", title: "Crop to fill" },
          { id: "contain", label: "Fit", title: "Show all" },
          { id: "fill", label: "Stretch" },
        ]}
      />

      <fieldset className="picture-looks">
        <legend className="sr-only">Looks</legend>
        {LOOKS.map((look) => (
          <button
            key={look.id}
            type="button"
            aria-pressed={sameFilter(filter, look.filter)}
            onClick={() =>
              setFilter(
                Object.keys(look.filter).length > 0 ? look.filter : undefined,
                "Change look",
              )
            }
          >
            <span style={{ filter: filterCss(look.filter) }}>
              <Shown url={url} picture={picture} />
            </span>
            {look.label}
          </button>
        ))}
      </fieldset>

      {SLIDERS.map((s) => {
        const value = Math.round((filter?.[s.key] ?? s.neutral) * s.scale);
        return (
          <label key={s.key} className="picture-slider">
            <span>{s.label}</span>
            <input
              type="range"
              min={s.min}
              max={s.max}
              value={value}
              aria-valuetext={`${value}${s.unit}`}
              onChange={(e) =>
                setFilter(
                  withFilter(filter, s.key, Number(e.target.value) / s.scale),
                  `Change ${s.label.toLowerCase()}`,
                  s.key,
                )
              }
            />
            <output>
              {value}
              {s.unit}
            </output>
          </label>
        );
      })}
      <Button
        variant="ghost"
        isDisabled={!edited}
        onPress={() => {
          setCropping(null);
          store.getState().dispatch(
            [
              {
                type: "node.updateProps",
                params: { nodeId: node.id, unset: ["crop", "flip", "turn"] },
              },
              {
                type: "node.updateStyle",
                params: { nodeId: node.id, target: "base", unset: ["filter", "objectPosition"] },
              },
            ],
            { label: "Reset picture" },
          );
        }}
      >
        Reset
      </Button>
    </section>
  );
}
